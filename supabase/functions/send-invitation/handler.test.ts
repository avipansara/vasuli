import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createMemoryRateLimiter } from '../_shared/memory-rate-limit';
import { createSendInvitationHandler, INVITATION_EMAILS_PER_HOUR } from './handler';

const AUTH_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const INVITER = '11111111-1111-4111-8111-111111111111';
const INVITATION = '22222222-2222-4222-8222-222222222222';
const NOW = Date.parse('2026-12-13T12:00:00Z');

type Call = { url: string; init?: RequestInit };

function setup(overrides: {
  authOk?: boolean;
  caller?: Record<string, unknown> | null;
  invitation?: Record<string, unknown> | null;
  recentCount?: number;
  resendOk?: boolean;
} = {}) {
  const calls: Call[] = [];
  const invitation = overrides.invitation === undefined
    ? { id: INVITATION, inviter_id: INVITER, invitee_email: 'Friend@Example.com', invitee_name: 'Alex <b>', status: 'pending', expires_at: '2027-01-01T00:00:00Z' }
    : overrides.invitation;
  const caller = overrides.caller === undefined ? { id: INVITER, name: 'Sam <script>', email: 'sam@example.com' } : overrides.caller;
  const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith('/auth/v1/user')) {
      return overrides.authOk === false ? new Response('{}', { status: 401 }) : Response.json({ id: AUTH_ID });
    }
    if (url.includes('/rest/v1/users?')) return Response.json(caller ? [caller] : []);
    if (url.includes('/rest/v1/invitations?') && url.includes(`id=eq.${INVITATION}`)) return Response.json(invitation ? [invitation] : []);
    if (url.includes('/rest/v1/invitations?') && url.includes('created_at=gte.')) {
      return Response.json(Array.from({ length: overrides.recentCount ?? 1 }, (_, index) => ({ id: String(index) })));
    }
    if (url === 'https://api.resend.com/emails') return new Response('{}', { status: overrides.resendOk === false ? 500 : 200 });
    throw new Error(`Unexpected request ${url}`);
  });
  const handler = createSendInvitationHandler({
    supabaseUrl: 'https://db.example',
    anonKey: 'anon',
    serviceRoleKey: 'service',
    resendApiKey: 'resend',
    fetcher: fetcher as unknown as typeof fetch,
    now: () => NOW,
    inviterLimiter: createMemoryRateLimiter({ limit: INVITATION_EMAILS_PER_HOUR, windowMs: 3_600_000, now: () => NOW }),
    invitationLimiter: createMemoryRateLimiter({ limit: 1, windowMs: 300_000, now: () => NOW }),
  });
  const emails = () => calls.filter((call) => call.url === 'https://api.resend.com/emails').map((call) => JSON.parse(String(call.init?.body)));
  return { handler, calls, emails };
}

function request(body: unknown, authorization = 'Bearer user-jwt') {
  return new Request('https://fn.example', { method: 'POST', headers: { Authorization: authorization }, body: JSON.stringify(body) });
}

describe('send-invitation', () => {
  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));

  it('emails the stored invitee with names from the database, escaped', async () => {
    const { handler, emails, calls } = setup();
    const response = await handler(request({ invitationId: INVITATION, inviteeEmail: 'victim@example.com', inviterName: 'Evil' }));
    expect(response.status).toBe(200);
    const [email] = emails();
    expect(email.to).toEqual(['friend@example.com']);
    expect(email.html).toContain('Sam &lt;script&gt;');
    expect(email.html).toContain('Hi Alex &lt;b&gt;!');
    expect(email.html).not.toContain('Evil');
    // Profile and invitation are read with the service role after the JWT check.
    const lookup = calls.find((call) => call.url.includes('/rest/v1/users?'));
    expect(lookup?.url).toContain(`auth_user_id=eq.${AUTH_ID}`);
    expect((lookup?.init?.headers as Record<string, string>).Authorization).toBe('Bearer service');
  });

  it('requires a signed-in user', async () => {
    const { handler, emails } = setup({ authOk: false });
    expect((await handler(request({ invitationId: INVITATION }))).status).toBe(401);
    expect((await setup().handler(request({ invitationId: INVITATION }, '')))).toHaveProperty('status', 401);
    expect(emails()).toHaveLength(0);
  });

  it('requires a well-formed invitation id', async () => {
    const { handler, emails } = setup();
    expect((await handler(request({ inviteeEmail: 'victim@example.com' }))).status).toBe(400);
    expect(emails()).toHaveLength(0);
  });

  it("refuses someone else's invitation", async () => {
    const { handler, emails } = setup({ invitation: { id: INVITATION, inviter_id: '33333333-3333-4333-8333-333333333333', invitee_email: 'a@b.com', invitee_name: null, status: 'pending', expires_at: null } });
    expect((await handler(request({ invitationId: INVITATION }))).status).toBe(404);
    expect(emails()).toHaveLength(0);
  });

  it('refuses invitations that are no longer pending or have no real inbox', async () => {
    const accepted = setup({ invitation: { id: INVITATION, inviter_id: INVITER, invitee_email: 'a@b.com', invitee_name: null, status: 'accepted', expires_at: null } });
    expect((await accepted.handler(request({ invitationId: INVITATION }))).status).toBe(409);
    const phone = setup({ invitation: { id: INVITATION, inviter_id: INVITER, invitee_email: '1@phone.placeholder', invitee_name: null, status: 'pending', expires_at: null } });
    expect((await phone.handler(request({ invitationId: INVITATION }))).status).toBe(400);
    expect([...accepted.emails(), ...phone.emails()]).toHaveLength(0);
  });

  it('limits invitations created per hour', async () => {
    const { handler, emails } = setup({ recentCount: INVITATION_EMAILS_PER_HOUR + 1 });
    expect((await handler(request({ invitationId: INVITATION }))).status).toBe(429);
    expect(emails()).toHaveLength(0);
  });

  it('does not email the same invitation twice within the cooldown', async () => {
    const { handler, emails } = setup();
    expect((await handler(request({ invitationId: INVITATION }))).status).toBe(200);
    expect((await handler(request({ invitationId: INVITATION }))).status).toBe(429);
    expect(emails()).toHaveLength(1);
  });

  it('reports a Resend failure without counting it against the cooldown', async () => {
    const failing = setup({ resendOk: false });
    expect((await failing.handler(request({ invitationId: INVITATION }))).status).toBe(502);
    expect((await failing.handler(request({ invitationId: INVITATION }))).status).toBe(502);
    expect(failing.emails()).toHaveLength(2);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createSendPushHandler } from './handler';

const AUTH_ID = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SENDER = '11111111-1111-4111-8111-111111111111';
const FRIEND = '22222222-2222-4222-8222-222222222222';
const GROUP_MATE = '33333333-3333-4333-8333-333333333333';
const STRANGER = '44444444-4444-4444-8444-444444444444';
const LIVE_GROUP = '55555555-5555-4555-8555-555555555555';

type Call = { url: string; init?: RequestInit };

function setup(overrides: {
  authOk?: boolean;
  friendships?: { user_id: string; friend_id: string }[];
  groupMembers?: string[];
  liveGroups?: string[];
  tokens?: Record<string, string | null>;
  tickets?: unknown[];
} = {}) {
  const calls: Call[] = [];
  const tokens = overrides.tokens ?? { [FRIEND]: 'ExponentPushToken[friend]', [GROUP_MATE]: 'ExponentPushToken[mate]', [STRANGER]: 'ExponentPushToken[stranger]' };
  const fetcher = vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
    const url = decodeURIComponent(String(input));
    calls.push({ url, init });
    if (url.endsWith('/auth/v1/user')) {
      return overrides.authOk === false ? new Response('{}', { status: 401 }) : Response.json({ id: AUTH_ID });
    }
    if (url.includes('/rest/v1/users?') && url.includes('auth_user_id=eq.')) return Response.json([{ id: SENDER, name: 'Sam', email: null }]);
    if (url.includes('/rest/v1/friendships?')) return Response.json(overrides.friendships ?? [{ user_id: SENDER, friend_id: FRIEND }]);
    if (url.includes('/rest/v1/group_members?') && url.includes(`user_id=eq.${SENDER}`)) return Response.json([{ group_id: LIVE_GROUP }]);
    if (url.includes('/rest/v1/groups?')) return Response.json((overrides.liveGroups ?? [LIVE_GROUP]).map((id) => ({ id })));
    if (url.includes('/rest/v1/group_members?')) return Response.json((overrides.groupMembers ?? [GROUP_MATE]).map((user_id) => ({ user_id })));
    if (url.includes('/rest/v1/users?') && url.includes('push_token=not.is.null')) {
      const ids = /id=in\.\(([^)]*)\)/.exec(url)?.[1].split(',') ?? [];
      return Response.json(ids.flatMap((id) => (tokens[id] ? [{ push_token: tokens[id] }] : [])));
    }
    if (url.includes('/rpc/')) return new Response(null, { status: 204 });
    if (url === 'https://exp.host/--/api/v2/push/send') {
      const messages = JSON.parse(String(init?.body)) as unknown[];
      return Response.json({ data: overrides.tickets ?? messages.map((_, index) => ({ status: 'ok', id: `receipt-${index}` })) });
    }
    throw new Error(`Unexpected request ${url}`);
  });
  const handler = createSendPushHandler({
    supabaseUrl: 'https://db.example',
    anonKey: 'anon',
    serviceRoleKey: 'service',
    expoAccessToken: 'expo',
    fetcher: fetcher as unknown as typeof fetch,
  });
  const expoMessages = () => calls
    .filter((call) => call.url === 'https://exp.host/--/api/v2/push/send')
    .flatMap((call) => JSON.parse(String(call.init?.body)) as { to: string; title: string }[]);
  return { handler, calls, expoMessages };
}

function request(body: unknown, authorization = 'Bearer user-jwt') {
  return new Request('https://fn.example', { method: 'POST', headers: { Authorization: authorization }, body: JSON.stringify(body) });
}

const notice = { type: 'expense_deleted', title: 'Expense Deleted', body: 'Sam deleted "Dinner"', data: { groupId: LIVE_GROUP } };

describe('send-push-notification', () => {
  beforeEach(() => {
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  it('notifies friends and group members only, and never returns tokens', async () => {
    const { handler, expoMessages } = setup();
    const response = await handler(request({ ...notice, recipientUserIds: [FRIEND, GROUP_MATE, STRANGER, SENDER] }));
    expect(response.status).toBe(200);
    const body = await response.json();
    expect(body).toEqual({ success: true, sent: 2, rejected: 0, trackingFailures: 0 });
    expect(JSON.stringify(body)).not.toContain('ExponentPushToken');
    expect(expoMessages().map((message) => message.to).sort()).toEqual(['ExponentPushToken[friend]', 'ExponentPushToken[mate]']);
  });

  it('only counts pending or accepted friendships', async () => {
    const { handler, calls } = setup();
    await handler(request({ ...notice, recipientUserIds: [FRIEND] }));
    expect(calls.find((call) => call.url.includes('/rest/v1/friendships?'))?.url).toContain('status=in.(pending,accepted)');
  });

  it('ignores groups that were deleted', async () => {
    const { handler, expoMessages } = setup({ friendships: [], liveGroups: [] });
    const response = await handler(request({ ...notice, recipientUserIds: [GROUP_MATE] }));
    expect(await response.json()).toMatchObject({ sent: 0 });
    expect(expoMessages()).toHaveLength(0);
  });

  it('reports zero when the recipient has notifications off', async () => {
    const { handler, expoMessages } = setup({ tokens: {} });
    const response = await handler(request({ ...notice, type: 'expense_reminder', recipientUserIds: [FRIEND] }));
    expect(await response.json()).toMatchObject({ success: true, sent: 0 });
    expect(expoMessages()).toHaveLength(0);
  });

  it('requires a signed-in user', async () => {
    const { handler, expoMessages } = setup({ authOk: false });
    expect((await handler(request({ ...notice, recipientUserIds: [FRIEND] }))).status).toBe(401);
    expect((await setup().handler(request({ ...notice, recipientUserIds: [FRIEND] }, ''))).status).toBe(401);
    expect(expoMessages()).toHaveLength(0);
  });

  it('rejects the old token contract', async () => {
    const { handler, expoMessages } = setup();
    const response = await handler(request({ tokens: ['ExponentPushToken[stranger]'], notification: notice }));
    expect(response.status).toBe(400);
    expect(expoMessages()).toHaveLength(0);
  });

  it('clears unregistered devices and counts only accepted tickets', async () => {
    const { handler, calls } = setup({ tickets: [{ status: 'error', details: { error: 'DeviceNotRegistered' } }] });
    const response = await handler(request({ ...notice, recipientUserIds: [FRIEND] }));
    expect(await response.json()).toMatchObject({ success: false, sent: 0, rejected: 1 });
    const cleanup = calls.find((call) => call.url.endsWith('/rpc/clear_unregistered_push_tokens'));
    expect(JSON.parse(String(cleanup?.init?.body))).toEqual({ p_tokens: ['ExponentPushToken[friend]'] });
  });
});

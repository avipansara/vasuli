import { createMemoryRateLimiter, type MemoryRateLimiter } from '../_shared/memory-rate-limit.ts';
import {
  corsHeaders,
  getAppUserForAuthUser,
  getAuthUserId,
  jsonResponse,
  serviceSelect,
  type SupabaseServerConfig,
} from '../_shared/supabase-rest.ts';
import {
  buildInvitationEmail,
  deliverableInviteeEmail,
  inviteeDisplayName,
  inviterDisplayName,
  parseInvitationRequest,
} from './invitation.ts';

/** Invitations one person may email per rolling hour. */
export const INVITATION_EMAILS_PER_HOUR = 20;
/** Minimum gap before the same invitation can be emailed again. */
export const INVITATION_RESEND_COOLDOWN_MS = 5 * 60 * 1000;
const HOUR_MS = 60 * 60 * 1000;

type InvitationRow = {
  id: string;
  inviter_id: string;
  invitee_email: string;
  invitee_name: string | null;
  status: string;
  expires_at: string | null;
};

export type SendInvitationConfig = SupabaseServerConfig & {
  resendApiKey: string;
  now?: () => number;
  /** Per-isolate limiters; injected by tests. */
  inviterLimiter?: MemoryRateLimiter;
  invitationLimiter?: MemoryRateLimiter;
};

export function createSendInvitationHandler(config: SendInvitationConfig) {
  const now = config.now ?? Date.now;
  const fetcher = config.fetcher ?? fetch;
  const inviterLimiter = config.inviterLimiter
    ?? createMemoryRateLimiter({ limit: INVITATION_EMAILS_PER_HOUR, windowMs: HOUR_MS, now });
  const invitationLimiter = config.invitationLimiter
    ?? createMemoryRateLimiter({ limit: 1, windowMs: INVITATION_RESEND_COOLDOWN_MS, now });

  return async function handleSendInvitation(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed' });

    try {
      const authUserId = await getAuthUserId(request, config);
      if (!authUserId) return jsonResponse(401, { error: 'Sign in required' });

      const parsed = parseInvitationRequest(await request.json().catch(() => null));
      if (!parsed.ok) return jsonResponse(400, { error: 'invitationId is required' });

      const caller = await getAppUserForAuthUser(config, authUserId);
      if (!caller) return jsonResponse(403, { error: 'Profile not found' });

      const [invitation] = await serviceSelect<InvitationRow>(
        config,
        'invitations',
        `select=id,inviter_id,invitee_email,invitee_name,status,expires_at&id=eq.${parsed.invitationId}&limit=1`,
      );
      // Someone else's invitation looks the same as a missing one.
      if (!invitation || invitation.inviter_id !== caller.id) return jsonResponse(404, { error: 'Invitation not found' });
      if (invitation.status !== 'pending') return jsonResponse(409, { error: 'This invitation is no longer pending' });
      if (invitation.expires_at && Date.parse(invitation.expires_at) <= now()) {
        return jsonResponse(409, { error: 'This invitation has expired' });
      }
      const inviteeEmail = deliverableInviteeEmail(invitation.invitee_email);
      if (!inviteeEmail) return jsonResponse(400, { error: 'This invitation has no deliverable email address' });

      // Database check: invitations this person created in the last hour.
      // created_at is written by the client, so this is a ceiling for honest
      // clients; the in-memory limits below also cover resends of old rows.
      const since = new Date(now() - HOUR_MS).toISOString();
      const recent = await serviceSelect<{ id: string }>(
        config,
        'invitations',
        `select=id&inviter_id=eq.${caller.id}&created_at=gte.${encodeURIComponent(since)}&limit=${INVITATION_EMAILS_PER_HOUR + 1}`,
      );
      if (recent.length > INVITATION_EMAILS_PER_HOUR || !inviterLimiter.allows(caller.id)) {
        return jsonResponse(429, { error: 'Too many invitations sent recently. Try again later.' });
      }
      if (!invitationLimiter.allows(invitation.id)) {
        return jsonResponse(429, { error: 'This invitation was just sent. Try again in a few minutes.' });
      }

      if (!config.resendApiKey) {
        console.error('RESEND_API_KEY is not configured.');
        return jsonResponse(500, { error: 'Failed to send invitation email' });
      }

      const email = buildInvitationEmail({
        inviteeEmail,
        inviteeName: inviteeDisplayName(invitation.invitee_name, inviteeEmail),
        inviterName: inviterDisplayName(caller.name),
        inviterId: caller.id,
        invitationId: invitation.id,
      });
      const sent = await fetcher('https://api.resend.com/emails', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${config.resendApiKey}` },
        body: JSON.stringify(email),
      });
      if (!sent.ok) {
        console.error('Resend API error:', sent.status);
        return jsonResponse(502, { error: 'Failed to send invitation email' });
      }

      inviterLimiter.hit(caller.id);
      invitationLimiter.hit(invitation.id);
      return jsonResponse(200, { success: true });
    } catch (error) {
      console.error('send-invitation failed:', error instanceof Error ? error.message : 'unknown error');
      return jsonResponse(500, { error: 'Failed to send invitation' });
    }
  };
}

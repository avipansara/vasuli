import {
  corsHeaders,
  getAppUserForAuthUser,
  getAuthUserId,
  jsonResponse,
  serviceRpc,
  type SupabaseServerConfig,
} from '../_shared/supabase-rest.ts';
import { buildExpoMessages, parsePushRequest, readPushTickets, tokenBatches } from './push.ts';
import { authorizedRecipientIds, pushTokensForUsers } from './recipients.ts';

const EXPO_PUSH_URL = 'https://exp.host/--/api/v2/push/send';

export type SendPushConfig = SupabaseServerConfig & { expoAccessToken?: string };

/**
 * Sends a notification from the signed-in user to friends or group members.
 * Recipients are user ids; tokens are looked up here and never leave the
 * server. Responds with how many devices Expo accepted (`sent`).
 */
export function createSendPushHandler(config: SendPushConfig) {
  const fetcher = config.fetcher ?? fetch;

  return async function handleSendPush(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed' });

    try {
      const authUserId = await getAuthUserId(request, config);
      if (!authUserId) return jsonResponse(401, { error: 'Sign in required' });

      const parsed = parsePushRequest(await request.json().catch(() => null));
      if (!parsed.ok) return jsonResponse(400, { error: parsed.error });
      const { notification } = parsed;

      const sender = await getAppUserForAuthUser(config, authUserId);
      if (!sender) return jsonResponse(403, { error: 'Profile not found' });

      // Unrelated recipients are dropped silently, like recipients without a device.
      const recipients = await authorizedRecipientIds(config, sender.id, parsed.recipientUserIds);
      const tokens = await pushTokensForUsers(config, recipients);

      let sent = 0;
      let rejected = 0;
      let trackingFailures = 0;

      for (const batch of tokenBatches(tokens)) {
        const headers: Record<string, string> = {
          Accept: 'application/json',
          'Accept-encoding': 'gzip, deflate',
          'Content-Type': 'application/json',
        };
        if (config.expoAccessToken) headers.Authorization = `Bearer ${config.expoAccessToken}`;
        const res = await fetcher(EXPO_PUSH_URL, {
          method: 'POST',
          headers,
          body: JSON.stringify(buildExpoMessages(batch, notification)),
        });

        const text = await res.text();
        let body: unknown;
        try {
          body = JSON.parse(text) as unknown;
        } catch {
          body = null;
        }

        if (!res.ok) {
          console.error('Expo push API request failed:', res.status);
          return jsonResponse(502, { error: 'Expo push API request failed' });
        }

        const tickets = readPushTickets(body, batch.length);
        if (!tickets) {
          console.error('Expo returned an invalid push ticket response');
          return jsonResponse(502, { error: 'Invalid Expo push ticket response' });
        }
        const acceptedTickets: { receipt_id: string; token: string }[] = [];
        const unregisteredTokens: string[] = [];
        for (const [index, ticket] of tickets.entries()) {
          if (ticket.status === 'ok') {
            sent += 1;
            acceptedTickets.push({ receipt_id: ticket.id, token: batch[index] });
          } else {
            rejected += 1;
            if (ticket.code === 'DeviceNotRegistered') unregisteredTokens.push(batch[index]);
            console.warn('Expo push ticket rejected', { type: notification.type, code: ticket.code });
          }
        }
        if (unregisteredTokens.length) {
          try {
            const cleared = await serviceRpc(config, 'clear_unregistered_push_tokens', { p_tokens: unregisteredTokens });
            if (!cleared.ok) throw new Error('Token cleanup failed');
          } catch {
            console.error('Could not clear unregistered push tokens');
          }
        }
        if (acceptedTickets.length) {
          try {
            const saved = await serviceRpc(config, 'record_push_receipts', { p_tickets: acceptedTickets, p_type: notification.type });
            if (!saved.ok) throw new Error('Receipt storage failed');
          } catch {
            trackingFailures += acceptedTickets.length;
            console.error('Could not record push receipts', { type: notification.type, count: acceptedTickets.length });
          }
        }
      }

      return jsonResponse(200, { success: rejected === 0 && trackingFailures === 0, sent, rejected, trackingFailures });
    } catch (error) {
      console.error('send-push-notification failed:', error instanceof Error ? error.message : 'unknown error');
      return jsonResponse(500, { error: 'Request failed' });
    }
  };
}

import { UUID_PATTERN } from '../_shared/supabase-rest.ts';

/** Matches app `PushNotificationData.type` in services/notification-service.ts */
export type PushNotificationType =
  | 'expense_added'
  | 'expense_updated'
  | 'expense_deleted'
  | 'expense_reminder'
  | 'group_created'
  | 'member_added'
  | 'invitation_sent'
  | 'invitation_accepted'
  | 'settlement_created'
  | 'recurring_rule_created'
  | 'recurring_rule_updated';

export interface PushNotificationPayload {
  type: PushNotificationType;
  title: string;
  body: string;
  data?: Record<string, unknown>;
}

/** Most people one request may notify. */
export const MAX_RECIPIENTS = 50;
/** Longer titles and bodies are cut to these lengths. */
export const MAX_TITLE_LENGTH = 100;
export const MAX_BODY_LENGTH = 300;
/** Serialized `data` cap; Expo rejects messages above 4 KiB in total. */
export const MAX_DATA_BYTES = 1024;

export type ParsedPushRequest =
  | { ok: true; recipientUserIds: string[]; notification: PushNotificationPayload }
  | { ok: false; error: string };

const EXPO_BATCH_SIZE = 100;

export type PushTicket =
  | { status: 'ok'; id: string }
  | { status: 'error'; code: string };

/** Expo may return HTTP 200 even when individual messages were rejected. */
export function readPushTickets(body: unknown, expected: number): PushTicket[] | null {
  if (!body || typeof body !== 'object' || !('data' in body) || !Array.isArray(body.data) || body.data.length !== expected) return null;
  const tickets: PushTicket[] = [];
  for (const item of body.data) {
    if (!item || typeof item !== 'object') return null;
    if (item.status === 'ok' && typeof item.id === 'string' && item.id) {
      tickets.push({ status: 'ok', id: item.id });
    } else if (item.status === 'error') {
      const code = item.details && typeof item.details === 'object' && typeof item.details.error === 'string'
        ? item.details.error : 'UnknownError';
      // Do not log Expo's free-form message, which can contain a device token.
      tickets.push({ status: 'error', code: /^[A-Za-z0-9_]{1,80}$/.test(code) ? code : 'UnknownError' });
    } else return null;
  }
  return tickets;
}

/**
 * Types an app client may send to friends and group members. Expense-added,
 * settlement, and recurring-rule notices are queued and sent by the server.
 */
const CLIENT_TYPES = new Set<string>([
  'expense_updated',
  'expense_deleted',
  'expense_reminder',
  'member_added',
  'invitation_sent',
  'invitation_accepted',
]);

/** Trimmed text cut to `max` characters, or null when empty. */
function readText(value: unknown, max: number): string | null {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (!text) return null;
  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}…`;
}

/** `{ recipientUserIds, type, title, body, data? }` — public.users ids, never push tokens. */
export function parsePushRequest(raw: unknown): ParsedPushRequest {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, error: 'Invalid JSON body' };
  const o = raw as Record<string, unknown>;

  if (!Array.isArray(o.recipientUserIds)) return { ok: false, error: 'recipientUserIds must be an array' };
  const ids = [...new Set(o.recipientUserIds.map((id) => (typeof id === 'string' ? id.trim().toLowerCase() : '')))];
  if (ids.length === 0) return { ok: false, error: 'recipientUserIds is empty' };
  if (ids.length > MAX_RECIPIENTS) return { ok: false, error: `At most ${MAX_RECIPIENTS} recipients` };
  if (!ids.every((id) => UUID_PATTERN.test(id))) return { ok: false, error: 'recipientUserIds must be user ids' };

  const type = typeof o.type === 'string' ? o.type : '';
  if (!CLIENT_TYPES.has(type)) return { ok: false, error: 'Unsupported notification type' };
  const title = readText(o.title, MAX_TITLE_LENGTH);
  if (!title) return { ok: false, error: 'title is required' };
  const body = readText(o.body, MAX_BODY_LENGTH);
  if (!body) return { ok: false, error: 'body is required' };

  let data: Record<string, unknown> | undefined;
  if (o.data != null) {
    if (typeof o.data !== 'object' || Array.isArray(o.data)) return { ok: false, error: 'data must be an object' };
    if (new TextEncoder().encode(JSON.stringify(o.data)).length > MAX_DATA_BYTES) return { ok: false, error: 'data is too large' };
    data = o.data as Record<string, unknown>;
  }

  return { ok: true, recipientUserIds: ids, notification: { type: type as PushNotificationType, title, body, data } };
}

export function buildExpoMessages(
  tokens: string[],
  notification: PushNotificationPayload,
): Record<string, unknown>[] {
  const data = { ...notification.data, type: notification.type };
  return tokens.map((to) => ({
    to,
    sound: 'default',
    title: notification.title,
    body: notification.body,
    data,
    priority: 'high',
    channelId: 'default',
  }));
}

export function chunk<T>(arr: T[], size: number): T[][] {
  const out: T[][] = [];
  for (let i = 0; i < arr.length; i += size) {
    out.push(arr.slice(i, i + size));
  }
  return out;
}

export function tokenBatches(tokens: string[]): string[][] {
  return chunk(tokens, EXPO_BATCH_SIZE);
}

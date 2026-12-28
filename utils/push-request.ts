/**
 * Request bodies for the `send-push-notification` Edge Function. Recipients
 * are public.users ids; the server checks the relationship and looks up push
 * tokens itself, and shortens long titles and bodies. Limits mirror
 * supabase/functions/send-push-notification/push.ts.
 */
export const PUSH_MAX_RECIPIENTS = 50;
export const PUSH_MAX_DATA_BYTES = 1024;

/** The fields the app reads when someone taps a notification (lib/notification-link.ts). */
const ROUTING_KEYS = ['expenseId', 'groupId', 'friendId', 'ruleId'] as const;

export type PushRequestNotification = {
  type: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
};

export type PushRequestBody = {
  recipientUserIds: string[];
  type: string;
  title: string;
  body: string;
  data?: Record<string, unknown>;
};

function utf8Length(text: string): number {
  let bytes = 0;
  for (const character of text) {
    const code = character.codePointAt(0) ?? 0;
    bytes += code < 0x80 ? 1 : code < 0x800 ? 2 : code < 0x10000 ? 3 : 4;
  }
  return bytes;
}

/** Keeps descriptive fields when they fit; otherwise only what tapping needs. */
function fitData(data: Record<string, unknown> | undefined): Record<string, unknown> | undefined {
  if (!data) return undefined;
  const defined = Object.fromEntries(Object.entries(data).filter(([, value]) => value !== undefined));
  if (utf8Length(JSON.stringify(defined)) <= PUSH_MAX_DATA_BYTES) return defined;
  const routing = Object.fromEntries(
    ROUTING_KEYS.flatMap((key) => (typeof defined[key] === 'string' ? [[key, defined[key]]] : [])),
  );
  return utf8Length(JSON.stringify(routing)) <= PUSH_MAX_DATA_BYTES ? routing : undefined;
}

/** One request body per 50 recipients; empty when there is nobody to notify. */
export function buildPushRequests(
  recipientUserIds: readonly string[],
  notification: PushRequestNotification,
): PushRequestBody[] {
  const unique = [...new Set(recipientUserIds.map((id) => id.trim()).filter(Boolean))];
  const data = fitData(notification.data);
  const requests: PushRequestBody[] = [];
  for (let index = 0; index < unique.length; index += PUSH_MAX_RECIPIENTS) {
    requests.push({
      recipientUserIds: unique.slice(index, index + PUSH_MAX_RECIPIENTS),
      type: notification.type,
      title: notification.title,
      body: notification.body,
      ...(data ? { data } : {}),
    });
  }
  return requests;
}

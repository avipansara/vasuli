import * as Linking from 'expo-linking';

/** AsyncStorage key: resume invite screen after OTP sign-in */
export const PENDING_INVITE_PATH_KEY = 'vasuli_pending_invite_path';

const UUID_REGEX = /^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$/;

export type ParsedInvite = { inviterId: string; invitationId?: string; code?: string };

function firstParam(value: unknown): string | undefined {
  if (typeof value === 'string') return value || undefined;
  if (Array.isArray(value) && typeof value[0] === 'string') return value[0] || undefined;
  return undefined;
}

export function parseInviteFromUrl(url: string): ParsedInvite | null {
  const trimmed = url.trim();
  if (UUID_REGEX.test(trimmed)) {
    return { inviterId: trimmed };
  }

  try {
    const parsed = Linking.parse(trimmed);
    const path = parsed.path ?? '';
    const inviterMatch = path.match(/(?:^|\/)invite\/([^/?#]+)/);
    let inviterId = inviterMatch?.[1];

    if (!inviterId) {
      const rawMatch = trimmed.match(/(?:^|\/)invite\/([^/?#]+)/);
      inviterId = rawMatch?.[1];
    }

    if (!inviterId) {
      return null;
    }
    const invitationId = firstParam(parsed.queryParams?.invitation);
    const code = firstParam(parsed.queryParams?.code);
    return {
      inviterId,
      ...(invitationId ? { invitationId } : {}),
      ...(code ? { code } : {}),
    };
  } catch {
    const rawMatch = trimmed.match(/(?:^|\/)invite\/([^/?#]+)/);
    if (rawMatch?.[1]) {
      return { inviterId: rawMatch[1] };
    }
    return null;
  }
}

/**
 * Path for an invite link. `code` is the inviter's private invite code: with
 * it, opening the link connects immediately; without it, the link sends the
 * inviter an ordinary friend request.
 */
export function buildInvitePath(
  inviterId: string,
  invitationId?: string,
  code?: string,
): string {
  const params = [
    invitationId ? `invitation=${encodeURIComponent(invitationId)}` : null,
    code ? `code=${encodeURIComponent(code)}` : null,
  ].filter(Boolean);
  return params.length > 0 ? `/invite/${inviterId}?${params.join('&')}` : `/invite/${inviterId}`;
}

export const INVITE_LINK_ORIGIN = 'https://split-space.com';

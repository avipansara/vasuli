/** Pure helpers for account deletion. */

export const DISTINCT_ID_DOMAIN = 'vasuli-analytics-distinct-id/v1';

export function buildDistinctIdInput(userUuid: string): string {
  return `${DISTINCT_ID_DOMAIN}:${userUuid.trim()}`;
}

export function parseProjectIdList(raw: string): string[] {
  return raw.split(',').map(part => part.trim()).filter(Boolean);
}

export function posthogDeleteUrl(host: string, projectId: string): string {
  return `${host.replace(/\/$/, '')}/api/projects/${encodeURIComponent(projectId)}/persons/bulk_delete/`;
}

export type ProfileIdentityRow = {
  id: string;
  auth_user_id: string | null;
  email: string | null;
};

/**
 * The app identifies analytics with public.users.id (the profile), not the
 * auth user id. Returns every profile this sign-in can act as: the linked
 * profile and any unclaimed legacy profile with the same verified email.
 */
export function analyticsProfileIds(
  rows: readonly ProfileIdentityRow[],
  authUserId: string,
  email: string | null | undefined,
): string[] {
  const normalized = email?.trim().toLowerCase() || null;
  const ids = rows
    .filter(row =>
      row.auth_user_id === authUserId ||
      (row.auth_user_id === null && normalized !== null && row.email?.trim().toLowerCase() === normalized))
    .map(row => row.id);
  return [...new Set(ids)];
}

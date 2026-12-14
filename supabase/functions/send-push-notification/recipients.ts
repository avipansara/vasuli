import { serviceSelect, type SupabaseServerConfig } from '../_shared/supabase-rest.ts';

/**
 * Keeps only recipients the sender has a pending or accepted friendship with,
 * or shares a live (not soft-deleted) group with. Ids must already be
 * validated UUIDs; the sender is never its own recipient.
 */
export async function authorizedRecipientIds(
  config: SupabaseServerConfig,
  senderId: string,
  recipientIds: string[],
): Promise<string[]> {
  const wanted = new Set(recipientIds.filter((id) => id !== senderId));
  if (wanted.size === 0) return [];
  const list = [...wanted].join(',');
  const allowed = new Set<string>();

  const friendships = await serviceSelect<{ user_id: string; friend_id: string }>(
    config,
    'friendships',
    `select=user_id,friend_id&status=in.(pending,accepted)&or=(and(user_id.eq.${senderId},friend_id.in.(${list})),and(friend_id.eq.${senderId},user_id.in.(${list})))`,
  );
  for (const row of friendships) {
    const other = row.user_id === senderId ? row.friend_id : row.user_id;
    if (wanted.has(other)) allowed.add(other);
  }

  const remaining = [...wanted].filter((id) => !allowed.has(id));
  if (remaining.length === 0) return [...allowed];

  const memberships = await serviceSelect<{ group_id: string }>(
    config, 'group_members', `select=group_id&user_id=eq.${senderId}`,
  );
  const groupIds = [...new Set(memberships.map((row) => row.group_id))];
  if (groupIds.length === 0) return [...allowed];

  const liveGroups = await serviceSelect<{ id: string }>(
    config, 'groups', `select=id&deleted_at=is.null&id=in.(${groupIds.join(',')})`,
  );
  if (liveGroups.length === 0) return [...allowed];

  const shared = await serviceSelect<{ user_id: string }>(
    config,
    'group_members',
    `select=user_id&group_id=in.(${liveGroups.map((group) => group.id).join(',')})&user_id=in.(${remaining.join(',')})`,
  );
  for (const row of shared) if (wanted.has(row.user_id)) allowed.add(row.user_id);
  return [...allowed];
}

/** Push tokens for the given users, read server-side and never returned to the caller. */
export async function pushTokensForUsers(config: SupabaseServerConfig, userIds: string[]): Promise<string[]> {
  if (userIds.length === 0) return [];
  const rows = await serviceSelect<{ push_token: string | null }>(
    config, 'users', `select=push_token&push_token=not.is.null&id=in.(${userIds.join(',')})`,
  );
  return [...new Set(rows.map((row) => row.push_token?.trim() ?? '').filter(Boolean))];
}

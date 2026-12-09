import type { SettlementCancellation } from '@/types/database';

export const SETTLED_BALANCE_THRESHOLD = 0.01;

/**
 * Settling pair carried on the cancellation row itself (mapped from the
 * `actor_user_id` / `friend_user_id` columns of the cancellation read RPCs).
 * Returns `undefined` when the row predates the columns.
 */
export function cancellationPairFromRow(
  cancellation: SettlementCancellation,
): readonly [string, string] | undefined {
  if (!cancellation.actorUserId || !cancellation.friendUserId) return undefined;
  return [cancellation.actorUserId, cancellation.friendUserId];
}

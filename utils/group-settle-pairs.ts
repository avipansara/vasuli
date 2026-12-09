import { toGroupScopedLine, type GroupPairTotal } from '@/services/group-pair-totals-service';

/**
 * Signed settle-screen balance for one member, in settle-screen convention
 * (negative = the member owes the viewer, positive = the viewer owes).
 *
 * Reads the bilateral pair total with the viewer (what the two people owe
 * each other), never the member's global group net: a member who owes
 * someone else in the group owes the viewer nothing. `get_group_pair_totals`
 * returns a row for every pair with any flow, so a missing pair is settled.
 *
 * Group scope only: the group settle screen settles group balances, so the
 * direct-ledger component of a combined pair net must not leak into the
 * offered amount.
 */
export function toSettleableBalance(input: {
  pairTotals: GroupPairTotal[];
  memberUserId: string;
  viewerUserId: string;
  preferredCurrency: string;
}): number {
  const { pairTotals, memberUserId, viewerUserId, preferredCurrency } = input;
  const lines = pairTotals
    .filter(
      total =>
        (total.fromUserId === memberUserId && total.toUserId === viewerUserId) ||
        (total.fromUserId === viewerUserId && total.toUserId === memberUserId),
    )
    .map(toGroupScopedLine);
  if (lines.length === 0) return 0;
  const entry = lines.find(candidate => candidate.currency === preferredCurrency)
    ?? lines.find(candidate => candidate.amount >= 0.01)
    ?? lines[0];
  // Canonical debtor -> creditor: member owes viewer => negative (receiving).
  const signed = entry.fromUserId === memberUserId ? -entry.amount : entry.amount;
  return signed === 0 ? 0 : signed;
}

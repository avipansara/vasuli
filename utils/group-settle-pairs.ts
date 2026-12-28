import { toGroupScopedLine, type GroupPairTotal } from '@/services/group-pair-totals-service';
import { isSettleableGroupBalance } from './group-settle-selection';

/** One balance to settle: a member can appear once per currency. */
export type GroupSettleRow<T> = {
  /** Unique per member and currency. */
  key: string;
  member: T;
  currency: string;
  /** Negative = the member owes the viewer, positive = the viewer owes. */
  balance: number;
};

/** Identifies a row, so a screen can open with it already selected. */
export function getGroupSettleRowKey(memberUserId: string, currency: string): string {
  return `${memberUserId}:${currency}`;
}

/**
 * Rows for the group settle screen: one per currency each member has open with
 * the viewer, preferred currency first. A member with nothing open gets a
 * single zero row, so the whole group stays visible.
 *
 * Reads the bilateral pair total with the viewer (what the two people owe
 * each other), never the member's global group net: a member who owes
 * someone else in the group owes the viewer nothing. `get_group_pair_totals`
 * returns a row for every pair with any flow, so a missing pair is settled.
 *
 * Group scope only: what the two people owe each other outside this group
 * must not leak into the offered amount.
 */
export function getGroupSettleRows<T extends { userId: string }>(input: {
  members: T[];
  pairTotals: GroupPairTotal[];
  viewerUserId: string;
  preferredCurrency: string;
}): GroupSettleRow<T>[] {
  const { members, pairTotals, viewerUserId, preferredCurrency } = input;
  const lines = pairTotals.map(toGroupScopedLine).filter(line => isSettleableGroupBalance(line.amount));

  return members.filter(member => member.userId !== viewerUserId).flatMap(member => {
    const row = (currency: string, balance: number): GroupSettleRow<T> => (
      { key: getGroupSettleRowKey(member.userId, currency), member, currency, balance }
    );
    const open = lines.flatMap(line => {
      if (line.fromUserId === member.userId && line.toUserId === viewerUserId) return [row(line.currency, -line.amount)];
      if (line.fromUserId === viewerUserId && line.toUserId === member.userId) return [row(line.currency, line.amount)];
      return [];
    });
    if (open.length === 0) return [row(preferredCurrency, 0)];
    return open.sort((a, b) =>
      Number(b.currency === preferredCurrency) - Number(a.currency === preferredCurrency)
      || a.currency.localeCompare(b.currency));
  });
}

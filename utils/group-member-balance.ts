import { toGroupScopedLine, type GroupPairTotal } from '@/services/group-pair-totals-service';

export type ViewerPairBalance = {
  amount: number;
  currency: string;
  /** Positive means the viewer owes the member; negative means the member owes the viewer. */
  signedAmount: number;
};

/**
 * Select the bilateral total for a member as seen by the current viewer.
 * A missing pair is distinct from a settled pair so callers never infer a
 * debt from a member's global group balance.
 *
 * Group scope only: member rows on the group page must show the group
 * component, never the combined net that folds direct-ledger debt in.
 */
export function getViewerPairBalance(input: {
  pairTotals: GroupPairTotal[];
  memberUserId: string;
  viewerUserId: string;
  preferredCurrency: string;
}): ViewerPairBalance | null {
  const lines = input.pairTotals
    .filter(total =>
      (total.fromUserId === input.memberUserId && total.toUserId === input.viewerUserId)
      || (total.fromUserId === input.viewerUserId && total.toUserId === input.memberUserId),
    )
    .map(toGroupScopedLine);

  if (lines.length === 0) return null;

  const entry = lines.find(candidate => candidate.currency === input.preferredCurrency && candidate.amount >= 0.01)
    ?? lines.find(candidate => candidate.amount >= 0.01)
    ?? lines.find(candidate => candidate.currency === input.preferredCurrency)
    ?? lines[0];
  const signedAmount = entry.fromUserId === input.viewerUserId ? entry.amount : -entry.amount;

  return {
    amount: entry.amount,
    currency: entry.currency,
    signedAmount,
  };
}

export type MemberGroupBalance = {
  /** Signed group net per currency; positive means the member gets money back. */
  byCurrency: ReadonlyMap<string, number>;
  /** Display entry: the preferred currency when outstanding there, else the first outstanding currency. */
  amount: number;
  currency: string;
  /** True only when every currency nets to zero. */
  settled: boolean;
  /**
   * True when any pair involving the member is still outstanding in any
   * currency. A member can net to zero (owed by one member, owing another)
   * and still have open pairs; the server's delete-group and remove-member
   * guards use this pair rule, so gate those actions on it.
   */
  hasOpenPairs: boolean;
};

/**
 * Each member's overall group balance, summed from the server's per-pair
 * group components (`get_group_pair_totals`). The pair totals are the
 * authoritative group ledger, so this only adds server numbers per currency;
 * it never re-derives balances from expenses or settlements. Members with no
 * pair activity are settled.
 */
export function getMemberGroupBalances(input: {
  pairTotals: GroupPairTotal[];
  memberUserIds: readonly string[];
  preferredCurrency: string;
}): Map<string, MemberGroupBalance> {
  const centsByMember = new Map<string, Map<string, number>>(
    input.memberUserIds.map(userId => [userId, new Map<string, number>()]),
  );
  const membersWithOpenPairs = new Set<string>();
  const add = (userId: string, currency: string, cents: number) => {
    const byCurrency = centsByMember.get(userId) ?? new Map<string, number>();
    byCurrency.set(currency, (byCurrency.get(currency) ?? 0) + cents);
    centsByMember.set(userId, byCurrency);
  };

  for (const total of input.pairTotals) {
    // user_a perspective: positive means user_b owes user_a.
    const cents = Math.round(total.groupAmount * 100);
    if (cents === 0) continue;
    membersWithOpenPairs.add(total.userA);
    membersWithOpenPairs.add(total.userB);
    add(total.userA, total.currency, cents);
    add(total.userB, total.currency, -cents);
  }

  const balances = new Map<string, MemberGroupBalance>();
  for (const [userId, centsByCurrency] of centsByMember) {
    const byCurrency = new Map(
      [...centsByCurrency].filter(([, cents]) => cents !== 0).map(([currency, cents]) => [currency, cents / 100]),
    );
    const outstanding = [...byCurrency.keys()].sort();
    const currency = byCurrency.has(input.preferredCurrency)
      ? input.preferredCurrency
      : outstanding[0] ?? input.preferredCurrency;
    balances.set(userId, {
      byCurrency,
      amount: byCurrency.get(currency) ?? 0,
      currency,
      settled: byCurrency.size === 0,
      hasOpenPairs: membersWithOpenPairs.has(userId),
    });
  }
  return balances;
}

/** Every pair in every currency is settled: the server's delete-group rule. */
export function areMemberGroupBalancesSettled(balances: ReadonlyMap<string, MemberGroupBalance>): boolean {
  for (const balance of balances.values()) {
    if (!balance.settled || balance.hasOpenPairs) return false;
  }
  return true;
}

import type {
  FriendGroupBalanceSummary,
  FriendRelationshipProjection,
  FriendRelationshipTotal,
} from '@/services/friend-detail-service';

/** Smallest amount treated as owed; matches the server's 0.01 threshold. */
const MIN_OUTSTANDING = 0.01;

/** One currency of a friend relationship: what to show and what to settle. */
export type FriendCurrencyScope = {
  currency: string;
  /** Signed total for this currency; positive means the friend owes you. */
  netAmount: number;
  directBalance: number;
  groupBalances: FriendGroupBalanceSummary[];
};

/** Currencies with money owed either way, in the server's order. */
export function outstandingCurrencyTotals(
  relationship: Pick<FriendRelationshipProjection, 'totalsByCurrency'>,
): FriendRelationshipTotal[] {
  return relationship.totalsByCurrency.filter(total => Math.abs(total.amount) >= MIN_OUTSTANDING);
}

function directBalanceIn(relationship: FriendRelationshipProjection, currency: string): number {
  if (relationship.directBalances) {
    return relationship.directBalances.find(entry => entry.currency === currency)?.amount ?? 0;
  }
  // Older servers report the direct balance only when it is in one currency.
  return relationship.directCurrency === currency ? relationship.directBalance : 0;
}

/**
 * The part of a relationship in one currency. Each currency settles on its
 * own, so a settlement plan only ever sees this currency's direct and group
 * balances.
 */
export function relationshipScopeForCurrency(
  relationship: FriendRelationshipProjection,
  currency: string,
): FriendCurrencyScope {
  const groupBalances = relationship.groupBalances.filter(group => group.currency === currency);
  const total = relationship.totalsByCurrency.find(entry => entry.currency === currency);
  return {
    currency,
    netAmount: total?.amount ?? 0,
    directBalance: directBalanceIn(relationship, currency),
    groupBalances,
  };
}

/**
 * Which currency the Settle screen opens in: the one asked for when it still
 * has a balance, else the only outstanding one. Undefined when several are
 * outstanding and none was chosen.
 */
export function chooseSettlementCurrency(
  relationship: FriendRelationshipProjection,
  requested?: string,
): string | undefined {
  const outstanding = outstandingCurrencyTotals(relationship);
  if (requested && outstanding.some(total => total.currency === requested)) return requested;
  if (outstanding.length === 1) return outstanding[0].currency;
  if (outstanding.length === 0) return relationship.zeroNetCurrency;
  return undefined;
}

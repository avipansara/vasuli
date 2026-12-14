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

type FriendBalanceSource = {
  /** Display balance; 0 when balances are in several currencies. */
  balance: number;
  /** Absent on older cached data, where only `balance` is known. */
  relationship?: Pick<FriendRelationshipProjection, 'totalsByCurrency'>;
};

/**
 * Whether money is owed either way with this friend, in any currency. A
 * friend owed in two currencies has a display balance of 0, so the balance
 * alone would list them as settled up.
 */
export function friendHasOutstandingBalance(friend: FriendBalanceSource): boolean {
  if (friend.relationship) return outstandingCurrencyTotals(friend.relationship).length > 0;
  return Math.abs(friend.balance) >= MIN_OUTSTANDING;
}

/** A signed total across all friends in one currency; positive means you are owed. */
export type CurrencyNetTotal = { currency: string; amount: number };

/**
 * Net totals across friends, one per currency, never added across currencies.
 * The preferred currency comes first, then the rest in the order first seen.
 * A friend without a relationship counts in the preferred currency.
 */
export function netTotalsByCurrency(
  friends: FriendBalanceSource[],
  preferredCurrency: string,
): CurrencyNetTotal[] {
  const totals = new Map<string, number>();
  const add = (currency: string, amount: number) => {
    totals.set(currency, (totals.get(currency) ?? 0) + amount);
  };

  for (const friend of friends) {
    if (friend.relationship) {
      for (const total of outstandingCurrencyTotals(friend.relationship)) add(total.currency, total.amount);
    } else if (Math.abs(friend.balance) >= MIN_OUTSTANDING) {
      add(preferredCurrency, friend.balance);
    }
  }

  const outstanding = [...totals.entries()]
    .map(([currency, amount]) => ({ currency, amount: Math.round(amount * 100) / 100 }))
    .filter(total => Math.abs(total.amount) >= MIN_OUTSTANDING);
  const preferred = outstanding.filter(total => total.currency === preferredCurrency);
  return [...preferred, ...outstanding.filter(total => total.currency !== preferredCurrency)];
}

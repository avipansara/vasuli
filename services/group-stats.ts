import type { GroupDetailReadModel } from './group-detail-read-model';
import type { MemberGroupBalance } from '@/utils/group-member-balance';

export interface GroupPayerStat {
  userId: string;
  name: string;
  total: number;
}

export interface GroupBalanceStat {
  userId: string;
  name: string;
  balance: number;
  currency: string;
  settled: boolean;
}

export interface GroupStats {
  /** Spending totals (`totalSpent`, `payerTotals`) are in this currency only. */
  spendCurrency: string;
  totalSpent: number;
  /** Expenses in other currencies, left out of the spending totals. */
  otherCurrencyExpenseCount: number;
  expenseCount: number;
  totalOutstanding: number;
  settledMemberCount: number;
  unsettledMemberCount: number;
  payerTotals: GroupPayerStat[];
  memberBalances: GroupBalanceStat[];
}

/**
 * `memberBalances` comes from `getMemberGroupBalances` over the server pair
 * totals. The outstanding total is in the preferred currency only, so
 * amounts in different currencies are never added together. Spending totals
 * use the preferred currency when the group has expenses in it, otherwise the
 * group's most-used expense currency.
 */
export function calculateGroupStats(
  detail: GroupDetailReadModel,
  memberBalances: ReadonlyMap<string, MemberGroupBalance>,
  preferredCurrency: string,
): GroupStats {
  const namesById = new Map(
    detail.members.map(member => [member.userId, member.user?.name || 'Unknown'])
  );

  for (const expense of detail.expenses) {
    if (!namesById.has(expense.paidBy)) {
      namesById.set(expense.paidBy, expense.paidByUser?.name || 'Unknown');
    }
  }

  const spendCurrency = pickSpendCurrency(detail.expenses.map(expense => expense.currency), preferredCurrency);
  const spendExpenses = detail.expenses.filter(expense => expense.currency === spendCurrency);

  // Sum in cents so many small amounts don't drift.
  const payerCents = new Map<string, number>();
  for (const expense of spendExpenses) {
    payerCents.set(expense.paidBy, (payerCents.get(expense.paidBy) || 0) + Math.round(expense.amount * 100));
  }
  const totalSpentCents = [...payerCents.values()].reduce((total, cents) => total + cents, 0);

  const balanceStats = detail.members
    .map(member => {
      const balance = memberBalances.get(member.userId);
      return {
        userId: member.userId,
        name: namesById.get(member.userId) || 'Unknown',
        balance: balance?.amount ?? 0,
        currency: balance?.currency ?? preferredCurrency,
        settled: balance?.settled ?? true,
      };
    })
    .sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));

  return {
    spendCurrency,
    totalSpent: totalSpentCents / 100,
    otherCurrencyExpenseCount: detail.expenses.length - spendExpenses.length,
    expenseCount: detail.expenses.length,
    totalOutstanding: [...memberBalances.values()].reduce(
      (total, balance) => total + Math.max(-(balance.byCurrency.get(preferredCurrency) ?? 0), 0),
      0,
    ),
    settledMemberCount: balanceStats.filter(member => member.settled).length,
    unsettledMemberCount: balanceStats.filter(member => !member.settled).length,
    payerTotals: [...payerCents.entries()]
      .map(([userId, cents]) => ({
        userId,
        name: namesById.get(userId) || 'Unknown',
        total: cents / 100,
      }))
      .sort((a, b) => b.total - a.total),
    memberBalances: balanceStats,
  };
}

function pickSpendCurrency(currencies: string[], preferredCurrency: string): string {
  if (currencies.length === 0 || currencies.includes(preferredCurrency)) return preferredCurrency;
  const counts = new Map<string, number>();
  for (const currency of currencies) counts.set(currency, (counts.get(currency) ?? 0) + 1);
  return [...counts.entries()].sort(([a, countA], [b, countB]) => countB - countA || a.localeCompare(b))[0][0];
}

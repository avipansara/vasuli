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
  totalSpent: number;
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
 * amounts in different currencies are never added together.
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

  const payerTotals = new Map<string, number>();
  for (const expense of detail.expenses) {
    payerTotals.set(expense.paidBy, (payerTotals.get(expense.paidBy) || 0) + expense.amount);
  }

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
    totalSpent: detail.expenses.reduce((total, expense) => total + expense.amount, 0),
    expenseCount: detail.expenses.length,
    totalOutstanding: [...memberBalances.values()].reduce(
      (total, balance) => total + Math.max(-(balance.byCurrency.get(preferredCurrency) ?? 0), 0),
      0,
    ),
    settledMemberCount: balanceStats.filter(member => member.settled).length,
    unsettledMemberCount: balanceStats.filter(member => !member.settled).length,
    payerTotals: [...payerTotals.entries()]
      .map(([userId, total]) => ({
        userId,
        name: namesById.get(userId) || 'Unknown',
        total,
      }))
      .sort((a, b) => b.total - a.total),
    memberBalances: balanceStats,
  };
}

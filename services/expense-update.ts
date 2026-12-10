import type { QueryCacheAdapter, QueryCacheKey } from './query-cache-adapter';
import type { Expense, ExpenseSplit } from '@/types/database';
import { normalizeBalance } from '@/utils/currency';

export type EditableSplit = Pick<ExpenseSplit, 'userId' | 'amount' | 'splitType' | 'percentage'>;

type HomeFriend = { id: string; balance: number; recentExpenses?: Expense[] };

export type ExpenseChanges = Pick<Expense, 'description' | 'amount' | 'paidBy'> & Partial<Pick<Expense, 'date' | 'effectiveDate'>>;

export type UpdateExpenseInput = {
  original: Expense;
  originalSplits: EditableSplit[];
  /** The edited fields; `date`/`effectiveDate` only when the date changed. */
  changes: ExpenseChanges;
  /** The splits the expense will have after saving. */
  splits: EditableSplit[];
  /** False when the saved split rows are kept as they are. */
  splitsChanged: boolean;
  currentUserId: string;
  cache: QueryCacheAdapter;
  homeKey: QueryCacheKey;
  activityKey: QueryCacheKey;
  /** Everything refreshed once the edit is saved (see `getExpenseImpactKeys`). */
  invalidationKeys: readonly QueryCacheKey[];
  save(expenseId: string, updates: Partial<Expense>, splits?: EditableSplit[]): Promise<void>;
  navigateBack(): void;
  logActivity(input: { participantIds: string[] }): Promise<void>;
  notify(input: { participantIds: string[] }): Promise<void>;
  warn(error: unknown): void;
  now?: () => number;
};

function getHomeBalanceDelta(expense: Expense, splits: EditableSplit[], friendId: string, currentUserId: string) {
  if (expense.paidBy === currentUserId) return splits.find(split => split.userId === friendId)?.amount ?? 0;
  if (expense.paidBy === friendId) return -(splits.find(split => split.userId === currentUserId)?.amount ?? 0);
  return 0;
}

/** Moves each friend's Home balance from the old allocation to the new one. */
export function applyEditToHomeFriends<T extends HomeFriend>(
  friends: T[] | undefined,
  previous: { expense: Expense; splits: EditableSplit[] },
  next: { expense: Expense; splits: EditableSplit[] },
  currentUserId: string,
): T[] | undefined {
  return friends?.map(friend => {
    const nextDelta = getHomeBalanceDelta(next.expense, next.splits, friend.id, currentUserId);
    const netDelta = nextDelta - getHomeBalanceDelta(previous.expense, previous.splits, friend.id, currentUserId);
    const recentExpenses = friend.recentExpenses?.filter(expense => expense.id !== previous.expense.id) ?? [];
    return {
      ...friend,
      balance: normalizeBalance(friend.balance + netDelta),
      recentExpenses: nextDelta === 0
        ? recentExpenses
        : [{ ...next.expense, amount: Math.abs(nextDelta) }, ...recentExpenses].slice(0, 2),
    };
  });
}

/**
 * Saves an edited expense: Home balances update before the request, the
 * screen closes, and the change is rolled back if saving fails. Activity
 * and notifications run after the visible surfaces refresh and never fail
 * the edit.
 */
export async function updateExpense(input: UpdateExpenseInput): Promise<void> {
  const { original, changes } = input;
  const updated: Expense = { ...original, ...changes, updatedAt: (input.now ?? Date.now)() };
  const previous = await input.cache.capture([input.homeKey]);
  input.cache.set<HomeFriend[] | undefined>(input.homeKey, current => applyEditToHomeFriends(
    current,
    { expense: original, splits: input.originalSplits },
    { expense: updated, splits: input.splits },
    input.currentUserId,
  ));
  input.navigateBack();

  try {
    const { paidBy, ...fields } = changes;
    await input.save(
      original.id,
      { ...fields, ...(paidBy !== original.paidBy ? { paidBy } : {}) },
      input.splitsChanged ? input.splits : undefined,
    );
  } catch (error) {
    if (previous.entries.some(entry => entry.value !== undefined)) await input.cache.restore(previous);
    await Promise.allSettled([input.cache.invalidate(input.homeKey)]);
    throw error;
  }

  // Refresh visible surfaces before the slow follow-up work so updated
  // balances and amounts appear without waiting on push notifications.
  await Promise.allSettled(input.invalidationKeys.map(key => input.cache.invalidate(key)));

  try {
    const participantIds = [...new Set([
      ...input.originalSplits.map(split => split.userId),
      ...input.splits.map(split => split.userId),
    ])];
    await input.logActivity({ participantIds });
    void input.cache.invalidate(input.activityKey);
    await input.notify({ participantIds: participantIds.filter(userId => userId !== input.currentUserId) });
  } catch (error) {
    input.warn(error);
  }
}

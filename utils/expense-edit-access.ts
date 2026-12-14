import type { Expense, ExpenseSplit } from '@/types/database';
import type { ExpenseDetailsIssue } from '@/utils/expense-form';

/**
 * Whether the current user can change an expense's amount or who is in it.
 *
 * Split rows are visible only to the payer and the people in the split, so
 * someone who added an expense for others cannot see (or replace) its split.
 * They can still rename, re-date or delete it; the people in it own the rest.
 */
export function canChangeExpenseSplit(
  expense: Pick<Expense, 'paidBy'>,
  splits: Pick<ExpenseSplit, 'userId'>[],
  currentUserId: string,
): boolean {
  return expense.paidBy === currentUserId || splits.some(split => split.userId === currentUserId);
}

/**
 * Whether the edit form can be saved. When the split is locked, the split
 * draft is never sent, so only the description matters.
 */
export function canSaveExpenseEdit(input: {
  splitLocked: boolean;
  issues: ExpenseDetailsIssue[];
  splitCount: number;
}): boolean {
  if (input.splitLocked) return !input.issues.includes('description-required');
  return input.splitCount > 0 && input.issues.every(issue => issue === 'split-invalid');
}

import { queryKeys } from '@/services/query-keys';

export type QueryKey = readonly unknown[];

export type ExpenseImpact = {
  /** The saved expense, when it already has an id. */
  expenseId?: string;
  /** The recurring rule an occurrence came from. */
  recurringRuleId?: string | null;
  /** Every group the expense belonged to before or after the change. */
  groupIds?: readonly (string | null | undefined)[];
};

export function uniqueQueryKeys(keys: readonly QueryKey[]): QueryKey[] {
  const seen = new Set<string>();
  return keys.filter(key => {
    const serialized = JSON.stringify(key);
    if (seen.has(serialized)) return false;
    seen.add(serialized);
    return true;
  });
}

/**
 * Every cached surface that shows an expense or a balance it changes:
 * creating, editing, and deleting an expense all refresh these. The friend
 * and activity scope keys are prefixes, so they also cover each friend
 * detail and every activity search.
 */
export function getExpenseImpactKeys(
  currentUserId: string,
  { expenseId, recurringRuleId, groupIds = [] }: ExpenseImpact,
): QueryKey[] {
  const groups = [...new Set(groupIds.filter((groupId): groupId is string => !!groupId))];
  return uniqueQueryKeys([
    ...(expenseId
      ? [queryKeys.expenses.detail(expenseId), queryKeys.expenses.editForm(currentUserId, expenseId)]
      : []),
    ...(recurringRuleId
      ? [
        queryKeys.recurringExpenses.detail(currentUserId, recurringRuleId),
        queryKeys.recurringExpenses.occurrences(currentUserId, recurringRuleId),
      ]
      : []),
    queryKeys.expenses.list(currentUserId),
    queryKeys.activity.listScope(currentUserId),
    queryKeys.friends.home(currentUserId),
    queryKeys.friends.detailScope(currentUserId),
    queryKeys.groups.list(currentUserId),
    ...groups.flatMap(groupId => [
      queryKeys.groups.detail(currentUserId, groupId),
      queryKeys.groups.pairTotals(currentUserId, groupId),
    ]),
  ]);
}

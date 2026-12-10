import { getExpenseImpactKeys, uniqueQueryKeys, type QueryKey } from '@/services/expense-impact-invalidation';
import { queryKeys } from '@/services/query-keys';

type ExpenseDeletionInvalidationOptions = {
  expenseId: string;
  recurringRuleId?: string;
  groupId?: string;
};

/**
 * A deletion refreshes everything an edit does, plus every cached expense
 * detail and group read model, since any of them can list the deleted expense.
 */
export function getExpenseDeletionInvalidationKeys(
  currentUserId: string,
  { expenseId, recurringRuleId, groupId }: ExpenseDeletionInvalidationOptions,
): readonly QueryKey[] {
  return uniqueQueryKeys([
    ...getExpenseImpactKeys(currentUserId, { expenseId, recurringRuleId, groupIds: [groupId] }),
    queryKeys.expenses.detailScope(),
    ...(groupId
      ? [queryKeys.groups.detailScope(currentUserId), queryKeys.groups.pairTotalsScope(currentUserId)]
      : []),
  ]);
}

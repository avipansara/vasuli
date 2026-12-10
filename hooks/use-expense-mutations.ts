import { activityService } from '@/services/activity-service';
import { getExpenseImpactKeys } from '@/services/expense-impact-invalidation';
import { submitExpense, type ExpenseSplitInput, type SubmitExpenseInput } from '@/services/expense-intake';
import { expenseService } from '@/services/expense-service';
import { updateExpense, type EditableSplit, type ExpenseChanges } from '@/services/expense-update';
import { createExpenseUpdatedNotification, notificationService } from '@/services/notification-service';
import { createReactQueryCacheAdapter } from '@/services/query-cache-adapter';
import { queryKeys } from '@/services/query-keys';
import { userService } from '@/services/user-service';
import type { Expense, User } from '@/types/database';
import { getExpenseActivityChanges } from '@/utils/activity-metadata';
import { useMutation, useQueryClient } from '@tanstack/react-query';

export type CreateExpenseRequest = Pick<SubmitExpenseInput,
  'target' | 'description' | 'amount' | 'currency' | 'date' | 'payerId' | 'splits' | 'group' | 'navigateBack'>;

export type UpdateExpenseRequest = {
  original: Expense;
  originalSplits: EditableSplit[];
  changes: ExpenseChanges;
  splits: EditableSplit[];
  splitsChanged: boolean;
  group?: { id: string; name: string };
  navigateBack(): void;
};

/**
 * Saves new and edited expenses, keeping the optimistic updates, cache
 * refresh, activity, and notifications for every expense surface in one place.
 */
export function useExpenseMutations(currentUser: User | null) {
  const queryClient = useQueryClient();
  const currentUserId = currentUser?.id ?? '';
  const userName = currentUser?.name || 'Someone';

  const create = useMutation({
    mutationFn: async (request: CreateExpenseRequest) => {
      if (!currentUser) throw new Error('Sign in to add an expense');
      const { target } = request;
      const groupId = target.kind === 'group' ? target.groupId : undefined;
      return submitExpense({
        ...request,
        currentUserId,
        currentUser,
        cache: createReactQueryCacheAdapter(queryClient),
        keys: {
          home: queryKeys.friends.home(currentUserId),
          groupDetail: groupId ? queryKeys.groups.detail(currentUserId, groupId) : undefined,
          friendDetails: target.kind === 'friends'
            ? target.friendIds.map(friendId => queryKeys.friends.detail(currentUserId, friendId))
            : [],
        },
        invalidationKeys: getExpenseImpactKeys(currentUserId, { groupIds: [groupId] }),
        save: (expense, splits: ExpenseSplitInput[]) => expenseService.create(expense, splits),
        logActivity: async ({ expense, userName: name, groupName }) => {
          await activityService.logExpenseCreated({
            expenseId: expense.id,
            userId: currentUserId,
            userName: name,
            description: expense.description,
            amount: expense.amount,
            groupId: expense.groupId,
            groupName,
          });
        },
        warn: error => console.warn('Expense follow-up failed:', error),
      });
    },
  });

  const update = useMutation({
    mutationFn: async (request: UpdateExpenseRequest) => {
      const { original, changes, group, splitsChanged } = request;
      return updateExpense({
        ...request,
        currentUserId,
        cache: createReactQueryCacheAdapter(queryClient),
        homeKey: queryKeys.friends.home(currentUserId),
        activityKey: queryKeys.activity.listScope(currentUserId),
        invalidationKeys: getExpenseImpactKeys(currentUserId, {
          expenseId: original.id,
          recurringRuleId: original.recurringRuleId,
          groupIds: [original.groupId],
        }),
        save: (expenseId, updates, splits) => expenseService.update(expenseId, updates, splits),
        logActivity: async ({ participantIds }) => {
          await activityService.logExpenseUpdated({
            expenseId: original.id,
            userId: currentUserId,
            userName,
            description: changes.description,
            amount: changes.amount,
            groupId: group?.id,
            groupName: group?.name,
            participantIds,
            changes: getExpenseActivityChanges(original, changes, splitsChanged),
          });
        },
        notify: async ({ participantIds }) => {
          const pushTokens = (await userService.getByIds(participantIds))
            .flatMap(person => person.pushToken ? [person.pushToken] : []);
          if (pushTokens.length === 0) return;
          await notificationService.sendNotificationToUsers(pushTokens, createExpenseUpdatedNotification(
            original.id, changes.description, changes.amount, userName, group?.name, group?.id,
          ));
        },
        warn: error => console.warn('Expense updated, but follow-up work failed:', error),
      });
    },
  });

  return { create, update };
}

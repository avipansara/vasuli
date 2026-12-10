import { describe, expect, it } from 'vitest';
import { getExpenseDeletionInvalidationKeys } from '@/services/expense-deletion-invalidation';

describe('expense deletion cache invalidation', () => {
  it('invalidates all direct-expense surfaces, covering each Friend detail through its scope', () => {
    expect(getExpenseDeletionInvalidationKeys('current-user', { expenseId: 'expense-1' })).toEqual([
      ['expenses', 'detail', 'expense-1'],
      ['expenses', 'edit-form', 'current-user', 'expense-1'],
      ['expenses', 'list', 'current-user'],
      ['activity', 'list', 'current-user'],
      ['friends', 'home', 'current-user'],
      ['friends', 'detail', 'current-user'],
      ['groups', 'list', 'current-user'],
      ['expenses', 'detail'],
    ]);
  });

  it('invalidates group and cached Friend detail surfaces without duplicate keys', () => {
    expect(getExpenseDeletionInvalidationKeys('current-user', {
      expenseId: 'expense-1',
      groupId: 'group-1',
    })).toEqual([
      ['expenses', 'detail', 'expense-1'],
      ['expenses', 'edit-form', 'current-user', 'expense-1'],
      ['expenses', 'list', 'current-user'],
      ['activity', 'list', 'current-user'],
      ['friends', 'home', 'current-user'],
      ['friends', 'detail', 'current-user'],
      ['groups', 'list', 'current-user'],
      ['groups', 'detail', 'current-user', 'group-1'],
      ['groups', 'pair-totals', 'current-user', 'group-1'],
      ['expenses', 'detail'],
      ['groups', 'detail', 'current-user'],
      ['groups', 'pair-totals', 'current-user'],
    ]);
  });

  it('refreshes the recurrence history when deleting a posted occurrence', () => {
    const keys = getExpenseDeletionInvalidationKeys('current-user', {
      expenseId: 'expense-1',
      recurringRuleId: 'rule-1',
    });
    expect(keys).toContainEqual(['recurring-expenses', 'detail', 'current-user', 'rule-1']);
    expect(keys).toContainEqual(['recurring-expenses', 'occurrences', 'current-user', 'rule-1']);
  });
});

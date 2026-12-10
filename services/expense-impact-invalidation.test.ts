import { describe, expect, it } from 'vitest';
import { getExpenseImpactKeys } from '@/services/expense-impact-invalidation';

describe('expense impact cache invalidation', () => {
  it('refreshes the shared expense, balance, and activity surfaces for a direct expense', () => {
    expect(getExpenseImpactKeys('me', {})).toEqual([
      ['expenses', 'list', 'me'],
      ['activity', 'list', 'me'],
      ['friends', 'home', 'me'],
      ['friends', 'detail', 'me'],
      ['groups', 'list', 'me'],
    ]);
  });

  it('adds the expense, its recurring rule, and each affected group once', () => {
    const keys = getExpenseImpactKeys('me', {
      expenseId: 'expense-1',
      recurringRuleId: 'rule-1',
      groupIds: ['group-1', undefined, 'group-2', 'group-1', null],
    });
    expect(keys).toEqual([
      ['expenses', 'detail', 'expense-1'],
      ['recurring-expenses', 'detail', 'me', 'rule-1'],
      ['recurring-expenses', 'occurrences', 'me', 'rule-1'],
      ['expenses', 'list', 'me'],
      ['activity', 'list', 'me'],
      ['friends', 'home', 'me'],
      ['friends', 'detail', 'me'],
      ['groups', 'list', 'me'],
      ['groups', 'detail', 'me', 'group-1'],
      ['groups', 'pair-totals', 'me', 'group-1'],
      ['groups', 'detail', 'me', 'group-2'],
      ['groups', 'pair-totals', 'me', 'group-2'],
    ]);
  });
});

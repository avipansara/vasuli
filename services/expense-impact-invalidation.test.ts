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
});

import { describe, expect, it } from 'vitest';
import { calculateExpenseSplits, getEvenSplitValues, getSplitProgress, resolveExpenseSplits } from './split-validation';

describe('split validation', () => {
  it('shows live exact amounts and the remaining balance', () => {
    const progress = getSplitProgress(['you', 'friend'], 30, 'unequal', { you: '10', friend: '12' });
    expect(progress.allocated).toBe(22);
    expect(progress.remaining).toBe(8);
    expect(progress.isBalanced).toBe(false);
    expect(progress.people[1].amount).toBe(12);
  });

  it('calculates percentage amounts from the live total', () => {
    const progress = getSplitProgress(['you', 'friend'], 80, 'percentage', { you: '25', friend: '75' });
    expect(progress.isBalanced).toBe(true);
    expect(progress.people.map(person => person.amount)).toEqual([20, 60]);
  });

  it('provides one-tap even values for every editable method', () => {
    expect(getEvenSplitValues(['you', 'friend'], 'unequal', 30)).toEqual({ you: '15.00', friend: '15.00' });
    expect(getEvenSplitValues(['you', 'friend'], 'percentage')).toEqual({ you: '50.00', friend: '50.00' });
    expect(getEvenSplitValues(['you', 'friend'], 'shares')).toEqual({ you: '1', friend: '1' });
  });

  it('makes one-tap percentages total exactly 100 for three-person groups', () => {
    const values = getEvenSplitValues(['you', 'friend', 'other'], 'percentage');

    expect(values).toEqual({ you: '33.34', friend: '33.33', other: '33.33' });
    expect(getSplitProgress(['you', 'friend', 'other'], 100, 'percentage', values).isBalanced).toBe(true);
  });

  it('calculates shares proportionally and omits zero-share participants', () => {
    expect(calculateExpenseSplits(
      ['you', 'friend', 'other'],
      60,
      'shares',
      { you: '1', friend: '2', other: '0' },
    )).toEqual({
      splits: [
        { userId: 'you', amount: 20, splitType: 'exact' },
        { userId: 'friend', amount: 40, splitType: 'exact' },
      ],
    });
  });

  it('validates unequal splits using the cents that will be stored', () => {
    const result = calculateExpenseSplits(
      ['you', 'friend'],
      30,
      'unequal',
      { you: '10.005', friend: '19.995' },
    );

    expect(result.splits).toBeNull();
    expect(result.error).toContain('Current total: $30.01');
  });

  it('rejects negative values consistently for progress and save', () => {
    const values = { you: '-1', friend: '2' };
    expect(getSplitProgress(['you', 'friend'], 30, 'shares', values).isBalanced).toBe(false);
    expect(calculateExpenseSplits(['you', 'friend'], 30, 'shares', values)).toEqual({
      splits: null,
      error: 'Split values must be zero or greater',
    });
  });

  it('rejects shares when no participant has a positive share', () => {
    expect(calculateExpenseSplits(['you', 'friend'], 30, 'shares', { you: '0', friend: '0' })).toEqual({
      splits: null,
      error: 'Please enter at least one share',
    });
  });

  describe('resolveExpenseSplits', () => {

    it('selects percentages for percentage method', () => {
      const result = resolveExpenseSplits(['you', 'friend'], 100, 'percentage', {
        amounts: { you: '10', friend: '20' },
        percentages: { you: '40', friend: '60' },
        shares: { you: '1', friend: '1' },
      });
      expect(result.splits).toEqual([
        { userId: 'you', amount: 40, splitType: 'percentage', percentage: 40 },
        { userId: 'friend', amount: 60, splitType: 'percentage', percentage: 60 },
      ]);
    });
  });
});

// The create_expense and update_expense RPCs reject splits that are not whole
// cents adding up exactly to the amount, so every method must hand out the
// leftover cents itself.
describe('splits add up to the amount to the cent', () => {
  const toCents = (amount: number) => Math.round(amount * 100);
  const ids = (count: number) => Array.from({ length: count }, (_, index) => `user-${index}`);
  function expectExact(splits: { amount: number }[] | null, total: number) {
    expect(splits).not.toBeNull();
    for (const split of splits ?? []) expect(Math.round(split.amount * 100) / 100).toBe(split.amount);
    expect((splits ?? []).reduce((sum, split) => sum + toCents(split.amount), 0)).toBe(toCents(total));
  }

  it('splits awkward totals equally, giving the leftover cents to the first people', () => {
    expect(calculateExpenseSplits(ids(3), 10, 'equal', {}).splits?.map(split => split.amount)).toEqual([3.34, 3.33, 3.33]);
    expect(calculateExpenseSplits(ids(7), 100, 'equal', {}).splits?.map(split => split.amount))
      .toEqual([14.29, 14.29, 14.29, 14.29, 14.28, 14.28, 14.28]);
    expect(calculateExpenseSplits(ids(3), 0.01, 'equal', {}).splits?.map(split => split.amount)).toEqual([0.01, 0, 0]);
  });

  it('holds for equal, percentage, and share splits across many totals', () => {
    const totals = [0.01, 0.02, 0.29, 1, 9.99, 10, 33.33, 89.99, 100, 128.4, 999.99, 1234.57, 100000.01];
    for (const total of totals) {
      for (let count = 1; count <= 9; count += 1) {
        const userIds = ids(count);
        expectExact(calculateExpenseSplits(userIds, total, 'equal', {}).splits, total);
        expectExact(calculateExpenseSplits(userIds, total, 'percentage', getEvenSplitValues(userIds, 'percentage')).splits, total);
        const shares = Object.fromEntries(userIds.map((id, index) => [id, String(index + 1)]));
        expectExact(calculateExpenseSplits(userIds, total, 'shares', shares).splits, total);
      }
    }
  });

  it('holds for percentages of odd totals', () => {
    const userIds = ids(3);
    for (const total of [10, 77.77, 101.01, 1000.03]) {
      expectExact(calculateExpenseSplits(userIds, total, 'percentage', {
        'user-0': '33.33', 'user-1': '33.33', 'user-2': '33.34',
      }).splits, total);
      expectExact(calculateExpenseSplits(userIds, total, 'percentage', {
        'user-0': '12.5', 'user-1': '12.5', 'user-2': '75',
      }).splits, total);
    }
  });

  // Regression: one-tap amounts rounded each share up and left the last
  // person the rest, so 0.05 among 9 became 0.01 x 8 + 0, which never balanced.
  it('holds for one-tap exact amounts, even with fewer cents than people', () => {
    expect(getEvenSplitValues(ids(9), 'unequal', 0.05)).toEqual({
      'user-0': '0.01', 'user-1': '0.01', 'user-2': '0.01', 'user-3': '0.01', 'user-4': '0.01',
      'user-5': '0.00', 'user-6': '0.00', 'user-7': '0.00', 'user-8': '0.00',
    });
    expect(getEvenSplitValues(ids(3), 'unequal', 10)).toEqual({ 'user-0': '3.34', 'user-1': '3.33', 'user-2': '3.33' });
    for (const total of [10, 100, 89.99, 0.05, 0.07, 1234.57]) {
      for (let count = 1; count <= 9; count += 1) {
        const userIds = ids(count);
        expectExact(calculateExpenseSplits(userIds, total, 'unequal', getEvenSplitValues(userIds, 'unequal', total)).splits, total);
      }
    }
  });
});

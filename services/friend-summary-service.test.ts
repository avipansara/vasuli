import { describe, expect, it } from 'vitest';
import { calculateFriendSummaryTotals } from '@/services/friend-summary-service';

describe('calculateFriendSummaryTotals', () => {
  it('splits cached friend balances into owed and owing totals', () => {
    expect(calculateFriendSummaryTotals([
      { balance: 42.5 },
      { balance: -12.25 },
      { balance: 0 },
      { balance: 0.005 },
      { balance: -0.005 },
    ])).toEqual({
      totalOwed: 42.5,
      totalOwing: 12.25,
    });
  });
});

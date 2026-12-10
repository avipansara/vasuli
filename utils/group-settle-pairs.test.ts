import { describe, expect, it } from 'vitest';
import { toGroupScopedLine } from '@/services/group-pair-totals-service';
import { toSettleableBalance } from './group-settle-pairs';
import type { GroupPairTotal } from '@/services/group-pair-totals-service';

const pair = (
  from: string,
  to: string,
  amount: number,
  currency = 'USD',
  groupAmount = amount,
  directAmount = 0,
): GroupPairTotal => ({
  // groupAmount uses user_a perspective: positive means user_b owes user_a.
  userA: to,
  userB: from,
  currency,
  groupAmount,
  directAmount,
  fromUserId: from,
  toUserId: to,
  amount,
});

describe('toSettleableBalance', () => {

  it('maps viewer-owes-member to a positive balance', () => {
    expect(toSettleableBalance({
      pairTotals: [pair('viewer', 'member', 100)],
      memberUserId: 'member',
      viewerUserId: 'viewer',
      preferredCurrency: 'USD',
    })).toBe(100);
  });

  it('treats a pair with no flows as settled, never the member global net', () => {
    expect(toSettleableBalance({
      pairTotals: [],
      memberUserId: 'stranger',
      viewerUserId: 'viewer',
      preferredCurrency: 'USD',
    })).toBe(0);
  });

  it('prefers the requested currency, then any outstanding entry', () => {
    const totals = [pair('member', 'viewer', 10, 'EUR'), pair('member', 'viewer', 20, 'USD')];
    expect(toSettleableBalance({
      pairTotals: totals,
      memberUserId: 'member',
      viewerUserId: 'viewer',
      preferredCurrency: 'USD',
    })).toBe(-20);
  });

  it('returns zero for settled-with-flows pairs', () => {
    expect(toSettleableBalance({
      pairTotals: [pair('member', 'viewer', 0)],
      memberUserId: 'member',
      viewerUserId: 'viewer',
      preferredCurrency: 'USD',
    })).toBe(0);
  });
});

describe('toGroupScopedLine', () => {

  it('keeps canonical orientation with zero amount for settled pairs', () => {
    expect(toGroupScopedLine({
      userA: 'a',
      userB: 'b',
      currency: 'USD',
      groupAmount: 0,
      directAmount: 0,
      fromUserId: 'b',
      toUserId: 'a',
      amount: 0,
    })).toEqual({ fromUserId: 'b', toUserId: 'a', amount: 0, currency: 'USD' });
  });
});

import { describe, expect, it } from 'vitest';
import { toGroupScopedLine } from '@/services/group-pair-totals-service';
import { getGroupSettleRowKey, getGroupSettleRows } from './group-settle-pairs';
import type { GroupPairTotal } from '@/services/group-pair-totals-service';

const pair = (
  from: string,
  to: string,
  amount: number,
  currency = 'USD',
  groupAmount = amount,
): GroupPairTotal => ({
  // groupAmount uses user_a perspective: positive means user_b owes user_a.
  userA: to,
  userB: from,
  currency,
  groupAmount,
  fromUserId: from,
  toUserId: to,
  amount,
});

describe('getGroupSettleRows', () => {
  const rows = (pairTotals: GroupPairTotal[], userIds = ['viewer', 'member']) => getGroupSettleRows({
    members: userIds.map(userId => ({ userId })),
    pairTotals,
    viewerUserId: 'viewer',
    preferredCurrency: 'USD',
  }).map(({ key, currency, balance }) => ({ key, currency, balance }));

  it('offers a balance in the currency it is owed in, not the preferred one', () => {
    expect(rows([pair('member', 'viewer', 300, 'GBP'), pair('member', 'viewer', 0)])).toEqual([
      { key: 'member:GBP', currency: 'GBP', balance: -300 },
    ]);
  });

  it('gives a member one row per open currency, preferred first, each with its own direction', () => {
    expect(rows([
      pair('member', 'viewer', 500, 'INR'),
      pair('viewer', 'member', 10, 'GBP'),
      pair('member', 'viewer', 20),
    ])).toEqual([
      { key: 'member:USD', currency: 'USD', balance: -20 },
      { key: 'member:GBP', currency: 'GBP', balance: 10 },
      { key: 'member:INR', currency: 'INR', balance: -500 },
    ]);
  });

  it('finds the exact balance a screen was opened for, never another currency', () => {
    const open = rows([pair('member', 'viewer', 10, 'GBP'), pair('member', 'viewer', 10)]);
    expect(open.find(row => row.key === getGroupSettleRowKey('member', 'GBP'))?.currency).toBe('GBP');
    expect(open.find(row => row.key === getGroupSettleRowKey('member', 'INR'))).toBeUndefined();
  });

  it('keeps a settled member as one zero row and ignores what they owe others', () => {
    expect(rows([pair('member', 'other', 40, 'GBP'), pair('member', 'viewer', 0)])).toEqual([
      { key: 'member:USD', currency: 'USD', balance: 0 },
    ]);
  });

  it('uses the group part of a pair total, not the combined net', () => {
    expect(rows([pair('member', 'viewer', 100, 'GBP', 25)])).toEqual([
      { key: 'member:GBP', currency: 'GBP', balance: -25 },
    ]);
  });
});

describe('toGroupScopedLine', () => {

  it('keeps canonical orientation with zero amount for settled pairs', () => {
    expect(toGroupScopedLine({
      userA: 'a',
      userB: 'b',
      currency: 'USD',
      groupAmount: 0,
      fromUserId: 'b',
      toUserId: 'a',
      amount: 0,
    })).toEqual({ fromUserId: 'b', toUserId: 'a', amount: 0, currency: 'USD' });
  });
});

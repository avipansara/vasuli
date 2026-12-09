import { describe, expect, it } from 'vitest';
import type { GroupPairTotal } from '@/services/group-pair-totals-service';
import { areMemberGroupBalancesSettled, getMemberGroupBalances, getViewerPairBalance } from './group-member-balance';

const pair = (fromUserId: string, toUserId: string, amount: number, currency = 'USD'): GroupPairTotal => ({
  // Group-scoped fixture: the combined from/to matches the group direction.
  userA: fromUserId,
  userB: toUserId,
  currency,
  groupAmount: -amount,
  directAmount: 0,
  fromUserId,
  toUserId,
  amount,
});

describe('getViewerPairBalance', () => {
  const base = { memberUserId: 'member', viewerUserId: 'viewer', preferredCurrency: 'USD' };

  it('marks a member owing the viewer with a negative signed amount', () => {
    expect(getViewerPairBalance({ pairTotals: [pair('member', 'viewer', 18)], ...base })).toMatchObject({
      amount: 18,
      signedAmount: -18,
    });
  });

  it('marks the viewer owing a member with a positive signed amount', () => {
    expect(getViewerPairBalance({ pairTotals: [pair('viewer', 'member', 7)], ...base })).toMatchObject({
      amount: 7,
      signedAmount: 7,
    });
  });

  it('returns null for a member with no bilateral pair', () => {
    expect(getViewerPairBalance({ pairTotals: [], ...base })).toBeNull();
  });

  it('keeps an explicitly settled pair distinct from a missing pair', () => {
    expect(getViewerPairBalance({ pairTotals: [pair('member', 'viewer', 0)], ...base })).toMatchObject({
      amount: 0,
      signedAmount: -0,
    });
  });

  it('prefers the viewer currency when multiple pair currencies exist', () => {
    expect(getViewerPairBalance({
      pairTotals: [pair('member', 'viewer', 10, 'EUR'), pair('member', 'viewer', 20, 'USD')],
      ...base,
    })).toMatchObject({ amount: 20, currency: 'USD', signedAmount: -20 });
  });

  it('prefers an outstanding other currency over a settled preferred currency', () => {
    expect(getViewerPairBalance({
      pairTotals: [pair('member', 'viewer', 0, 'USD'), pair('member', 'viewer', 12, 'EUR')],
      ...base,
    })).toMatchObject({ amount: 12, currency: 'EUR', signedAmount: -12 });
  });

  it('shows the group component, not the combined net, for mixed-scope pairs', () => {
    // Mixed-scope shape: group 49.49 + direct 44.50 = 93.99 combined.
    const mixed: GroupPairTotal = {
      userA: 'member',
      userB: 'viewer',
      currency: 'USD',
      groupAmount: -49.49,
      directAmount: -44.5,
      fromUserId: 'viewer',
      toUserId: 'member',
      amount: -93.99,
    };
    expect(getViewerPairBalance({
      pairTotals: [mixed],
      memberUserId: 'member',
      viewerUserId: 'viewer',
      preferredCurrency: 'USD',
    })).toMatchObject({ amount: 49.49, currency: 'USD', signedAmount: -49.49 });
  });
});

describe('getMemberGroupBalances', () => {
  // groupAmount uses user_a perspective: positive means user_b owes user_a.
  const total = (userA: string, userB: string, groupAmount: number, currency = 'USD'): GroupPairTotal => ({
    userA,
    userB,
    currency,
    groupAmount,
    directAmount: 0,
    fromUserId: groupAmount >= 0 ? userB : userA,
    toUserId: groupAmount >= 0 ? userA : userB,
    amount: Math.abs(groupAmount),
  });
  const members = ['alex', 'blair', 'casey'];

  it('sums each member pair group component into an overall group balance', () => {
    // Alex paid 90 for three: Blair and Casey each owe Alex 30.
    const balances = getMemberGroupBalances({
      pairTotals: [total('alex', 'blair', 30), total('alex', 'casey', 30), total('blair', 'casey', 0)],
      memberUserIds: members,
      preferredCurrency: 'USD',
    });

    expect(balances.get('alex')).toMatchObject({ amount: 60, currency: 'USD', settled: false });
    expect(balances.get('blair')).toMatchObject({ amount: -30, settled: false });
    expect(balances.get('casey')).toMatchObject({ amount: -30, settled: false });
  });

  it('ignores the direct-ledger component of a pair', () => {
    const mixed = { ...total('alex', 'blair', 10), directAmount: 50 };
    const balances = getMemberGroupBalances({ pairTotals: [mixed], memberUserIds: members, preferredCurrency: 'USD' });

    expect(balances.get('alex')?.amount).toBe(10);
  });

  it('settles members with no pair activity', () => {
    const balances = getMemberGroupBalances({ pairTotals: [], memberUserIds: members, preferredCurrency: 'USD' });

    expect(balances.get('casey')).toMatchObject({ amount: 0, currency: 'USD', settled: true, hasOpenPairs: false });
    expect(areMemberGroupBalancesSettled(balances)).toBe(true);
  });

  it('keeps currencies apart and stays unsettled while any currency is outstanding', () => {
    const balances = getMemberGroupBalances({
      pairTotals: [total('alex', 'blair', 0), total('alex', 'blair', 500, 'INR')],
      memberUserIds: members,
      preferredCurrency: 'USD',
    });

    expect(balances.get('alex')).toMatchObject({ amount: 500, currency: 'INR', settled: false });
    expect(balances.get('alex')?.byCurrency.has('USD')).toBe(false);
    expect(areMemberGroupBalancesSettled(balances)).toBe(false);
  });

  it('nets circular debts to zero without float drift but keeps the open pairs', () => {
    const balances = getMemberGroupBalances({
      pairTotals: [total('alex', 'blair', 0.1), total('blair', 'casey', 0.1), total('casey', 'alex', 0.1)],
      memberUserIds: members,
      preferredCurrency: 'USD',
    });

    expect(balances.get('alex')).toMatchObject({ amount: 0, settled: true, hasOpenPairs: true });
    // The server blocks group delete and member removal while any pair is open.
    expect(areMemberGroupBalancesSettled(balances)).toBe(false);
  });

  it('clears open pairs once every pair is settled', () => {
    const balances = getMemberGroupBalances({
      pairTotals: [total('alex', 'blair', 0), total('alex', 'casey', 0.004)],
      memberUserIds: members,
      preferredCurrency: 'USD',
    });

    expect(balances.get('alex')).toMatchObject({ settled: true, hasOpenPairs: false });
    expect(areMemberGroupBalancesSettled(balances)).toBe(true);
  });
});

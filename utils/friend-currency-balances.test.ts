import { describe, expect, it } from 'vitest';

import type { FriendRelationshipProjection } from '@/services/friend-detail-service';
import {
  chooseSettlementCurrency,
  friendHasOutstandingBalance,
  netTotalsByCurrency,
  outstandingCurrencyTotals,
  relationshipScopeForCurrency,
} from './friend-currency-balances';

function relationship(overrides: Partial<FriendRelationshipProjection> = {}): FriendRelationshipProjection {
  return {
    directBalance: 0,
    groupBalances: [],
    activity: [],
    totalsByCurrency: [],
    ...overrides,
  };
}

const multiCurrency = relationship({
  directBalance: 0,
  directBalances: [
    { currency: 'GBP', amount: -20 },
    { currency: 'USD', amount: -8 },
  ],
  groupBalances: [
    { groupId: 'g1', groupName: 'Trip', currency: 'GBP', amount: -5, direction: 'you_owe' },
    { groupId: 'g2', groupName: 'Flat', currency: 'INR', amount: 0, direction: 'settled' },
  ],
  totalsByCurrency: [
    { currency: 'GBP', amount: -25, direction: 'you_owe' },
    { currency: 'INR', amount: 0, direction: 'settled' },
    { currency: 'USD', amount: -8, direction: 'you_owe' },
  ],
  settleableTotal: { currency: 'GBP', amount: -25, direction: 'you_owe' },
});

describe('outstandingCurrencyTotals', () => {
  it('drops settled currencies', () => {
    expect(outstandingCurrencyTotals(multiCurrency).map(total => total.currency)).toEqual(['GBP', 'USD']);
  });
});

describe('relationshipScopeForCurrency', () => {
  it('keeps only that currency', () => {
    expect(relationshipScopeForCurrency(multiCurrency, 'GBP')).toEqual({
      currency: 'GBP',
      netAmount: -25,
      directBalance: -20,
      groupBalances: [multiCurrency.groupBalances[0]],
    });
    expect(relationshipScopeForCurrency(multiCurrency, 'USD')).toEqual({
      currency: 'USD',
      netAmount: -8,
      directBalance: -8,
      groupBalances: [],
    });
  });

  it('falls back to the single-currency direct fields from older servers', () => {
    const legacy = relationship({
      directBalance: 12,
      directCurrency: 'INR',
      totalsByCurrency: [{ currency: 'INR', amount: 12, direction: 'you_are_owed' }],
    });
    expect(relationshipScopeForCurrency(legacy, 'INR').directBalance).toBe(12);
    expect(relationshipScopeForCurrency(legacy, 'USD').directBalance).toBe(0);
  });
});

describe('chooseSettlementCurrency', () => {
  it('uses the requested currency when it is outstanding', () => {
    expect(chooseSettlementCurrency(multiCurrency, 'USD')).toBe('USD');
  });

  it('asks for a choice when several are outstanding and none was given', () => {
    expect(chooseSettlementCurrency(multiCurrency)).toBeUndefined();
    expect(chooseSettlementCurrency(multiCurrency, 'INR')).toBeUndefined();
  });

  it('uses the only outstanding currency', () => {
    const single = relationship({ totalsByCurrency: [{ currency: 'INR', amount: -3, direction: 'you_owe' }] });
    expect(chooseSettlementCurrency(single)).toBe('INR');
    expect(chooseSettlementCurrency(single, 'GBP')).toBe('INR');
  });
});

describe('friendHasOutstandingBalance', () => {
  it('counts a friend owed in two currencies even though the display balance is 0', () => {
    expect(friendHasOutstandingBalance({ balance: 0, relationship: multiCurrency })).toBe(true);
  });

  it('treats a friend with only settled currencies as settled', () => {
    const settled = relationship({ totalsByCurrency: [{ currency: 'USD', amount: 0, direction: 'settled' }] });
    expect(friendHasOutstandingBalance({ balance: 0, relationship: settled })).toBe(false);
  });

  it('falls back to the balance when there is no relationship', () => {
    expect(friendHasOutstandingBalance({ balance: 4 })).toBe(true);
    expect(friendHasOutstandingBalance({ balance: 0.004 })).toBe(false);
  });
});

describe('netTotalsByCurrency', () => {
  const owedUsd = relationship({ totalsByCurrency: [{ currency: 'USD', amount: 13, direction: 'you_are_owed' }] });
  const owedTwo = relationship({
    totalsByCurrency: [
      { currency: 'GBP', amount: 12, direction: 'you_are_owed' },
      { currency: 'USD', amount: 33, direction: 'you_are_owed' },
    ],
  });

  it('sums each currency on its own, preferred currency first', () => {
    expect(netTotalsByCurrency([
      { balance: 0, relationship: owedTwo },
      { balance: 13, relationship: owedUsd },
    ], 'USD')).toEqual([
      { currency: 'USD', amount: 46 },
      { currency: 'GBP', amount: 12 },
    ]);
  });

  it('never adds a GBP balance into the preferred currency', () => {
    const gbpOnly = relationship({ totalsByCurrency: [{ currency: 'GBP', amount: 12, direction: 'you_are_owed' }] });
    expect(netTotalsByCurrency([{ balance: 12, relationship: gbpOnly }], 'USD')).toEqual([
      { currency: 'GBP', amount: 12 },
    ]);
  });

  it('drops currencies that net to zero across friends', () => {
    const owes = relationship({ totalsByCurrency: [{ currency: 'USD', amount: -13, direction: 'you_owe' }] });
    expect(netTotalsByCurrency([
      { balance: 13, relationship: owedUsd },
      { balance: -13, relationship: owes },
    ], 'USD')).toEqual([]);
  });

  it('counts friends without a relationship in the preferred currency', () => {
    expect(netTotalsByCurrency([{ balance: -5 }], 'INR')).toEqual([{ currency: 'INR', amount: -5 }]);
  });
});

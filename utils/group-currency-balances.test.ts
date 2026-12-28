import { describe, expect, it } from 'vitest';

import { groupTotalsByCurrency } from './group-currency-balances';

describe('groupTotalsByCurrency', () => {
  it('keeps currencies apart and puts the preferred one first', () => {
    const groups = [
      { balances: [{ currency: 'GBP', amount: -10 }, { currency: 'USD', amount: 10 }] },
      { balances: [{ currency: 'USD', amount: -4 }] },
      { balances: [] },
    ];

    expect(groupTotalsByCurrency(groups, 'USD')).toEqual([
      { currency: 'USD', owed: 10, owe: 4 },
      { currency: 'GBP', owed: 0, owe: 10 },
    ]);
  });

  it('is empty when everything is settled', () => {
    expect(groupTotalsByCurrency([{ balances: [] }], 'USD')).toEqual([]);
  });
});

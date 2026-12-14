import { describe, expect, it } from 'vitest';

import { settlementReceiptStatus } from './settlement-receipt-status';

describe('settlementReceiptStatus', () => {
  it('says all square when nothing is left in any currency', () => {
    expect(settlementReceiptStatus({ currency: 'GBP', friendName: 'Sam', remainingAmount: 0 }))
      .toBe("You're all square with Sam.");
  });

  it('names what is still open in other currencies after settling one in full', () => {
    expect(settlementReceiptStatus({
      currency: 'GBP',
      friendName: 'Sam',
      remainingAmount: 0,
      otherOutstanding: [{ currency: 'USD', amount: 33 }, { currency: 'INR', amount: -500 }],
    })).toBe(`All square in GBP. $33.00 and ${'₹'}500.00 still open with Sam.`);
  });

  it('ignores the settled currency and zero balances in the other list', () => {
    expect(settlementReceiptStatus({
      currency: 'GBP',
      friendName: 'Sam',
      remainingAmount: 0,
      otherOutstanding: [{ currency: 'GBP', amount: 12 }, { currency: 'USD', amount: 0.001 }],
    })).toBe("You're all square with Sam.");
  });

  it('reports what remains after a partial payment', () => {
    expect(settlementReceiptStatus({ currency: 'GBP', friendName: 'Sam', remainingAmount: 4, scopeName: 'Trip' }))
      .toBe('£4.00 remaining with Sam in Trip.');
  });

  it('reports a reused settlement', () => {
    expect(settlementReceiptStatus({ currency: 'GBP', friendName: 'Sam', remainingAmount: 0, reused: true }))
      .toBe('This settlement was already recorded.');
  });
});

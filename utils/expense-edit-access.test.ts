import { describe, expect, it } from 'vitest';

import { canChangeExpenseSplit, canSaveExpenseEdit } from './expense-edit-access';

describe('canChangeExpenseSplit', () => {
  it('lets the payer and people in the split change it', () => {
    expect(canChangeExpenseSplit({ paidBy: 'me' }, [], 'me')).toBe(true);
    expect(canChangeExpenseSplit({ paidBy: 'maya' }, [{ userId: 'maya' }, { userId: 'me' }], 'me')).toBe(true);
  });

  it('locks it for someone who only added the expense', () => {
    // The split rows are hidden from them, so the list they load is empty.
    expect(canChangeExpenseSplit({ paidBy: 'maya' }, [], 'me')).toBe(false);
    expect(canChangeExpenseSplit({ paidBy: 'maya' }, [{ userId: 'maya' }, { userId: 'ben' }], 'me')).toBe(false);
  });
});

describe('canSaveExpenseEdit', () => {
  it('needs only a description when the split is locked', () => {
    expect(canSaveExpenseEdit({ splitLocked: true, issues: ['split-invalid'], splitCount: 0 })).toBe(true);
    expect(canSaveExpenseEdit({ splitLocked: true, issues: ['description-required'], splitCount: 0 })).toBe(false);
  });

  it('needs a valid split otherwise', () => {
    expect(canSaveExpenseEdit({ splitLocked: false, issues: [], splitCount: 2 })).toBe(true);
    expect(canSaveExpenseEdit({ splitLocked: false, issues: [], splitCount: 0 })).toBe(false);
    expect(canSaveExpenseEdit({ splitLocked: false, issues: ['amount-required'], splitCount: 2 })).toBe(false);
  });
});

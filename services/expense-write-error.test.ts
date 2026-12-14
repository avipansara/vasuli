import { describe, expect, it } from 'vitest';
import {
  EXPENSE_WRITE_ERROR_MESSAGES,
  ExpenseWriteError,
  getExpenseSaveErrorMessage,
  mapExpenseWriteError,
} from './expense-write-error';

describe('mapExpenseWriteError', () => {
  it('gives every server code a plain message', () => {
    for (const [code, message] of Object.entries(EXPENSE_WRITE_ERROR_MESSAGES)) {
      const mapped = mapExpenseWriteError({ message: code, code: 'P0001', details: null, hint: null });
      expect(mapped).toBeInstanceOf(ExpenseWriteError);
      expect(mapped).toMatchObject({ code, message });
      expect(message).not.toMatch(/EXPENSE_/);
    }
  });

  it('uses the agreed wording for a split that does not add up and a missing expense', () => {
    expect(mapExpenseWriteError({ message: 'EXPENSE_SPLIT_SUM_MISMATCH' }))
      .toHaveProperty('message', "The split doesn't add up to the total. Check the amounts and try again.");
    expect(mapExpenseWriteError({ message: 'EXPENSE_NOT_FOUND' }))
      .toHaveProperty('message', 'This expense was deleted or you no longer have access to it.');
  });

  it('passes unknown errors through unchanged', () => {
    const unknownCode = { message: 'EXPENSE_SOMETHING_NEW' };
    const rls = { message: 'new row violates row-level security policy', code: '42501' };
    const plain = new Error('offline');
    expect(mapExpenseWriteError(unknownCode)).toBe(unknownCode);
    expect(mapExpenseWriteError(rls)).toBe(rls);
    expect(mapExpenseWriteError(plain)).toBe(plain);
    expect(mapExpenseWriteError(null)).toBeNull();
    expect(mapExpenseWriteError('EXPENSE_NOT_FOUND')).toBe('EXPENSE_NOT_FOUND');
  });
});

describe('getExpenseSaveErrorMessage', () => {
  it('shows the server reason when known and the fallback otherwise', () => {
    expect(getExpenseSaveErrorMessage(new ExpenseWriteError('EXPENSE_CURRENCY_UNSUPPORTED'), 'Failed'))
      .toBe('This currency is not supported.');
    expect(getExpenseSaveErrorMessage(new Error('offline'), 'Failed to update expense')).toBe('Failed to update expense');
  });
});

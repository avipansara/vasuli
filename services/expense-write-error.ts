/**
 * Errors raised by the `create_expense` and `update_expense` RPCs. The server
 * puts one of these codes in the PostgrestError message; the app shows the
 * plain sentence instead.
 */
export const EXPENSE_WRITE_ERROR_MESSAGES = {
  EXPENSE_UNAUTHENTICATED: 'Your session has expired. Sign in again and try once more.',
  EXPENSE_DESCRIPTION_REQUIRED: 'Add a description for this expense.',
  EXPENSE_AMOUNT_INVALID: 'Enter an amount greater than zero with at most two decimal places.',
  EXPENSE_CURRENCY_UNSUPPORTED: 'This currency is not supported.',
  EXPENSE_SPLITS_REQUIRED: 'Choose at least one person to split this expense with.',
  EXPENSE_SPLIT_INVALID: 'One of the split amounts is not valid. Check the amounts and try again.',
  EXPENSE_SPLIT_DUPLICATE_USER: 'Someone appears twice in this split. Check the people and try again.',
  EXPENSE_SPLIT_SUM_MISMATCH: "The split doesn't add up to the total. Check the amounts and try again.",
  EXPENSE_NOT_FOUND: 'This expense was deleted or you no longer have access to it.',
} as const;

export type ExpenseWriteErrorCode = keyof typeof EXPENSE_WRITE_ERROR_MESSAGES;

export class ExpenseWriteError extends Error {
  constructor(public readonly code: ExpenseWriteErrorCode) {
    super(EXPENSE_WRITE_ERROR_MESSAGES[code]);
    this.name = 'ExpenseWriteError';
  }
}

function isExpenseWriteErrorCode(value: string): value is ExpenseWriteErrorCode {
  return Object.prototype.hasOwnProperty.call(EXPENSE_WRITE_ERROR_MESSAGES, value);
}

/** Turns a known server code into an `ExpenseWriteError`; anything else passes through unchanged. */
export function mapExpenseWriteError(error: unknown): unknown {
  if (!error || typeof error !== 'object' || !('message' in error) || typeof error.message !== 'string') {
    return error;
  }
  const code = error.message.match(/EXPENSE_[A-Z_]+/)?.[0];
  return code && isExpenseWriteErrorCode(code) ? new ExpenseWriteError(code) : error;
}

/** The message a save alert shows: the server's reason when known, otherwise `fallback`. */
export function getExpenseSaveErrorMessage(error: unknown, fallback: string): string {
  return error instanceof ExpenseWriteError ? error.message : fallback;
}

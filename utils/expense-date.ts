import type { Expense } from '@/types/database';
import { formatDate, toLocalDateString } from './date';

/** Formats a recurring occurrence by its date-only value, independent of viewer timezone. */
export function formatExpenseDate(expense: Pick<Expense, 'date' | 'effectiveDate'>): string {
  return expense.effectiveDate
    ? formatCalendarDateString(expense.effectiveDate)
    : formatDate(expense.date);
}

/** "Dec 8": for lists that already show the month and year in a heading. */
export function formatExpenseShortDate(expense: Pick<Expense, 'date' | 'effectiveDate'>): string {
  const options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric' };
  return expense.effectiveDate
    ? formatCalendarDateString(expense.effectiveDate, options)
    : formatDate(expense.date, options);
}

export function formatCalendarDateString(value: string, options: Intl.DateTimeFormatOptions = { month: 'short', day: 'numeric', year: 'numeric' }): string {
  const [year, month, day] = value.split('-').map(Number);
  return new Intl.DateTimeFormat('en-US', { ...options, timeZone: 'UTC' }).format(new Date(Date.UTC(year, month - 1, day, 12)));
}

export function dateOnlyToLocalDate(value: string): Date {
  const [year, month, day] = value.split('-').map(Number);
  return new Date(year, month - 1, day, 12);
}


export function getExpenseDateUpdate(
  original: Pick<Expense, 'recurringRuleId' | 'effectiveDate'>,
  selectedLocalDate: Date,
): Partial<Pick<Expense, 'date' | 'effectiveDate'>> {
  if (!original.recurringRuleId) return { date: selectedLocalDate.getTime() };
  const selectedDate = toLocalDateString(selectedLocalDate);
  return selectedDate === original.effectiveDate
    ? {}
    : { date: selectedLocalDate.getTime(), effectiveDate: selectedDate };
}

import type { RecurringExpenseCadence } from '@/types/database';

export type LocalDate = string;
export type InitialPostingState = 'future' | 'waiting' | 'due';

const LOCAL_DATE_PATTERN = /^\d{4}-\d{2}-\d{2}$/;
const MILLIS_PER_DAY = 24 * 60 * 60 * 1000;

function parseLocalDate(value: LocalDate): Date {
  if (!LOCAL_DATE_PATTERN.test(value)) {
    throw new Error(`Invalid local date: ${value}`);
  }

  const [year, month, day] = value.split('-').map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  if (
    date.getUTCFullYear() !== year ||
    date.getUTCMonth() !== month - 1 ||
    date.getUTCDate() !== day
  ) {
    throw new Error(`Invalid local date: ${value}`);
  }
  return date;
}

function formatLocalDate(date: Date): LocalDate {
  return `${date.getUTCFullYear().toString().padStart(4, '0')}-${(date.getUTCMonth() + 1)
    .toString()
    .padStart(2, '0')}-${date.getUTCDate().toString().padStart(2, '0')}`;
}

function daysInMonth(year: number, monthIndex: number): number {
  return new Date(Date.UTC(year, monthIndex + 1, 0)).getUTCDate();
}

function addDays(date: Date, days: number): Date {
  return new Date(date.getTime() + days * MILLIS_PER_DAY);
}

/** Returns the next scheduled local calendar date without converting it to an instant. */
function getNextRecurringDate(
  currentDueDate: LocalDate,
  cadence: RecurringExpenseCadence,
  anchorDay: number,
): LocalDate {
  const current = parseLocalDate(currentDueDate);
  if (cadence === 'weekly') {
    return formatLocalDate(addDays(current, 7));
  }

  if (!Number.isInteger(anchorDay) || anchorDay < 1 || anchorDay > 31) {
    throw new Error(`Invalid monthly anchor day: ${anchorDay}`);
  }
  const year = current.getUTCFullYear();
  const month = current.getUTCMonth() + 1;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextYear = month === 12 ? year + 1 : year;
  const day = Math.min(anchorDay, daysInMonth(nextYear, nextMonth - 1));
  return formatLocalDate(new Date(Date.UTC(nextYear, nextMonth - 1, day)));
}

export interface RecurringDueDatesInput {
  firstDueDate: LocalDate;
  throughDate: LocalDate;
  cadence: RecurringExpenseCadence;
  anchorDay: number;
  lastDueDate?: LocalDate;
}

/** Lists scheduled local dates in order, including an inclusive last due date. */
export function getRecurringDueDates({
  firstDueDate,
  throughDate,
  cadence,
  anchorDay,
  lastDueDate,
}: RecurringDueDatesInput): LocalDate[] {
  parseLocalDate(firstDueDate);
  parseLocalDate(throughDate);
  if (lastDueDate) parseLocalDate(lastDueDate);
  const effectiveEnd = lastDueDate && lastDueDate < throughDate ? lastDueDate : throughDate;
  const dates: LocalDate[] = [];
  let current = firstDueDate;
  while (current <= effectiveEnd) {
    dates.push(current);
    current = getNextRecurringDate(current, cadence, anchorDay);
  }
  return dates;
}

export interface InitialPostingStateInput {
  dueDate: LocalDate;
  timeZone: string;
  createdAt: Date;
}

interface LocalDateTimeParts {
  date: LocalDate;
  hour: number;
}

export function getLocalDateTimeParts(value: Date, timeZone: string): LocalDateTimeParts {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(value);
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]));
  return { date: `${values.year}-${values.month}-${values.day}`, hour: Number(values.hour) };
}

/** Applies the approximate 9 a.m. threshold in the rule's saved IANA time zone. */
export function getInitialPostingState({
  dueDate,
  timeZone,
  createdAt,
}: InitialPostingStateInput): InitialPostingState {
  parseLocalDate(dueDate);
  const local = getLocalDateTimeParts(createdAt, timeZone);
  if (local.date > dueDate) return 'due';
  if (local.date < dueDate) return 'future';
  return local.hour >= 9 ? 'due' : 'waiting';
}

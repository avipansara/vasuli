export type DateInput = Date | number | string;

export type DateFormatPreset =
  | 'short'
  | 'monthDay'
  | 'monthYear'
  | 'isoUtc';

const PRESET_OPTIONS: Record<Exclude<DateFormatPreset, 'isoUtc'>, Intl.DateTimeFormatOptions> = {
  short: { month: 'short', day: 'numeric', year: 'numeric' },
  monthDay: { month: 'short', day: 'numeric' },
  monthYear: { month: 'long', year: 'numeric' },
};

/** Formats a date as YYYY-MM-DD in the device's time zone. */
export function toLocalDateString(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/**
 * Formats a Date, timestamp, or date string into a localized display string.
 * Defaults to 'short' preset: e.g. "Aug 20, 2026".
 */
export function formatDate(
  value: DateInput,
  optionsOrPreset: DateFormatPreset | Intl.DateTimeFormatOptions = 'short'
): string {
  const date = new Date(value);
  if (isNaN(date.getTime())) {
    return '';
  }

  if (typeof optionsOrPreset === 'string') {
    if (optionsOrPreset === 'isoUtc') {
      const month = String(date.getUTCMonth() + 1).padStart(2, '0');
      const day = String(date.getUTCDate()).padStart(2, '0');
      return `${date.getUTCFullYear()}-${month}-${day}`;
    }

    return date.toLocaleDateString('en-US', PRESET_OPTIONS[optionsOrPreset]);
  }

  return date.toLocaleDateString('en-US', optionsOrPreset);
}

/**
 * Formats a date range from an array of expenses.
 * Returns e.g. "Aug 20 – Sep 5", or "Aug 20" for single-day range, or "No expenses yet".
 */
export function formatDateRange(items: { date: DateInput; effectiveDate?: string }[]): string {
  if (items.length === 0) return 'No expenses yet';

  const values = items.map(item => {
    if (item.effectiveDate) return { key: item.effectiveDate, dateOnly: true };
    const date = new Date(item.date);
    return isNaN(date.getTime()) ? null : { key: toLocalDateString(date), dateOnly: false };
  }).filter((value): value is { key: string; dateOnly: boolean } => value !== null).sort((a, b) => a.key.localeCompare(b.key));

  if (values.length === 0) return 'No expenses yet';
  const format = (value: typeof values[number]) => {
    const [year, month, day] = value.key.split('-').map(Number);
    const date = new Date(Date.UTC(year, month - 1, day, 12));
    return value.dateOnly
      ? date.toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })
      : new Date(year, month - 1, day, 12).toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
  };
  return values[0].key === values[values.length - 1].key
    ? format(values[0])
    : `${format(values[0])} – ${format(values[values.length - 1])}`;
}

/**
 * Categorizes a timestamp into a relative activity period:
 * "Today", "Yesterday", "This Week", "This Month", or "Earlier".
 */
export function getTimePeriod(timestamp: number, relativeTo: Date = new Date()): string {
  const date = new Date(timestamp);
  if (isNaN(date.getTime())) return 'Earlier';

  // Strip time parts to compare calendar dates
  const todayDate = new Date(relativeTo.getFullYear(), relativeTo.getMonth(), relativeTo.getDate());
  const targetDate = new Date(date.getFullYear(), date.getMonth(), date.getDate());

  const diffTime = todayDate.getTime() - targetDate.getTime();
  const diffDays = Math.round(diffTime / (1000 * 60 * 60 * 24));

  if (diffDays === 0) return 'Today';
  if (diffDays === 1) return 'Yesterday';

  // Start of this week (Monday)
  const currentDayOfWeek = relativeTo.getDay(); // 0 (Sunday) to 6 (Saturday)
  const daysSinceMonday = currentDayOfWeek === 0 ? 6 : currentDayOfWeek - 1;
  const mondayOfThisWeek = new Date(todayDate.getTime() - daysSinceMonday * 24 * 60 * 60 * 1000);

  if (targetDate.getTime() >= mondayOfThisWeek.getTime()) {
    return 'This Week';
  }

  // Start of this month
  const firstOfThisMonth = new Date(relativeTo.getFullYear(), relativeTo.getMonth(), 1);
  if (targetDate.getTime() >= firstOfThisMonth.getTime()) {
    return 'This Month';
  }

  return 'Earlier';
}

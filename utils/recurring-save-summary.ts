import type { RecurringExpenseCadence } from '@/types/database';
import { formatCalendarDateString } from '@/utils/expense-date';

export type RecurringSaveState = 'Scheduled' | 'Waiting to post' | 'Posted automatically';

export type RecurringSaveResult = {
  ruleId: string;
  state: RecurringSaveState;
  cadence: RecurringExpenseCadence;
  nextDueOn?: string;
  scheduledFor: string;
};

/** Sentence shown after a recurring expense is saved, by how far its first posting has got. */
export function describeSavedSchedule({ state, scheduledFor, nextDueOn, cadence }: RecurringSaveResult): string {
  const nextDue = nextDueOn ? `Next expense due ${formatCalendarDateString(nextDueOn)}. ` : '';
  switch (state) {
    case 'Posted automatically':
      return `First expense posted for ${formatCalendarDateString(scheduledFor)}. ${nextDue}Your ${cadence} expense is saved.`;
    case 'Waiting to post':
      return `First expense is due ${formatCalendarDateString(scheduledFor)}. Waiting for the server to post it. Your ${cadence} expense is saved.`;
    case 'Scheduled':
      return `${nextDue}Your ${cadence} expense is saved.`;
  }
}

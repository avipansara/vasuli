import { describe, expect, it } from 'vitest';
import {
  getInitialPostingState,
  getRecurringDueDates,
} from './recurring-schedule';

describe('recurring schedule calendar policy', () => {
  describe('getRecurringDueDates', () => {
    it('includes the first and last due dates and excludes later dates', () => {
      expect(
        getRecurringDueDates({
          firstDueDate: '2026-01-31',
          throughDate: '2026-05-01',
          cadence: 'monthly',
          anchorDay: 31,
          lastDueDate: '2026-03-31',
        }),
      ).toEqual(['2026-01-31', '2026-02-28', '2026-03-31']);
    });
  });

  describe('posting threshold', () => {
    it('waits before 9 a.m. and becomes due after 9 a.m. in the saved time zone', () => {
      expect(
        getInitialPostingState({
          dueDate: '2026-07-04',
          timeZone: 'America/Los_Angeles',
          createdAt: new Date('2026-07-04T15:59:00Z'),
        }),
      ).toBe('waiting');
      expect(
        getInitialPostingState({
          dueDate: '2026-07-04',
          timeZone: 'America/Los_Angeles',
          createdAt: new Date('2026-07-04T16:01:00Z'),
        }),
      ).toBe('due');
    });

    it('recognizes a future local date even when the UTC day differs', () => {
      expect(
        getInitialPostingState({
          dueDate: '2026-07-06',
          timeZone: 'Pacific/Kiritimati',
          createdAt: new Date('2026-07-04T23:30:00Z'),
        }),
      ).toBe('future');
    });
  });
});

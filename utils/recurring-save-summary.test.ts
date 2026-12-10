import { describe, expect, it } from 'vitest';
import { describeSavedSchedule, type RecurringSaveResult } from './recurring-save-summary';

const base: RecurringSaveResult = { ruleId: 'rule-1', state: 'Scheduled', cadence: 'monthly', scheduledFor: '2026-12-20' };

describe('describeSavedSchedule', () => {
  it('names the next due date for a future schedule', () => {
    expect(describeSavedSchedule({ ...base, nextDueOn: '2026-12-20' }))
      .toBe('Next expense due Dec 20, 2026. Your monthly expense is saved.');
  });

  it('only confirms the save when the next due date is unknown', () => {
    expect(describeSavedSchedule(base)).toBe('Your monthly expense is saved.');
  });

  it('says a first expense due today is waiting for the server', () => {
    expect(describeSavedSchedule({ ...base, state: 'Waiting to post', cadence: 'weekly', scheduledFor: '2026-12-09', nextDueOn: '2026-12-16' }))
      .toBe('First expense is due Dec 9, 2026. Waiting for the server to post it. Your weekly expense is saved.');
  });

  it('reports the posted expense and the following due date', () => {
    expect(describeSavedSchedule({ ...base, state: 'Posted automatically', cadence: 'weekly', scheduledFor: '2026-12-09', nextDueOn: '2026-12-16' }))
      .toBe('First expense posted for Dec 9, 2026. Next expense due Dec 16, 2026. Your weekly expense is saved.');
  });
});

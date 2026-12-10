import { describe, expect, it } from 'vitest';

import { SplitMethod } from '@/components/expenses/expense-split-types';
import {
  createExpenseDetails,
  deriveExpenseDetails,
  expenseDetailsReducer,
  getRecurringScheduleIssueMessage,
  ruleToExpenseDetails,
  toLocalDateString,
  toRecurringParticipants,
  validateRecurringSchedule,
} from './expense-form';

const me = 'me';
const context = { currentUserId: me, peopleIds: [me, 'a', 'b'], defaultParticipantIds: [me, 'a', 'b'] };

describe('expense details reducer', () => {
  it('normalizes typed amounts', () => {
    const state = expenseDetailsReducer(createExpenseDetails(me), { type: 'setAmount', amount: '1a2.3.4' });
    expect(state.amount).toBe('12.34');
  });

  it('follows default participants until someone picks people, and again after a reset', () => {
    let state = createExpenseDetails(me);
    expect(deriveExpenseDetails(state, context).split.participantIds).toEqual([me, 'a', 'b']);

    state = expenseDetailsReducer(state, {
      type: 'applySplit',
      split: { payerId: me, participantIds: [me, 'a'], method: SplitMethod.EQUAL, values: {} },
    });
    expect(deriveExpenseDetails(state, context).split.participantIds).toEqual([me, 'a']);

    state = expenseDetailsReducer(state, { type: 'resetParticipants' });
    expect(deriveExpenseDetails(state, { ...context, defaultParticipantIds: [me, 'c'] }).split.participantIds).toEqual([me, 'c']);
  });

  it('falls back to you when the chosen payer is no longer one of the people', () => {
    const state = createExpenseDetails(me, { split: { payerId: 'gone' } });
    expect(deriveExpenseDetails(state, context).split.payerId).toBe(me);
  });
});

describe('deriveExpenseDetails', () => {
  it('reports missing description, amount, and an unbalanced split', () => {
    const state = createExpenseDetails(me, {
      description: '  ',
      split: { method: SplitMethod.UNEQUAL, values: { me: '5' }, participantIds: [me, 'a'] },
    });
    expect(deriveExpenseDetails(state, context).issues).toEqual(['description-required', 'amount-required', 'split-invalid']);
  });

  it('resolves a complete expense', () => {
    const state = createExpenseDetails(me, { description: 'Dinner', amount: '30' });
    const derived = deriveExpenseDetails(state, context);
    expect(derived.issues).toEqual([]);
    expect(derived.total).toBe(30);
    expect(derived.resolvedSplits?.map(split => split.amount)).toEqual([10, 10, 10]);
  });
});

describe('validateRecurringSchedule', () => {
  const base = {
    currentUserId: me,
    scopeType: 'friends' as const,
    payerId: me,
    participantIds: [me, 'a'],
    eligibleIds: ['a'],
    firstDueOn: '2026-12-10',
  };

  it('accepts a valid schedule', () => {
    expect(validateRecurringSchedule({ ...base, earliestFirstDueOn: '2026-12-10', lastDueOn: '2026-12-10', earliestLastDueOn: '2026-12-10' })).toEqual([]);
  });

  it('requires you and someone else', () => {
    expect(validateRecurringSchedule({ ...base, participantIds: [me] })).toEqual(['recurring-needs-others']);
    expect(validateRecurringSchedule({ ...base, participantIds: ['a', 'b'], eligibleIds: ['a', 'b'] })).toEqual(['recurring-needs-others']);
  });

  it('separates an ineligible owner from an ineligible participant', () => {
    expect(validateRecurringSchedule({ ...base, scopeType: 'group', eligibleIds: ['a'] })).toEqual(['recurring-owner-ineligible']);
    expect(validateRecurringSchedule({ ...base, participantIds: [me, 'a', 'gone'] })).toEqual(['recurring-participant-ineligible']);
  });

  it('requires you as payer and checks the date bounds', () => {
    expect(validateRecurringSchedule({
      ...base,
      payerId: 'a',
      earliestFirstDueOn: '2026-12-11',
      lastDueOn: '2026-12-09',
      earliestLastDueOn: '2026-12-10',
    })).toEqual(['payer-must-be-you', 'start-in-past', 'end-too-early']);
  });

  it('words the end date limit with the date when one is given', () => {
    expect(getRecurringScheduleIssueMessage('end-too-early', { earliestLastDueLabel: 'Dec 10, 2026' }))
      .toBe('The end date must be on or after Dec 10, 2026.');
  });
});

describe('toRecurringParticipants', () => {
  it('keeps zero-share participants, including the owner', () => {
    const split = { participantIds: [me, 'a', 'b'], method: SplitMethod.SHARES, values: { me: '0', a: '1', b: '1' } };
    const derived = deriveExpenseDetails(createExpenseDetails(me, { description: 'Rent', amount: '20', split }), context);
    expect(toRecurringParticipants(derived.split.participantIds, derived.resolvedSplits ?? [], SplitMethod.SHARES)).toEqual([
      { userId: me, shareAmount: 0 },
      { userId: 'a', shareAmount: 10 },
      { userId: 'b', shareAmount: 10 },
    ]);
  });

  it('adds percentages only for percentage splits', () => {
    expect(toRecurringParticipants(['a'], [{ userId: 'a', amount: 5, splitType: 'percentage', percentage: 100 }], SplitMethod.PERCENTAGE))
      .toEqual([{ userId: 'a', shareAmount: 5, percentage: 100 }]);
  });
});

describe('ruleToExpenseDetails', () => {
  const rule = {
    description: 'WiFi',
    amount: 30,
    splitMethod: 'shares' as const,
    participants: [{ userId: 'a', shareAmount: 20 }, { userId: 'b', shareAmount: 10 }],
  };

  it('keeps the rule split ratio and makes you the payer', () => {
    const state = ruleToExpenseDetails(rule, me);
    expect(state.split).toEqual({ payerId: me, method: SplitMethod.SHARES, participantIds: ['a', 'b'], values: { a: '2', b: '1' } });
    expect(state.amount).toBe('30.00');
  });

  it('adds a missing owner with a neutral value', () => {
    const state = ruleToExpenseDetails(rule, me, { ensureParticipantId: me });
    expect(state.split.participantIds).toEqual(['a', 'b', me]);
    expect(state.split.values[me]).toBe('1');
  });
});

it('formats local calendar dates', () => {
  expect(toLocalDateString(new Date(2026, 0, 5, 23, 30))).toBe('2026-01-05');
});

import { SplitMethod, type ExpenseSplitDraft } from '@/components/expenses/expense-split-types';
import type { RecurringExpenseParticipant, RecurringExpenseRule, RecurringExpenseScope } from '@/types/database';
import { getRecurringSplitFormValues, isRecurringParticipantSetValid } from '@/utils/recurring-edit-form';
import { resolveExpenseSplits, type CalculatedSplit } from '@/utils/split-validation';
import { normalizeCurrencyInput } from '@/utils/validation';

/**
 * The editable details every expense form shares: add, edit, and the
 * recurring rule editor. Screens own loading, eligibility, and saving; this
 * module owns the state transitions and the rules that decide whether the
 * details are complete.
 */
export interface ExpenseDetailsState {
  description: string;
  /** Normalized amount input, kept as typed so partial values such as "12." survive. */
  amount: string;
  date: Date;
  split: ExpenseSplitState;
}

/**
 * `participantIds: null` follows the screen's default participants (every
 * group member, or you plus the chosen friends) until someone picks people.
 */
export interface ExpenseSplitState extends Omit<ExpenseSplitDraft, 'participantIds'> {
  participantIds: string[] | null;
}

export type ExpenseDetailsAction =
  | { type: 'setDescription'; description: string }
  | { type: 'setAmount'; amount: string }
  | { type: 'setDate'; date: Date }
  | { type: 'applySplit'; split: ExpenseSplitDraft }
  /** The people to choose from changed (another group or other friends): follow the defaults again. */
  | { type: 'resetParticipants' }
  | { type: 'hydrate'; state: ExpenseDetailsState };

export function createExpenseDetails(
  currentUserId: string,
  initial: Partial<Omit<ExpenseDetailsState, 'split'>> & { split?: Partial<ExpenseSplitState> } = {},
): ExpenseDetailsState {
  return {
    description: initial.description ?? '',
    amount: initial.amount ?? '',
    date: initial.date ?? new Date(),
    split: {
      payerId: currentUserId,
      method: SplitMethod.EQUAL,
      values: {},
      participantIds: null,
      ...initial.split,
    },
  };
}

export function expenseDetailsReducer(state: ExpenseDetailsState, action: ExpenseDetailsAction): ExpenseDetailsState {
  switch (action.type) {
    case 'setDescription':
      return { ...state, description: action.description };
    case 'setAmount':
      return { ...state, amount: normalizeCurrencyInput(action.amount) };
    case 'setDate':
      return { ...state, date: action.date };
    case 'applySplit':
      return { ...state, split: { ...action.split } };
    case 'resetParticipants':
      return state.split.participantIds === null ? state : { ...state, split: { ...state.split, participantIds: null } };
    case 'hydrate':
      return action.state;
  }
}

export interface ExpenseDetailsContext {
  currentUserId: string;
  /** Everyone who can pay or share this expense. */
  peopleIds: readonly string[];
  /** Who shares the expense until someone picks people. */
  defaultParticipantIds: readonly string[];
}

export type ExpenseDetailsIssue = 'description-required' | 'amount-required' | 'split-invalid';

export interface DerivedExpenseDetails {
  total: number;
  /** The split the form will save, with defaults and payer fallback applied. */
  split: ExpenseSplitDraft;
  /** Null while the split does not add up. */
  resolvedSplits: CalculatedSplit[] | null;
  issues: ExpenseDetailsIssue[];
}

export function deriveExpenseDetails(state: ExpenseDetailsState, context: ExpenseDetailsContext): DerivedExpenseDetails {
  const total = parseFloat(state.amount) || 0;
  const split: ExpenseSplitDraft = {
    // A payer who is no longer one of the people (another group was chosen) falls back to you.
    payerId: context.peopleIds.includes(state.split.payerId) ? state.split.payerId : context.currentUserId,
    participantIds: state.split.participantIds ?? [...context.defaultParticipantIds],
    method: state.split.method,
    values: state.split.values,
  };
  const resolvedSplits = resolveSplitDraft(split, total);
  const issues: ExpenseDetailsIssue[] = [];
  if (!state.description.trim()) issues.push('description-required');
  if (!(total > 0)) issues.push('amount-required');
  if (!resolvedSplits?.length) issues.push('split-invalid');
  return { total, split, resolvedSplits, issues };
}

export function resolveSplitDraft(split: Pick<ExpenseSplitDraft, 'participantIds' | 'method' | 'values'>, total: number) {
  return resolveExpenseSplits(split.participantIds, total, split.method, {
    amounts: split.values,
    percentages: split.values,
    shares: split.values,
  }).splits;
}

/** A saved amount as the form shows it: two decimals, like a typed amount. */
export function formatAmountInput(amount: number): string {
  return amount.toFixed(2);
}

export function toLocalDateString(date: Date): string {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

export type RecurringScheduleIssue =
  | 'recurring-needs-others'
  | 'recurring-owner-ineligible'
  | 'recurring-participant-ineligible'
  | 'payer-must-be-you'
  | 'start-in-past'
  | 'end-too-early';

export interface RecurringScheduleCheck {
  currentUserId: string;
  scopeType: RecurringExpenseScope;
  payerId: string;
  participantIds: readonly string[];
  eligibleIds: readonly string[];
  /** Local YYYY-MM-DD of the first expense. */
  firstDueOn: string;
  /** Earliest allowed first date; omitted when the first date is fixed. */
  earliestFirstDueOn?: string;
  lastDueOn?: string;
  /** Earliest allowed end date: the first expense for a new rule, the next due date for an edit. */
  earliestLastDueOn?: string;
}

export function validateRecurringSchedule(check: RecurringScheduleCheck): RecurringScheduleIssue[] {
  const issues: RecurringScheduleIssue[] = [];
  if (!isRecurringParticipantSetValid(check.participantIds, check.eligibleIds, check.currentUserId, check.scopeType)) {
    if (check.participantIds.length < 2 || !check.participantIds.includes(check.currentUserId)) {
      issues.push('recurring-needs-others');
    } else if (check.scopeType === 'group' && !check.eligibleIds.includes(check.currentUserId)) {
      issues.push('recurring-owner-ineligible');
    } else {
      issues.push('recurring-participant-ineligible');
    }
  }
  if (check.payerId !== check.currentUserId) issues.push('payer-must-be-you');
  if (check.earliestFirstDueOn && check.firstDueOn < check.earliestFirstDueOn) issues.push('start-in-past');
  if (check.lastDueOn && check.earliestLastDueOn && check.lastDueOn < check.earliestLastDueOn) issues.push('end-too-early');
  return issues;
}

/** One wording per rule, so the add and edit screens cannot drift apart. */
export function getRecurringScheduleIssueMessage(
  issue: RecurringScheduleIssue,
  { earliestLastDueLabel }: { earliestLastDueLabel?: string } = {},
): string {
  switch (issue) {
    case 'recurring-needs-others':
      return 'Include yourself and at least one other person in the recurring split.';
    case 'recurring-owner-ineligible':
      return 'You must be an eligible group member to keep this rule active.';
    case 'recurring-participant-ineligible':
      return 'Remove people who are no longer eligible before saving.';
    case 'payer-must-be-you':
      return 'Choose You as the payer before saving a recurring expense.';
    case 'start-in-past':
      return 'A recurring expense must start today or later.';
    case 'end-too-early':
      return earliestLastDueLabel
        ? `The end date must be on or after ${earliestLastDueLabel}.`
        : 'The end date must be on or after the first expense.';
  }
}

/**
 * Saved shares for a rule. Every participant is kept, including anyone with
 * zero shares: dropping them would remove people (even the owner) from the
 * rule while the participant check still saw them.
 */
export function toRecurringParticipants(
  participantIds: readonly string[],
  resolvedSplits: readonly CalculatedSplit[],
  method: SplitMethod,
): RecurringExpenseParticipant[] {
  return participantIds.map(userId => {
    const split = resolvedSplits.find(item => item.userId === userId);
    return {
      userId,
      shareAmount: split?.amount ?? 0,
      ...(method === SplitMethod.PERCENTAGE ? { percentage: split?.percentage ?? 0 } : {}),
    };
  });
}

/** Neutral values for someone added to a custom split: they owe nothing until edited. */
const NEUTRAL_SPLIT_VALUE: Record<SplitMethod, string> = {
  [SplitMethod.EQUAL]: '0',
  [SplitMethod.UNEQUAL]: '0',
  [SplitMethod.PERCENTAGE]: '0',
  [SplitMethod.SHARES]: '1',
};

/**
 * Turns a saved rule into form values. `ensureParticipantId` adds that person
 * (the owner repairing a rule) when the rule no longer lists them.
 */
export function ruleToExpenseDetails(
  rule: Pick<RecurringExpenseRule, 'description' | 'amount' | 'splitMethod' | 'participants'>,
  currentUserId: string,
  { ensureParticipantId, date }: { ensureParticipantId?: string; date?: Date } = {},
): ExpenseDetailsState {
  const method = rule.splitMethod as SplitMethod;
  const formValues = getRecurringSplitFormValues(rule.participants);
  const values = { ...(method === SplitMethod.PERCENTAGE ? formValues.percentages
    : method === SplitMethod.SHARES ? formValues.shares : formValues.amounts) };
  const participantIds = rule.participants.map(participant => participant.userId);
  if (ensureParticipantId && !participantIds.includes(ensureParticipantId)) {
    participantIds.push(ensureParticipantId);
    values[ensureParticipantId] = NEUTRAL_SPLIT_VALUE[method];
  }
  return createExpenseDetails(currentUserId, {
    description: rule.description,
    amount: formatAmountInput(rule.amount),
    date,
    split: { payerId: currentUserId, method, values, participantIds },
  });
}

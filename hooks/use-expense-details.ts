import type { ExpenseSplitDraft } from '@/components/expenses/expense-split-types';
import {
  createExpenseDetails,
  deriveExpenseDetails,
  expenseDetailsReducer,
  type ExpenseDetailsContext,
  type ExpenseDetailsState,
} from '@/utils/expense-form';
import { useMemo, useReducer } from 'react';

/**
 * Shared form state for an expense's details (description, amount, date,
 * payer, and split). `initial` is read once; data that loads later goes
 * through `hydrate`.
 */
export function useExpenseDetails(
  context: ExpenseDetailsContext,
  initial?: () => ExpenseDetailsState,
) {
  const [state, dispatch] = useReducer(
    expenseDetailsReducer,
    context.currentUserId,
    currentUserId => initial?.() ?? createExpenseDetails(currentUserId),
  );
  const { currentUserId, peopleIds, defaultParticipantIds } = context;
  const derived = useMemo(
    () => deriveExpenseDetails(state, { currentUserId, peopleIds, defaultParticipantIds }),
    [currentUserId, defaultParticipantIds, peopleIds, state],
  );
  const actions = useMemo(() => ({
    setDescription: (description: string) => dispatch({ type: 'setDescription', description }),
    setAmount: (amount: string) => dispatch({ type: 'setAmount', amount }),
    setDate: (date: Date) => dispatch({ type: 'setDate', date }),
    applySplit: (split: ExpenseSplitDraft) => dispatch({ type: 'applySplit', split }),
    resetParticipants: () => dispatch({ type: 'resetParticipants' }),
    hydrate: (next: ExpenseDetailsState) => dispatch({ type: 'hydrate', state: next }),
  }), []);

  return { state, ...derived, ...actions };
}

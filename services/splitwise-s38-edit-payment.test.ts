import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  expenses: [] as Record<string, unknown>[],
  splits: [] as Record<string, unknown>[],
}));

function matches(row: Record<string, unknown>, filters: Array<[string, string, unknown]>): boolean {
  return filters.every(([operator, column, value]) => {
    if (operator === 'eq') return row[column] === value;
    if (operator === 'in') return (value as string[]).includes(row[column] as string);
    if (operator === 'is') return row[column] === value;
    return false;
  });
}

function readQuery(table: 'expenses' | 'expense_splits', filters: Array<[string, string, unknown]>) {
  const rows = () => (table === 'expenses' ? state.expenses : state.splits)
    .filter(row => matches(row, filters));
  const query = {
    eq(column: string, value: unknown) {
      filters.push(['eq', column, value]);
      return query;
    },
    in(column: string, value: string[]) {
      filters.push(['in', column, value]);
      return query;
    },
    is(column: string, value: unknown) {
      filters.push(['is', column, value]);
      return query;
    },
    order() {
      return query;
    },
    then(resolve: (value: { data: Record<string, unknown>[]; error: null }) => unknown) {
      return Promise.resolve(resolve({ data: rows(), error: null }));
    },
  };
  return query;
}

const supabase = vi.hoisted(() => ({
  auth: { getSession: vi.fn() },
  from: vi.fn(),
  rpc: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({ supabase }));
vi.mock('@/services/auth-profile-service', () => ({
  linkAuthUserToProfile: vi.fn().mockResolvedValue({ user: { id: 'alice' }, created: false }),
}));

import { expenseService } from './expense-service';

function expenseRow(id: string, amount: number) {
  return {
    id,
    group_id: null,
    description: 'Dinner',
    amount,
    currency: 'USD',
    paid_by: 'alice',
    created_by: 'alice',
    category: null,
    date: '2026-01-01T00:00:00.000Z',
    image_url: null,
    notes: null,
    created_at: '2026-01-01T00:00:00.000Z',
    updated_at: '2026-01-01T00:00:00.000Z',
    deleted_at: null,
  };
}

describe('Splitwise S38: edit an expense after a payment', () => {
  beforeEach(() => {
    state.expenses = [];
    state.splits = [];
    supabase.auth.getSession.mockResolvedValue({
      data: { session: { user: { id: 'auth-alice', email: 'alice@example.com', user_metadata: {} } } },
    });
    // A stand-in for create_expense / update_expense: each writes the expense
    // and its splits together.
    const toSplitRows = (expenseId: string, splits: Record<string, unknown>[]) => splits.map((split, index) => ({
      id: `split-${state.splits.length + index + 1}`,
      expense_id: expenseId,
      user_id: split.userId,
      amount: split.amount,
      split_type: split.splitType,
      percentage: split.percentage,
    }));
    supabase.rpc.mockImplementation(async (name: string, args: Record<string, any>) => {
      if (name === 'create_expense') {
        const row = { ...expenseRow('expense-1', args.p_expense.amount), paid_by: args.p_expense.paidBy };
        state.expenses.push(row);
        state.splits.push(...toSplitRows(row.id, args.p_splits));
        return { data: row, error: null };
      }
      if (name === 'update_expense') {
        const row = state.expenses.find(expense => expense.id === args.p_expense_id);
        if (!row) return { data: null, error: { message: 'EXPENSE_NOT_FOUND' } };
        if ('amount' in args.p_changes) row.amount = args.p_changes.amount;
        if (args.p_splits) {
          state.splits = state.splits.filter(split => split.expense_id !== row.id);
          state.splits.push(...toSplitRows(row.id as string, args.p_splits));
        }
        return { data: row, error: null };
      }
      return { data: null, error: { message: `unexpected rpc ${name}` } };
    });
    supabase.from.mockImplementation((table: 'expenses' | 'expense_splits') => ({
      select: () => readQuery(table, []),
    }));
  });

  it('replaces the splits of an expense edited after a payment', async () => {
    await expenseService.create({
      description: 'Dinner',
      amount: 120,
      currency: 'USD',
      paidBy: 'alice',
      createdBy: 'alice',
      date: Date.parse('2026-01-01T00:00:00.000Z'),
    }, [
      { userId: 'alice', amount: 60, splitType: 'equal' },
      { userId: 'bob', amount: 60, splitType: 'equal' },
    ]);


    await expenseService.update('expense-1', { amount: 80 }, [
      { userId: 'alice', amount: 40, splitType: 'equal' },
      { userId: 'bob', amount: 40, splitType: 'equal' },
    ]);

    expect(state.expenses).toHaveLength(1);
    expect(state.expenses[0]?.amount).toBe(80);
    expect(state.splits.map(split => [split.user_id, split.amount])).toEqual([
      ['alice', 40],
      ['bob', 40],
    ]);
  });
});

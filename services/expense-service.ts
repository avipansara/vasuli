import { supabase } from '@/lib/supabase';
import { linkAuthUserToProfile } from '@/services/auth-profile-service';
import type { Expense, ExpenseSplit } from '@/types/database';
import type { RecentSplitSource } from '@/utils/split-target';
import { mapExpenseRow, mapExpenseSplitRow } from './database-row-mappers';
import { mapExpenseWriteError } from './expense-write-error';

async function prepareExpenseWriteSession(expectedAppUserId: string): Promise<void> {
  const { data: { session } } = await supabase.auth.getSession();
  const authUser = session?.user;

  if (!authUser?.id || !authUser.email) {
    throw new Error('A Supabase Auth session is required to create expenses.');
  }

  const { user: profile, created } = await linkAuthUserToProfile({
    authUserId: authUser.id,
    email: authUser.email,
    name: typeof authUser.user_metadata?.name === 'string' ? authUser.user_metadata.name : undefined,
  });
  if (created) {
    const { markAccountCreated } = await import('@/lib/analytics/account-created-flag');
    await markAccountCreated(profile.id);
  }

  if (profile.id !== expectedAppUserId) {
    throw new Error('Supabase Auth session does not match the current app user.');
  }
}

type NewExpense = Omit<Expense, 'id' | 'createdAt' | 'updatedAt'>;
type NewExpenseSplit = Omit<ExpenseSplit, 'id' | 'expenseId'>;
type ExpenseUpdate = Partial<NewExpense>;

/** One split row as the `create_expense` and `update_expense` RPCs take it. */
export type ExpenseSplitPayload = {
  userId: string;
  amount: number;
  splitType: ExpenseSplit['splitType'];
  percentage: number | null;
};

const UPDATABLE_FIELDS = [
  'description', 'amount', 'currency', 'paidBy', 'category', 'date', 'effectiveDate', 'imageUrl', 'notes',
] as const satisfies readonly (keyof ExpenseUpdate)[];

export function toExpenseSplitPayload(splits: NewExpenseSplit[]): ExpenseSplitPayload[] {
  return splits.map(split => ({
    userId: split.userId,
    amount: split.amount,
    splitType: split.splitType,
    // Zero percentages have always been stored as null.
    percentage: split.percentage || null,
  }));
}

/** `p_expense` for `create_expense`: every field, with null for absent optional values. */
export function toCreateExpensePayload(expense: NewExpense) {
  return {
    groupId: expense.groupId || null,
    description: expense.description,
    amount: expense.amount,
    currency: expense.currency,
    paidBy: expense.paidBy,
    createdBy: expense.createdBy || expense.paidBy,
    category: expense.category || null,
    date: new Date(expense.date).toISOString(),
    imageUrl: expense.imageUrl || null,
    notes: expense.notes || null,
  };
}

/**
 * `p_changes` for `update_expense`: only the fields being changed. An absent
 * key leaves the column alone; a null clears it.
 */
export function toExpenseChangesPayload(expense: ExpenseUpdate): Record<string, unknown> {
  const changes: Record<string, unknown> = {};
  for (const field of UPDATABLE_FIELDS) {
    const value = expense[field];
    if (value === undefined) continue;
    changes[field] = field === 'date' && value !== null ? new Date(value as number).toISOString() : value;
  }
  return changes;
}

export const expenseService = {
  /** Saves the expense and its splits in one transaction; the server checks they add up. */
  async create(expense: NewExpense, splits: NewExpenseSplit[]): Promise<Expense> {
    const payload = toCreateExpensePayload(expense);
    await prepareExpenseWriteSession(payload.createdBy);

    const { data, error } = await supabase.rpc('create_expense', {
      p_expense: payload,
      p_splits: toExpenseSplitPayload(splits),
    });

    if (error) throw mapExpenseWriteError(error);
    return mapExpenseRow(data);
  },

  /**
   * Saves the changed fields and, when given, the full new split list in one
   * transaction. A changed `amount` must come with splits that add up to it.
   */
  async update(id: string, expense: ExpenseUpdate, splits?: NewExpenseSplit[]): Promise<Expense> {
    const { data, error } = await supabase.rpc('update_expense', {
      p_expense_id: id,
      p_changes: toExpenseChangesPayload(expense),
      p_splits: splits ? toExpenseSplitPayload(splits) : null,
    });

    if (error) throw mapExpenseWriteError(error);
    return mapExpenseRow(data);
  },

  async getById(id: string): Promise<Expense | null> {
    const { data, error } = await supabase
      .from('expenses')
      .select('*')
      .eq('id', id)
      .single();

    if (error) {
      if (error.code === 'PGRST116') return null;
      throw error;
    }

    return mapExpenseRow(data);
  },

  /** Checks server-confirmed posting without hiding an occurrence that was later soft-deleted. */
  async hasRecurringOccurrence(ruleId: string, dueOn: string): Promise<boolean> {
    const { data, error } = await supabase
      .from('expenses')
      .select('id')
      .eq('recurring_rule_id', ruleId)
      .eq('scheduled_for', dueOn)
      .maybeSingle();
    if (error) throw error;
    return data !== null;
  },

  async getByGroup(groupId: string): Promise<Expense[]> {
    const { data, error } = await supabase
      .from('expenses')
      .select('*')
      .eq('group_id', groupId)
      .is('deleted_at', null)
      .order('date', { ascending: false });

    if (error) throw error;

    return (data || []).map(mapExpenseRow);
  },

  async getByGroups(groupIds: string[]): Promise<Expense[]> {
    const uniqueGroupIds = [...new Set(groupIds)].filter(Boolean);
    if (uniqueGroupIds.length === 0) return [];

    const { data, error } = await supabase
      .from('expenses')
      .select('*')
      .in('group_id', uniqueGroupIds)
      .is('deleted_at', null)
      .order('date', { ascending: false });

    if (error) throw error;

    return (data || []).map(mapExpenseRow);
  },

  async getSplits(expenseId: string): Promise<ExpenseSplit[]> {
    const { data, error } = await supabase
      .from('expense_splits')
      .select('*')
      .eq('expense_id', expenseId);

    if (error) throw error;

    return (data || []).map(mapExpenseSplitRow);
  },

  async getSplitsForExpenses(expenseIds: string[]): Promise<ExpenseSplit[]> {
    if (expenseIds.length === 0) return [];

    const { data, error } = await supabase
      .from('expense_splits')
      .select('*')
      .in('expense_id', expenseIds);

    if (error) throw error;

    return (data || []).map(mapExpenseSplitRow);
  },

  async getUserExpenses(userId: string): Promise<Expense[]> {
    // Get expense IDs where user is involved (either paid or split with them)
    const { data: splitData, error: splitError } = await supabase
      .from('expense_splits')
      .select('expense_id')
      .eq('user_id', userId);

    if (splitError) throw splitError;

    // Also get expenses paid by the user
    const { data: paidData, error: paidError } = await supabase
      .from('expenses')
      .select('id')
      .eq('paid_by', userId)
      .is('deleted_at', null);

    if (paidError) throw paidError;

    // Combine both sets of expense IDs
    const splitExpenseIds = (splitData || []).map(s => s.expense_id);
    const paidExpenseIds = (paidData || []).map(e => e.id);
    const allExpenseIds = [...new Set([...splitExpenseIds, ...paidExpenseIds])];

    if (allExpenseIds.length === 0) return [];

    // Fetch full expense details
    const { data, error } = await supabase
      .from('expenses')
      .select('*')
      .in('id', allExpenseIds)
      .is('deleted_at', null)
      .order('date', { ascending: false });

    if (error) throw error;

    return (data || []).map(mapExpenseRow);
  },

  /**
   * The user's most recent expenses, newest first, with who shared each direct
   * (non-group) one: enough to suggest the groups and friends they split with
   * next, without loading their whole history.
   */
  async getRecentSplitSource(userId: string, limit = 30): Promise<RecentSplitSource> {
    const { data, error } = await supabase
      .from('expenses')
      .select('id, group_id')
      .or(`created_by.eq.${userId},paid_by.eq.${userId}`)
      .is('deleted_at', null)
      .order('created_at', { ascending: false })
      .limit(limit);

    if (error) throw error;

    const expenses = (data || []).map(row => ({ id: row.id as string, groupId: (row.group_id as string | null) ?? null }));
    const directIds = expenses.filter(expense => !expense.groupId).map(expense => expense.id);
    if (directIds.length === 0) return { expenses, splits: [] };

    const { data: splitData, error: splitError } = await supabase
      .from('expense_splits')
      .select('expense_id, user_id')
      .in('expense_id', directIds);

    if (splitError) throw splitError;

    return {
      expenses,
      splits: (splitData || []).map(row => ({ expenseId: row.expense_id as string, userId: row.user_id as string })),
    };
  },

  async delete(id: string, userName: string): Promise<void> {
    const { error } = await supabase.rpc('soft_delete_expense', {
      p_expense_id: id,
      p_user_name: userName,
    });

    if (error) throw error;
  },
};

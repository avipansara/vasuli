import { supabase } from '@/lib/supabase';
import { linkAuthUserToProfile } from '@/services/auth-profile-service';
import type { Expense, ExpenseSplit } from '@/types/database';
import type { RecentSplitSource } from '@/utils/split-target';
import { mapExpenseRow, mapExpenseSplitRow } from './database-row-mappers';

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

export const expenseService = {
  async create(
    expense: Omit<Expense, 'id' | 'createdAt' | 'updatedAt'>,
    splits: Omit<ExpenseSplit, 'id' | 'expenseId'>[]
  ): Promise<Expense> {
    const now = new Date().toISOString();
    const createdBy = expense.createdBy || expense.paidBy;
    await prepareExpenseWriteSession(createdBy);

    const { data, error } = await supabase
      .from('expenses')
      .insert({
        group_id: expense.groupId || null,
        description: expense.description,
        amount: expense.amount,
        currency: expense.currency,
        paid_by: expense.paidBy,
        created_by: createdBy,
        category: expense.category || null,
        date: new Date(expense.date).toISOString(),
        image_url: expense.imageUrl || null,
        notes: expense.notes || null,
        created_at: now,
        updated_at: now,
      })
      .select()
      .single();

    if (error) throw error;

    // Insert splits
    if (splits.length > 0) {
      const splitsToInsert = splits.map(split => ({
        expense_id: data.id,
        user_id: split.userId,
        amount: split.amount,
        split_type: split.splitType,
        percentage: split.percentage || null,
      }));

      const { error: splitsError } = await supabase
        .from('expense_splits')
        .insert(splitsToInsert);

      if (splitsError) throw splitsError;
    }

    return mapExpenseRow(data);
  },

  async update(
    id: string,
    expense: Partial<Omit<Expense, 'id' | 'createdAt' | 'updatedAt'>>,
    splits?: Omit<ExpenseSplit, 'id' | 'expenseId'>[]
  ): Promise<void> {
    const updateData: any = {
      updated_at: new Date().toISOString(),
    };

    if (expense.description !== undefined) updateData.description = expense.description;
    if (expense.amount !== undefined) updateData.amount = expense.amount;
    if (expense.currency !== undefined) updateData.currency = expense.currency;
    if (expense.paidBy !== undefined) updateData.paid_by = expense.paidBy;
    if (expense.category !== undefined) updateData.category = expense.category;
    if (expense.date !== undefined) updateData.date = new Date(expense.date).toISOString();
    if (expense.effectiveDate !== undefined) updateData.effective_date = expense.effectiveDate;
    if (expense.imageUrl !== undefined) updateData.image_url = expense.imageUrl;
    if (expense.notes !== undefined) updateData.notes = expense.notes;

    const { error } = await supabase
      .from('expenses')
      .update(updateData)
      .eq('id', id)
      .is('deleted_at', null);

    if (error) throw error;

    // Update splits if provided
    if (splits) {
      // Delete existing splits
      const { error: deleteError } = await supabase
        .from('expense_splits')
        .delete()
        .eq('expense_id', id);

      if (deleteError) throw deleteError;

      // Insert new splits
      if (splits.length > 0) {
        const splitsToInsert = splits.map(split => ({
          expense_id: id,
          user_id: split.userId,
          amount: split.amount,
          split_type: split.splitType,
          percentage: split.percentage || null,
        }));

        const { error: splitsError } = await supabase
          .from('expense_splits')
          .insert(splitsToInsert);

        if (splitsError) throw splitsError;
      }
    }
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

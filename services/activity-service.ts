import { supabase } from '@/lib/supabase';
import type { Json } from '@/types/supabase';
import { Activity, ActivityExpenseDetails, ActivityType, ExpenseActivityChange } from '@/types/database';
import { mapActivityRow } from './database-row-mappers';

type NewActivity = Omit<Activity, 'id' | 'createdAt' | 'metadata' | 'expenseDetails'> & {
  /** Stored as jsonb; pass an object so SQL readers can use `metadata -> 'key'`. */
  metadata?: Json;
};

const expenseActivityTypes = new Set<string>([
  ActivityType.EXPENSE_CREATED,
  ActivityType.EXPENSE_UPDATED,
  ActivityType.EXPENSE_DELETED,
]);

type ExpenseDetailsRow = {
  expense_id: string;
  paid_by: string;
  payer_name: string | null;
  total_amount: number | string;
  currency: string;
  category: string | null;
  has_receipt: boolean;
  has_notes: boolean;
  split_count: number;
  other_participant_names: string[] | null;
  /** Missing from servers that predate the column. */
  other_participant_ids?: string[] | null;
  other_participant_count: number;
  viewer_net: number | string;
  viewer_involved: boolean;
  is_deleted: boolean;
};

function mapActivityExpenseDetailsRow(row: ExpenseDetailsRow): ActivityExpenseDetails {
  return {
    paidBy: row.paid_by,
    payerName: row.payer_name ?? undefined,
    totalAmount: Number(row.total_amount),
    currency: row.currency,
    category: row.category ?? undefined,
    hasReceipt: row.has_receipt,
    hasNotes: row.has_notes,
    splitCount: row.split_count,
    otherParticipantNames: row.other_participant_names ?? [],
    otherParticipantIds: row.other_participant_ids ?? [],
    otherParticipantCount: row.other_participant_count,
    viewerNet: Number(row.viewer_net),
    viewerInvolved: row.viewer_involved,
    isDeleted: row.is_deleted,
  };
}

/**
 * Adds the viewer's current expense details to expense activities. Cards fall
 * back to the cached activity text when the lookup fails, so a failure here
 * never hides the feed.
 */
export async function attachExpenseDetails(activities: Activity[]): Promise<Activity[]> {
  const expenseIds = [...new Set(
    activities.filter((activity) => expenseActivityTypes.has(activity.type)).map((activity) => activity.targetId),
  )];
  if (expenseIds.length === 0) return activities;

  const { data, error } = await supabase.rpc('get_activity_expense_details', { p_expense_ids: expenseIds });
  if (error) {
    console.warn('[getUserActivities] expense details unavailable:', error.message);
    return activities;
  }

  const detailsById = new Map(
    ((data ?? []) as ExpenseDetailsRow[]).map((row) => [row.expense_id, mapActivityExpenseDetailsRow(row)]),
  );
  return activities.map((activity) => {
    const expenseDetails = expenseActivityTypes.has(activity.type) ? detailsById.get(activity.targetId) : undefined;
    return expenseDetails ? { ...activity, expenseDetails } : activity;
  });
}

export const activityService = {
  async create(activity: NewActivity): Promise<Activity> {
    const { data, error } = await supabase
      .from('activities')
      .insert({
        type: activity.type,
        user_id: activity.userId,
        user_name: activity.userName || null,
        target_id: activity.targetId,
        group_id: activity.groupId || null,
        group_name: activity.groupName || null,
        description: activity.description,
        amount: activity.amount || null,
        metadata: activity.metadata || null,
      })
      .select()
      .single();

    if (error) throw error;

    return mapActivityRow(data);
  },

  async getByUser(userId: string, limit?: number): Promise<Activity[]> {
    let query = supabase
      .from('activities')
      .select('*')
      .eq('user_id', userId)
      .order('created_at', { ascending: false });

    if (limit) {
      query = query.limit(limit);
    }

    const { data, error } = await query;

    if (error) throw error;

    return (data || []).map(mapActivityRow);
  },

  async getUserActivities(limit?: number, offset?: number, search?: string): Promise<Activity[]> {
    // All filtering, ordering, and LIMIT/OFFSET pagination are handled by the
    // get_user_activities SECURITY DEFINER function in the database.
    // This replaces the previous 6-query client-side merge where every page
    // re-fetched unbounded datasets and discarded rows via Array.slice.
    const { data, error } = await supabase.rpc('get_user_activities', {
      p_limit:  limit  ?? 20,
      p_offset: offset ?? 0,
      p_search: search ?? '',
    });

    if (error) {
      console.error('[getUserActivities] RPC error:', JSON.stringify(error));
      throw error;
    }

    return attachExpenseDetails((data || []).map(mapActivityRow));
  },

  async getByGroup(groupId: string, limit?: number): Promise<Activity[]> {
    let query = supabase
      .from('activities')
      .select('*')
      .eq('group_id', groupId)
      .order('created_at', { ascending: false });

    if (limit) {
      query = query.limit(limit);
    }

    const { data, error } = await query;

    if (error) throw error;

    return (data || []).map(mapActivityRow);
  },

  async delete(id: string): Promise<void> {
    const { error } = await supabase
      .from('activities')
      .delete()
      .eq('id', id);

    if (error) throw error;
  },

  async deleteByTarget(targetId: string): Promise<void> {
    const { error } = await supabase
      .from('activities')
      .delete()
      .eq('target_id', targetId);

    if (error) throw error;
  },

  async getByTarget(targetId: string): Promise<Activity[]> {
    const { data, error } = await supabase
      .from('activities')
      .select('*')
      .eq('target_id', targetId)
      .order('created_at', { ascending: false });

    if (error) throw error;

    return (data || []).map(mapActivityRow);
  },

  async getByTargets(targetIds: string[]): Promise<Activity[]> {
    if (targetIds.length === 0) return [];

    const { data, error } = await supabase
      .from('activities')
      .select('*')
      .in('target_id', targetIds)
      .order('created_at', { ascending: false });

    if (error) throw error;

    return (data || []).map(mapActivityRow);
  },

  // Helper to log expense activities
  async logExpenseCreated(params: {
    expenseId: string;
    userId: string;
    userName: string;
    description: string;
    amount: number;
    groupId?: string;
    groupName?: string;
  }): Promise<Activity> {
    return this.create({
      type: ActivityType.EXPENSE_CREATED,
      userId: params.userId,
      userName: params.userName,
      targetId: params.expenseId,
      groupId: params.groupId,
      groupName: params.groupName,
      description: params.description,
      amount: params.amount,
    });
  },

  async logExpenseUpdated(params: {
    expenseId: string;
    userId: string;
    userName: string;
    description: string;
    amount: number;
    groupId?: string;
    groupName?: string;
    participantIds?: string[];
    changes?: ExpenseActivityChange[];
  }): Promise<Activity> {
    const metadata: Record<string, Json> = {};
    if (params.participantIds) metadata.participantIds = params.participantIds;
    if (params.changes?.length) metadata.changes = params.changes;
    return this.create({
      type: ActivityType.EXPENSE_UPDATED,
      userId: params.userId,
      userName: params.userName,
      targetId: params.expenseId,
      groupId: params.groupId,
      groupName: params.groupName,
      description: `Updated: ${params.description}`,
      amount: params.amount,
      metadata: Object.keys(metadata).length > 0 ? metadata : undefined,
    });
  },

  async logExpenseDeleted(params: {
    expenseId: string;
    userId: string;
    userName: string;
    description: string;
    amount: number;
    groupId?: string;
    groupName?: string;
    participantIds?: string[];
  }): Promise<Activity> {
    return this.create({
      type: ActivityType.EXPENSE_DELETED,
      userId: params.userId,
      userName: params.userName,
      targetId: params.expenseId,
      groupId: params.groupId,
      groupName: params.groupName,
      description: `Deleted: ${params.description}`,
      amount: params.amount,
      metadata: params.participantIds ? { participantIds: params.participantIds } : undefined,
    });
  },

  async logSettlementCreated(params: {
    settlementId: string;
    fromUserId: string;
    fromUserName: string;
    toUserName: string;
    amount: number;
    groupId?: string;
    groupName?: string;
  }): Promise<Activity> {
    return this.create({
      type: ActivityType.SETTLEMENT_CREATED,
      userId: params.fromUserId,
      userName: params.fromUserName,
      targetId: params.settlementId,
      groupId: params.groupId,
      groupName: params.groupName,
      description: `${params.fromUserName} paid ${params.toUserName}`,
      amount: params.amount,
    });
  },

  async logSettlementUpdated(params: {
    settlementId: string;
    userId: string;
    userName: string;
    amount: number;
    groupId?: string;
    groupName?: string;
  }): Promise<Activity> {
    return this.create({
      type: ActivityType.SETTLEMENT_UPDATED,
      userId: params.userId,
      userName: params.userName,
      targetId: params.settlementId,
      groupId: params.groupId,
      groupName: params.groupName,
      description: `Updated settlement`,
      amount: params.amount,
    });
  },

  async logGroupCreated(params: {
    groupId: string;
    userId: string;
    userName: string;
    groupName: string;
  }): Promise<Activity> {
    return this.create({
      type: ActivityType.GROUP_CREATED,
      userId: params.userId,
      userName: params.userName,
      targetId: params.groupId,
      groupId: params.groupId,
      groupName: params.groupName,
      description: `Created group "${params.groupName}"`,
    });
  },

  async logMemberAdded(params: {
    groupId: string;
    userId: string;
    userName: string;
    memberName: string;
    groupName: string;
  }): Promise<Activity> {
    return this.create({
      type: ActivityType.MEMBER_ADDED,
      userId: params.userId,
      userName: params.userName,
      targetId: params.groupId,
      groupId: params.groupId,
      groupName: params.groupName,
      description: `Added ${params.memberName} to ${params.groupName}`,
    });
  },

  async logMemberRemoved(params: {
    groupId: string;
    userId: string;
    userName: string;
    memberName: string;
    groupName: string;
  }): Promise<Activity> {
    return this.create({
      type: ActivityType.MEMBER_REMOVED,
      userId: params.userId,
      userName: params.userName,
      targetId: params.groupId,
      groupId: params.groupId,
      groupName: params.groupName,
      description: `Removed ${params.memberName} from ${params.groupName}`,
    });
  },
};

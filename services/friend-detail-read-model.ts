import { supabase } from '@/lib/supabase';
import { ActivityType, type User } from '@/types/database';
import type { FriendActivityItem, FriendDetailData } from './friend-detail-service';
import type { FriendDetailReadResult } from './friend-detail-module';
import type { SettlementOperationStatusRecord } from './settlement-operation-projection';

type FriendDetailRpcClient = {
  rpc: (functionName: string, args: Record<string, string>) => Promise<{
    data: unknown;
    error: { message: string; code?: string; details?: string; hint?: string } | null;
  }>;
};

type FriendDetailReadModelRow = {
  friend: {
    id: string;
    name: string;
    email?: string;
    phone?: string;
    avatar?: string;
    pushToken?: string;
    isActive: boolean;
    createdAt: string | number;
    balance: number;
  };
  expenses: {
    id: string;
    groupId?: string;
    description: string;
    amount: number;
    currency: string;
    paidBy: string;
    createdBy?: string;
    category?: string;
    date: string | number;
    effectiveDate?: string;
    recurringRuleId?: string;
    scheduledFor?: string;
    imageUrl?: string;
    notes?: string;
    createdAt: string | number;
    updatedAt: string | number;
    yourShare: number;
    friendShare: number;
    paidByName: string;
    groupName?: string;
  }[];
  groupExpenses?: FriendDetailReadModelRow['expenses'];
  settlements: {
    id: string;
    operationId?: string;
    backfilledTransferId?: string;
    groupId?: string;
    amount: number;
    currency: string;
    date: string | number;
    notes?: string;
    createdAt: string | number;
    direction: 'you_paid_friend' | 'friend_paid_you';
  }[];
  groupSettlements?: {
    id: string;
    operationId?: string;
    backfilledTransferId?: string;
    groupId: string;
    groupName?: string;
    amount: number;
    currency: string;
    date: string | number;
    notes?: string;
    createdAt: string | number;
    direction: 'you_paid_friend' | 'friend_paid_you';
  }[];
  activities: {
    id: string;
    activityType: 'expense_updated' | 'expense_deleted';
    targetId: string;
    groupId?: string;
    groupName?: string;
    description: string;
    amount?: number;
    userId: string;
    userName?: string;
    date: string | number;
    isDeleted: boolean;
    isUpdated: boolean;
  }[];
  // Additive operation metadata for the settlement-operation projection
  // (ADR-0001 presentation clarification). Older RPC definitions omit it;
  // the Friend operation view falls back to explicit reversal links.
  settlementOperations?: {
    operationId: string;
    status: 'committed' | 'reversed';
    createdAt: string | number;
    reversedAt?: string | number | null;
    requestedPaymentAmount?: number;
    currency?: string;
    actorUserId?: string;
    friendUserId?: string;
    originalDate?: string | number | null;
    originalFromUserId?: string | null;
    originalToUserId?: string | null;
  }[];
};

const defaultRpcClient: FriendDetailRpcClient = {
  rpc: async (functionName, args) => {
    const { data, error } = await supabase.rpc(functionName, args);
    return { data, error };
  },
};

function toTimestamp(value: string | number): number {
  return typeof value === 'number' ? value : new Date(value).getTime();
}

function mapExpense(expense: FriendDetailReadModelRow['expenses'][number]): FriendDetailData['expenses'][number] {
  return {
    id: expense.id,
    groupId: expense.groupId,
    description: expense.description,
    amount: expense.amount,
    currency: expense.currency,
    paidBy: expense.paidBy,
    createdBy: expense.createdBy,
    category: expense.category,
    date: toTimestamp(expense.date),
    effectiveDate: expense.effectiveDate,
    recurringRuleId: expense.recurringRuleId,
    scheduledFor: expense.scheduledFor,
    imageUrl: expense.imageUrl,
    notes: expense.notes,
    createdAt: toTimestamp(expense.createdAt),
    updatedAt: toTimestamp(expense.updatedAt),
    yourShare: expense.yourShare,
    friendShare: expense.friendShare,
    paidByName: expense.paidByName,
    groupName: expense.groupName,
  };
}

function mapSettlementOperations(
  rows: FriendDetailReadModelRow['settlementOperations'],
): SettlementOperationStatusRecord[] | undefined {
  if (rows === undefined) return undefined;
  return rows.map(row => ({
    operationId: row.operationId,
    status: row.status === 'reversed' ? 'reversed' : 'committed',
    createdAt: toTimestamp(row.createdAt),
    ...(row.reversedAt ? { reversedAt: toTimestamp(row.reversedAt) } : {}),
    ...(typeof row.requestedPaymentAmount === 'number' ? { requestedPaymentAmount: row.requestedPaymentAmount } : {}),
    ...(typeof row.currency === 'string' ? { currency: row.currency } : {}),
    ...(row.originalDate ? { originalDate: toTimestamp(row.originalDate) } : {}),
    ...(row.originalFromUserId && row.originalToUserId
      ? { fromUserId: row.originalFromUserId, toUserId: row.originalToUserId }
      : row.actorUserId && row.friendUserId
        ? { fromUserId: row.actorUserId, toUserId: row.friendUserId }
        : {}),
  }));
}

function buildActivity(
  expenses: FriendDetailData['expenses'],
  groupExpenses: FriendDetailData['expenses'],
  settlements: FriendDetailReadModelRow['settlements'],
  groupSettlements: NonNullable<FriendDetailReadModelRow['groupSettlements']>,
  activities: FriendDetailReadModelRow['activities']
): FriendActivityItem[] {
  return [
    ...expenses.map((expense): FriendActivityItem => ({
      id: `expense:${expense.id}`,
      type: 'expense',
      date: expense.date,
      expense,
    })),
    ...groupExpenses.map((expense): FriendActivityItem => ({
      id: `group-expense:${expense.id}`,
      type: 'group_expense',
      date: expense.date,
      expense,
    })),
    ...settlements.map((settlement): FriendActivityItem => ({
      id: `settlement:${settlement.id}`,
      type: 'settlement',
      date: toTimestamp(settlement.date),
      settlementId: settlement.id,
      operationId: settlement.operationId,
      ...(settlement.backfilledTransferId ? { backfilledTransferId: settlement.backfilledTransferId } : {}),
      createdAt: toTimestamp(settlement.createdAt),
      amount: settlement.amount,
      currency: settlement.currency,
      direction: settlement.direction,
      groupId: settlement.groupId,
      notes: settlement.notes,
    })),
    ...groupSettlements.map((settlement): FriendActivityItem => ({
      id: `group-settlement:${settlement.id}`,
      type: 'settlement',
      date: toTimestamp(settlement.date),
      settlementId: settlement.id,
      operationId: settlement.operationId,
      ...(settlement.backfilledTransferId ? { backfilledTransferId: settlement.backfilledTransferId } : {}),
      createdAt: toTimestamp(settlement.createdAt),
      amount: settlement.amount,
      currency: settlement.currency,
      direction: settlement.direction,
      groupId: settlement.groupId,
      groupName: settlement.groupName,
      notes: settlement.notes,
    })),
    ...activities.map((activity): FriendActivityItem => ({
      id: `activity:${activity.id}`,
      type: 'expense_activity',
      date: toTimestamp(activity.date),
      activityId: activity.id,
      activityType: activity.activityType as ActivityType.EXPENSE_UPDATED | ActivityType.EXPENSE_DELETED,
      targetId: activity.targetId,
      description: activity.description,
      amount: activity.amount,
      userId: activity.userId,
      userName: activity.userName,
      groupId: activity.groupId,
      groupName: activity.groupName,
      isDeleted: activity.isDeleted,
      isUpdated: activity.isUpdated,
    })),
  ].sort((a, b) => b.date - a.date);
}

export function createFriendDetailReadModel(rpcClient: FriendDetailRpcClient = defaultRpcClient) {
  return {
    async getDetail(friendId: string): Promise<FriendDetailReadResult | null> {
      const startedAt = Date.now();
      const { data, error } = await rpcClient.rpc('get_friend_detail_read_model', {
        p_friend_id: friendId,
      });

      if (error) {
        if (process.env.NODE_ENV === 'development') {
          console.error('[FriendDetail] read model failed', {
            code: error.code,
            message: error.message,
            details: error.details,
            hint: error.hint,
          });
        }

        const normalizedError = new Error(error.message);
        normalizedError.name = 'FriendDetailReadModelError';
        throw normalizedError;
      }
      if (!data) return null;

      const row = data as FriendDetailReadModelRow;
      const friend: User & { balance: number } = {
        id: row.friend.id,
        name: row.friend.name,
        email: row.friend.email,
        phone: row.friend.phone,
        avatar: row.friend.avatar,
        pushToken: row.friend.pushToken,
        isActive: row.friend.isActive,
        createdAt: toTimestamp(row.friend.createdAt),
        balance: row.friend.balance,
      };
      // Friend detail is pair-only. Group records belong exclusively to the
      // group ledger, so keep this boundary defensive even if an older or
      // cached RPC definition returns one accidentally.
      const mappedExpenses = row.expenses.map(mapExpense);
      const mappedGroupExpenses = (row.groupExpenses ?? []).map(mapExpense);
      const expenses = mappedExpenses.filter(expense => !expense.groupId);
      const groupExpenses = [
        ...mappedExpenses.filter(expense => Boolean(expense.groupId)),
        ...mappedGroupExpenses,
      ];
      const settlements = row.settlements.filter(settlement => !settlement.groupId);
      const groupSettlements = row.groupSettlements ?? [];
      const activities = row.activities.filter(activity => !activity.groupId);

      if (process.env.NODE_ENV === 'development') {
        console.info('[FriendDetail] read model loaded', {
          durationMs: Date.now() - startedAt,
          expenseCount: expenses.length,
          activityCount: activities.length,
          settlementCount: settlements.length,
          groupSettlementCount: groupSettlements.length,
        });
      }

      const settlementOperations = mapSettlementOperations(row.settlementOperations);
      const activity = buildActivity(expenses, groupExpenses, settlements, groupSettlements, activities);

      // Balances are never derived here; the friend detail module attaches
      // the server relationship (`get_friend_home_relationships`). Only the
      // date-ordered activity list is carried for it to reuse.
      return {
        friend,
        expenses,
        activity,
        ...(settlementOperations !== undefined ? { settlementOperations } : {}),
        relationship: { activity: [...activity].sort((a, b) => b.date - a.date) },
      };
    },
  };
}

export const friendDetailReadModel = createFriendDetailReadModel();

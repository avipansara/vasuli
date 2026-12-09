import type {
  FriendDetailData,
  FriendRelationshipProjection,
  FriendTimelineItem,
} from '@/services/friend-detail-service';
import { friendDetailReadModel } from '@/services/friend-detail-read-model';
import { expenseService } from '@/services/expense-service';
import { friendshipService } from '@/services/friendship-service';
import { friendSummaryService } from '@/services/friend-summary-service';
import type { PushNotificationData } from '@/services/notification-service';
import type { SettlementCancellation } from '@/types/database';
import type { SettlementOperationStatusRecord } from './settlement-operation-projection';
import { settlementCancellationService } from './settlement-cancellation-service';
import { settlementOperationMetadataService } from './settlement-operation-metadata-service';
import { formatDate } from '@/utils/date';
import { formatCalendarDateString } from '@/utils/expense-date';

/**
 * Pair detail lists without balances. `relationship` may carry only the
 * activity list; balances come from the server relationship adapter.
 */
export type FriendDetailReadResult = Omit<FriendDetailData, 'relationship'> & {
  relationship?: Pick<FriendRelationshipProjection, 'activity'>;
};

export type FriendDetailReadAdapter = {
  getDetail(friendId: string): Promise<FriendDetailReadResult | null>;
};

export type FriendRelationshipAdapter = {
  getRelationship(friendId: string): Promise<FriendRelationshipProjection>;
};

export type FriendCancellationAdapter = {
  getByFriend(friendId: string): Promise<SettlementCancellation[]>;
};

export type FriendSettlementOperationMetadataAdapter = {
  getByFriend(friendId: string): Promise<NonNullable<FriendDetailData['settlementOperations']>>;
};

export type FriendDetailExpenseAdapter = {
  delete(expenseId: string, currentUserName: string): Promise<void>;
};

export type FriendDetailFriendshipAdapter = {
  remove(currentUserId: string, friendId: string): Promise<void>;
};

export type FriendDetailNotificationAdapter = {
  sendPushNotification(token: string, notification: PushNotificationData): Promise<void>;
};

export type FriendDetailModuleDependencies = {
  readAdapter?: FriendDetailReadAdapter;
  /**
   * The server relationship (`get_friend_home_relationships`): direct and
   * per-group balances between the pair. It is the only balance source, so
   * the detail screen, Friends Home, and the settle commit check agree.
   */
  relationshipAdapter?: FriendRelationshipAdapter;
  cancellationAdapter?: FriendCancellationAdapter;
  settlementOperationMetadataAdapter?: FriendSettlementOperationMetadataAdapter;
  expenseAdapter?: FriendDetailExpenseAdapter;
  friendshipAdapter?: FriendDetailFriendshipAdapter;
  notificationAdapter?: FriendDetailNotificationAdapter;
};

export type FriendDetailModule = {
  getDetail(currentUserId: string, friendId: string): Promise<FriendDetailData | null>;
  deleteExpense(params: {
    expenseId: string;
    currentUserName: string;
    description?: string;
    amount?: number;
    friendPushToken?: string;
  }): Promise<void>;
  removeFriend(currentUserId: string, friendId: string): Promise<void>;
  remind(params: {
    friendId: string;
    friendName: string;
    friendPushToken?: string;
    currentUserName: string;
    balance: number;
  }): Promise<boolean>;
};

export type FriendActivityFilter = 'all' | 'expenses' | 'updates';

export type FriendActivityMonth = {
  monthYear: string;
  monthKey: string;
  items: FriendTimelineItem[];
};

export function filterFriendActivity(
  activity: FriendTimelineItem[],
  filter: FriendActivityFilter
): FriendTimelineItem[] {
  const filtered = filter === 'expenses'
    ? activity.filter(item => item.type === 'expense' || item.type === 'group_expense')
    : filter === 'updates'
      ? activity.filter(item => item.type !== 'expense')
      : activity;
  return [...filtered].sort((a, b) => b.date - a.date);
}

/**
 * Union read-model and authorized-adapter operation metadata by operation ID.
 * The adapter carries the corrected ticket-01 lifecycle facts
 * (status/reversed_at/requested amount/original payer/date), so it wins
 * per operation; read-model entries for operations the adapter does not
 * cover are preserved instead of being dropped by a wholesale replace.
 */
function mergeSettlementOperations(
  readOperations: SettlementOperationStatusRecord[] | undefined,
  adapterOperations: SettlementOperationStatusRecord[],
): SettlementOperationStatusRecord[] | undefined {
  if (adapterOperations.length === 0) return readOperations;
  const merged = new Map<string, SettlementOperationStatusRecord>();
  for (const record of readOperations ?? []) merged.set(record.operationId, record);
  for (const record of adapterOperations) merged.set(record.operationId, record);
  return [...merged.values()];
}

export function groupFriendActivityByMonth(activity: FriendTimelineItem[]): FriendActivityMonth[] {
  const groups = new Map<string, FriendActivityMonth>();
  const sorted = [...activity].sort((a, b) => b.date - a.date);

  for (const item of sorted) {
    const calendarDate = 'expense' in item ? item.expense.effectiveDate : undefined;
    const date = new Date(item.date);
    const monthKey = calendarDate
      ? calendarDate.slice(0, 7)
      : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`;
    let group = groups.get(monthKey);
    if (!group) {
      const monthYear = calendarDate
        ? formatCalendarDateString(calendarDate, 'en-US', { month: 'long', year: 'numeric' })
        : formatDate(date, 'monthYear');
      group = { monthYear, monthKey, items: [] };
      groups.set(monthKey, group);
    }
    group.items.push(item);
  }

  return [...groups.values()];
}

export function createFriendDetailModule(
  dependencies: FriendDetailModuleDependencies = {}
): FriendDetailModule {
  const readAdapter = dependencies.readAdapter ?? friendDetailReadModel;
  const relationshipAdapter = dependencies.relationshipAdapter ?? friendSummaryService;
  const cancellationAdapter = dependencies.cancellationAdapter;
  const operationMetadataAdapter = dependencies.settlementOperationMetadataAdapter;
  const expenseAdapter = dependencies.expenseAdapter ?? expenseService;
  const friendshipAdapter = dependencies.friendshipAdapter ?? friendshipService;

  return {
    async getDetail(currentUserId, friendId) {
      const detailRequest = readAdapter.getDetail(friendId);
      const relationshipRequest = detailRequest.then(detail => (
        detail ? relationshipAdapter.getRelationship(friendId) : undefined
      ));
      const [detail, cancellations, operationMetadata, authoritativeRelationship] = await Promise.all([
        detailRequest,
        cancellationAdapter?.getByFriend(friendId) ?? Promise.resolve([]),
        operationMetadataAdapter?.getByFriend(friendId) ?? Promise.resolve([]),
        relationshipRequest,
      ]);
      if (!detail || !authoritativeRelationship) return null;
      const mergedOperations = mergeSettlementOperations(detail.settlementOperations, operationMetadata);
      const relationship = {
        ...authoritativeRelationship,
        activity: detail.relationship && detail.relationship.activity.length > 0
          ? detail.relationship.activity
          : detail.activity,
      };
      return {
        ...detail,
        ...(mergedOperations ? { settlementOperations: mergedOperations } : {}),
        // Group rows come from the same server relationship as the total so
        // the summary card and group rows cannot drift.
        groupBalances: relationship.groupBalances,
        ...(cancellationAdapter ? { cancellations } : {}),
        relationship,
      };
    },
    async deleteExpense({
      expenseId,
      currentUserName,
      description,
      amount,
      friendPushToken,
    }) {
      await expenseAdapter.delete(expenseId, currentUserName);
      if (!friendPushToken || description === undefined || amount === undefined) return;

      const { createExpenseDeletedNotification, notificationService } = await import('@/services/notification-service');
      await (dependencies.notificationAdapter ?? notificationService).sendPushNotification(
        friendPushToken,
        createExpenseDeletedNotification(expenseId, description, amount, currentUserName),
      );
    },
    removeFriend: (currentUserId, friendId) => friendshipAdapter.remove(currentUserId, friendId),
    async remind({ friendId, friendName, friendPushToken, currentUserName, balance }) {
      if (balance === 0) {
        throw new Error('No outstanding balance to remind about');
      }
      if (!friendPushToken) return false;

      const notification = {
        type: 'expense_reminder' as const,
        title: 'Payment Reminder',
        body: `${currentUserName || 'Someone'} is reminding you about the outstanding balance of $${Math.abs(balance).toFixed(2)}`,
        data: { friendId },
      };
      const notificationAdapter = dependencies.notificationAdapter ?? (await import('@/services/notification-service')).notificationService;
      await notificationAdapter.sendPushNotification(friendPushToken, notification);
      void friendName;
      return true;
    },
  };
}

export const friendDetailModule = createFriendDetailModule({
  cancellationAdapter: settlementCancellationService,
  settlementOperationMetadataAdapter: settlementOperationMetadataService,
  // Settlement must use the same server relationship projection as
  // Friends Home. The raw detail RPC intentionally excludes Group balances
  // from the direct ledger, so projecting from that payload alone can produce
  // an allocation direction that disagrees with the expected net balance.
  relationshipAdapter: friendSummaryService,
});

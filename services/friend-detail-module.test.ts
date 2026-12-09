import { describe, expect, it, vi } from 'vitest';
import type { FriendActivityItem, FriendDetailData } from '@/services/friend-detail-service';
import { ActivityType } from '@/types/database';
import {
  createFriendDetailModule,
  filterFriendActivity,
  groupFriendActivityByMonth,
} from '@/services/friend-detail-module';
import type { SettlementScopeTransfer } from '@/types/database';

const detail: FriendDetailData = {
  friend: {
    id: 'friend-a',
    name: 'Asha',
    isActive: true,
    createdAt: 1,
    balance: 24,
  },
  expenses: [],
  activity: [],
  groupBalances: [],
  relationship: {
    directBalance: 24,
    groupBalances: [],
    activity: [],
    totalsByCurrency: [],
  },
};

describe('Friend detail module', () => {
  it('returns the selected Friend detail with the server relationship', async () => {
    const module = createFriendDetailModule({
      readAdapter: { getDetail: async () => detail },
      relationshipAdapter: { getRelationship: async () => detail.relationship },
    });

    await expect(module.getDetail('current-user', 'friend-a')).resolves.toEqual(detail);
  });

  it('takes group rows and totals from the server relationship, not the detail payload', async () => {
    const groupBalances = [{
      groupId: 'group-alaska',
      groupName: 'Alaska 2026',
      currency: 'USD',
      amount: -100,
      direction: 'you_owe' as const,
      lastActivityAt: 20,
    }];
    const module = createFriendDetailModule({
      readAdapter: { getDetail: async () => detail },
      relationshipAdapter: {
        getRelationship: async () => ({
          directBalance: 24,
          directCurrency: 'USD',
          groupBalances,
          activity: [],
          totalsByCurrency: [{ currency: 'USD', amount: -76, direction: 'you_owe' as const }],
        }),
      },
    });

    await expect(module.getDetail('current-user', 'friend-a')).resolves.toMatchObject({
      friend: { balance: 24 },
      groupBalances,
      relationship: {
        groupBalances,
        totalsByCurrency: [{ currency: 'USD', amount: -76, direction: 'you_owe' }],
      },
    });
  });

  it('uses the injected authoritative relationship adapter for production parity', async () => {
    const authoritativeRelationship = {
      directBalance: 120,
      directCurrency: 'USD',
      groupBalances: [],
      activity: [],
      totalsByCurrency: [{ currency: 'USD', amount: 120, direction: 'you_are_owed' as const }],
      settleableTotal: { currency: 'USD', amount: 120, direction: 'you_are_owed' as const },
    };
    const module = createFriendDetailModule({
      readAdapter: { getDetail: async () => detail },
      relationshipAdapter: { getRelationship: async () => authoritativeRelationship },
    });

    await expect(module.getDetail('current-user', 'friend-a')).resolves.toMatchObject({
      relationship: authoritativeRelationship,
    });
  });

  it('skips the relationship read when the Friend is not found', async () => {
    const getRelationship = vi.fn();
    const module = createFriendDetailModule({
      readAdapter: { getDetail: async () => null },
      relationshipAdapter: { getRelationship },
    });

    await expect(module.getDetail('current-user', 'friend-a')).resolves.toBeNull();
    expect(getRelationship).not.toHaveBeenCalled();
  });

  it('preserves detail activity while sharing authoritative balance fields', async () => {
    const detailActivity: FriendActivityItem[] = [{
      id: 'activity:detail',
      type: 'expense_activity',
      date: 2,
      activityId: 'activity-1',
      activityType: ActivityType.EXPENSE_UPDATED,
      targetId: 'expense-1',
      description: 'Updated expense',
      userId: 'friend-a',
      isDeleted: false,
      isUpdated: true,
    }];
    const module = createFriendDetailModule({
      readAdapter: { getDetail: async () => ({ ...detail, relationship: { ...detail.relationship, activity: detailActivity } }) },
      relationshipAdapter: {
        getRelationship: async () => ({
          directBalance: 120,
          directCurrency: 'USD',
          groupBalances: [],
          activity: [],
          totalsByCurrency: [{ currency: 'USD', amount: 120, direction: 'you_are_owed' as const }],
          settleableTotal: { currency: 'USD', amount: 120, direction: 'you_are_owed' as const },
        }),
      },
    });

    await expect(module.getDetail('current-user', 'friend-a')).resolves.toMatchObject({
      relationship: { directBalance: 120, activity: detailActivity },
    });
  });

  it('deletes an expense through the Friend detail action interface', async () => {
    const module = createFriendDetailModule({
      readAdapter: { getDetail: async () => detail },
      expenseAdapter: {
        delete: async () => undefined,
      },
    });

    await expect(module.deleteExpense({
      expenseId: 'expense-1',
      currentUserName: 'You',
    })).resolves.toBeUndefined();
  });

  it('removes a Friend through the Friend detail action interface', async () => {
    const module = createFriendDetailModule({
      readAdapter: { getDetail: async () => detail },
      friendshipAdapter: {
        remove: async () => undefined,
      },
    });

    await expect(module.removeFriend('current-user', 'friend-a')).resolves.toBeUndefined();
  });

  it('rejects a reminder when the pair is already settled', async () => {
    const module = createFriendDetailModule({
      readAdapter: { getDetail: async () => detail },
      notificationAdapter: {
        sendPushNotification: async () => undefined,
      },
    });

    await expect(module.remind({
      friendId: 'friend-a',
      friendName: 'Asha',
      friendPushToken: 'push-token',
      currentUserName: 'You',
      balance: 0,
    })).rejects.toThrow('No outstanding balance');
  });

  it('filters and groups Friend activity without changing chronological order', () => {
    const activity = [
      {
        id: 'expense:later',
        type: 'expense' as const,
        date: new Date('2026-02-03T12:00:00Z').getTime(),
        expense: { id: 'later' } as FriendDetailData['expenses'][number],
      },
      {
        id: 'settlement:older',
        type: 'settlement' as const,
        date: new Date('2026-01-20T12:00:00Z').getTime(),
        settlementId: 'older',
        amount: 10,
        currency: 'USD',
        direction: 'friend_paid_you' as const,
      },
      {
        id: 'activity:update',
        type: 'expense_activity' as const,
        date: new Date('2026-02-01T12:00:00Z').getTime(),
        activityId: 'update',
        activityType: 'expense_updated' as const,
        targetId: 'later',
        description: 'Updated: Later',
        userId: 'friend-a',
        isDeleted: false,
        isUpdated: true,
      },
    ] as unknown as FriendActivityItem[];

    expect(filterFriendActivity(activity, 'expenses').map(item => item.id)).toEqual(['expense:later']);
    expect(filterFriendActivity(activity, 'updates').map(item => item.id)).toEqual([
      'activity:update',
      'settlement:older',
    ]);
    expect(groupFriendActivityByMonth(activity)).toMatchObject([
      { monthKey: '2026-02', items: [{ id: 'expense:later' }, { id: 'activity:update' }] },
      { monthKey: '2026-01', items: [{ id: 'settlement:older' }] },
    ]);
  });
});

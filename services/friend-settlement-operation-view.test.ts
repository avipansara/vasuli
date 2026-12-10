import { describe, expect, it } from 'vitest';
import {
  buildFriendSettlementOperationActivity,
  getFriendOperationDisplayKind,
  type FriendSettlementOperationItem,
} from '@/services/friend-settlement-operation-view';
import { createFriendDetailModule } from '@/services/friend-detail-module';
import type { FriendActivityItem, FriendDetailData } from '@/services/friend-detail-service';
import type { SettlementOperationStatusRecord } from '@/services/settlement-operation-projection';
import type { SettlementCancellation } from '@/types/database';

const currentUserId = 'user-you';
const friendId = 'user-avee';

const DAY = 86_400_000;
const t0 = Date.parse('2026-08-20T12:00:00.000Z');

type SettlementItem = Extract<FriendActivityItem, { type: 'settlement' }>;

function settlementItem(overrides: Partial<SettlementItem> & { settlementId: string }): SettlementItem {
  return {
    id: `settlement:${overrides.settlementId}`,
    type: 'settlement',
    date: t0,
    amount: 0,
    currency: 'USD',
    direction: 'friend_paid_you',
    ...overrides,
  };
}

function cancellation(overrides: Partial<SettlementCancellation> & { id: string }): SettlementCancellation {
  return {
    operationId: 'op-1',
    groupId: 'group-1',
    amount: 8,
    currency: 'USD',
    isReversal: false,
    createdAt: t0,
    ...overrides,
  };
}

function operation(overrides: Partial<SettlementOperationStatusRecord> & { operationId: string }): SettlementOperationStatusRecord {
  return {
    status: 'committed',
    createdAt: t0,
    ...overrides,
  };
}

function operationItems(result: FriendActivityItem[]): FriendSettlementOperationItem[] {
  return result.filter((item): item is FriendSettlementOperationItem => item.type === 'settlement_operation');
}

describe('buildFriendSettlementOperationActivity', () => {

  it('treats cancellation-only operations without metadata as clearings on the complete Friend read', () => {
    const result = buildFriendSettlementOperationActivity({
      activity: [],
      cancellations: [cancellation({ id: 'c-only', operationId: 'op-clear' })],
      operations: [],
      currentUserId,
      friendId,
    });

    const operations = operationItems(result);
    expect(operations).toHaveLength(1);
    // Never invents a cash amount from cancellations.
    expect(operations[0].projection.originalCashAmount).toBe(0);
    expect(getFriendOperationDisplayKind(operations[0].projection)).toBe('clearing');
  });

  it('keeps a deleted operation in place with original payer, amount, and date', () => {
    const reversedAt = t0 + DAY;
    const result = buildFriendSettlementOperationActivity({
      activity: [
        settlementItem({ settlementId: 's-orig', operationId: 'op-gone', amount: 7, direction: 'friend_paid_you', date: t0 }),
        settlementItem({
          settlementId: 's-comp',
          operationId: 'op-gone',
          amount: 7,
          direction: 'you_paid_friend',
          date: reversedAt,
          notes: 'Reversal of settlement operation op-gone',
        }),
      ],
      cancellations: [
        cancellation({ id: 't-orig', operationId: 'op-gone', createdAt: t0 }),
        cancellation({ id: 't-comp', operationId: 'op-gone', isReversal: true, createdAt: reversedAt }),
      ],
      operations: [
        operation({
          operationId: 'op-gone',
          status: 'reversed',
          requestedPaymentAmount: 7,
          currency: 'USD',
          reversedAt,
        }),
      ],
      currentUserId,
      friendId,
    });

    const operations = operationItems(result);
    expect(operations).toHaveLength(1);
    expect(operations[0].projection.isDeleted).toBe(true);
    expect(operations[0].projection.originalCashAmount).toBe(7);
    expect(operations[0].direction).toBe('friend_paid_you');
    expect(operations[0].date).toBe(t0);
    expect(operations[0].projection.reversedAt).toBe(reversedAt);
    // Compensating rows are folded into details, never a second activity.
    expect(result).toHaveLength(1);
  });

  it('marks an operation deleted from paired reversal rows without status metadata', () => {
    const reversedAt = t0 + DAY;
    const result = buildFriendSettlementOperationActivity({
      activity: [
        settlementItem({ settlementId: 's-orig', operationId: 'op-pair', amount: 7, direction: 'friend_paid_you', date: t0 }),
      ],
      cancellations: [
        cancellation({ id: 't-orig', operationId: 'op-pair', createdAt: t0 }),
        cancellation({ id: 't-comp', operationId: 'op-pair', isReversal: true, createdAt: reversedAt }),
      ],
      operations: [],
      currentUserId,
      friendId,
    });

    const operations = operationItems(result);
    expect(operations).toHaveLength(1);
    expect(operations[0].projection.isDeleted).toBe(true);
    expect(operations[0].projection.originalCashAmount).toBe(7);
  });

  it('does not mark an operation deleted from a lone reversal flag', () => {
    const result = buildFriendSettlementOperationActivity({
      activity: [
        settlementItem({ settlementId: 's-1', operationId: 'op-lone', amount: 9, direction: 'friend_paid_you' }),
      ],
      operations: [],
      currentUserId,
      friendId,
    });

    const withStray = buildFriendSettlementOperationActivity({
      activity: [
        settlementItem({ settlementId: 's-1', operationId: 'op-lone', amount: 9, direction: 'friend_paid_you' }),
      ],
      cancellations: [cancellation({ id: 'c-stray', operationId: 'op-lone', isReversal: true })],
      operations: [],
      currentUserId,
      friendId,
    });

    expect(operationItems(result)[0].projection.isDeleted).toBe(false);
    expect(operationItems(withStray)[0].projection.isDeleted).toBe(false);
  });

  it('preserves distinct operations with identical amounts and orders them chronologically', () => {
    const expense = {
      id: 'expense:later',
      type: 'expense' as const,
      date: t0 + 2 * DAY,
      expense: { id: 'later' },
    } as unknown as FriendActivityItem;
    const result = buildFriendSettlementOperationActivity({
      activity: [
        expense,
        settlementItem({ settlementId: 's-a', operationId: 'op-a', amount: 10, date: t0 }),
        settlementItem({ settlementId: 's-b', operationId: 'op-b', amount: 10, date: t0 + DAY }),
      ],
      operations: [
        operation({ operationId: 'op-a', requestedPaymentAmount: 10 }),
        operation({ operationId: 'op-b', requestedPaymentAmount: 10 }),
      ],
      currentUserId,
      friendId,
    });

    const operations = operationItems(result);
    expect(operations.map(op => op.operationId).sort()).toEqual(['op-a', 'op-b']);
    // Newest first: expense, op-b, op-a.
    expect(result.map(item => item.id)).toEqual(['expense:later', 'operation:op-b', 'operation:op-a']);
    // Non-settlement items pass through untouched.
    expect(result).toContain(expense);
  });

  it('retains group names for Balance details', () => {
    const result = buildFriendSettlementOperationActivity({
      activity: [],
      cancellations: [cancellation({ id: 'c-g', operationId: 'op-g', groupId: 'group-9' })],
      groupNames: { 'group-9': 'Goa' },
      operations: [],
      currentUserId,
      friendId,
    });

    const operations = operationItems(result);
    expect(operations[0].groupNames).toEqual({ 'group-9': 'Goa' });
  });

  it('keeps a deleted zero-payment operation as a balance clearing, never a payment', () => {
    const reversedAt = t0 + DAY;
    const result = buildFriendSettlementOperationActivity({
      activity: [],
      cancellations: [
        cancellation({ id: 't-orig', operationId: 'op-zero-gone', createdAt: t0 }),
        cancellation({ id: 't-comp', operationId: 'op-zero-gone', isReversal: true, createdAt: reversedAt }),
      ],
      operations: [
        operation({
          operationId: 'op-zero-gone',
          status: 'reversed',
          requestedPaymentAmount: 0,
          currency: 'USD',
          reversedAt,
        }),
      ],
      currentUserId,
      friendId,
    });

    const operations = operationItems(result);
    expect(operations).toHaveLength(1);
    expect(operations[0].projection.isDeleted).toBe(true);
    expect(operations[0].projection.isZeroPayment).toBe(true);
    expect(getFriendOperationDisplayKind(operations[0].projection)).toBe('clearing');
    expect(operations[0].direction).toBeUndefined();
    expect(operations[0].projection.reversedAt).toBe(reversedAt);
  });

  it('retains authoritative amount, date, and direction when a deleted payment cash row is off-page', () => {
    const reversedAt = t0 + DAY;
    const result = buildFriendSettlementOperationActivity({
      activity: [],
      cancellations: [cancellation({ id: 't-off', operationId: 'op-gone-offpage', createdAt: t0 })],
      operations: [
        operation({
          operationId: 'op-gone-offpage',
          status: 'reversed',
          requestedPaymentAmount: 7,
          currency: 'USD',
          fromUserId: friendId,
          toUserId: currentUserId,
          originalDate: t0,
          createdAt: t0,
          reversedAt,
        }),
      ],
      currentUserId,
      friendId,
    });

    const operations = operationItems(result);
    expect(operations).toHaveLength(1);
    expect(operations[0].projection.isDeleted).toBe(true);
    expect(operations[0].projection.isZeroPayment).toBe(false);
    expect(getFriendOperationDisplayKind(operations[0].projection)).toBe('payment');
    expect(operations[0].projection.authoritativeCashTotal).toBe(7);
    expect(operations[0].direction).toBe('friend_paid_you');
    expect(operations[0].date).toBe(t0);
    expect(operations[0].projection.reversedAt).toBe(reversedAt);
  });
});

describe('friend detail controller flow', () => {
  const detail: FriendDetailData = {
    friend: { id: friendId, name: 'Avee', isActive: true, createdAt: 1, balance: 0 },
    expenses: [],
    activity: [
      {
        id: 'settlement:s-net',
        type: 'settlement',
        date: t0,
        settlementId: 's-net',
        operationId: 'op-net',
        amount: 7,
        currency: 'USD',
        direction: 'friend_paid_you',
      },
    ],
    relationship: {
      directBalance: 0,
      groupBalances: [],
      activity: [],
      totalsByCurrency: [],
    },
  };

  it('pipes module cancellations and settlements into one operation activity', async () => {
    const module = createFriendDetailModule({
      readAdapter: { getDetail: async () => detail },
      relationshipAdapter: { getRelationship: async () => detail.relationship },
      cancellationAdapter: {
        getByFriend: async () => [cancellation({ id: 'c-net', operationId: 'op-net' })],
      },
    });

    const loaded = await module.getDetail(currentUserId, friendId);
    expect(loaded).not.toBeNull();
    const result = buildFriendSettlementOperationActivity({
      // The route renders relationship activity when present, falling back
      // to the raw detail activity (mirrors friends/[id].tsx).
      activity: loaded?.relationship.activity ?? loaded?.activity ?? [],
      cancellations: loaded?.cancellations ?? [],
      operations: loaded?.settlementOperations ?? [],
      currentUserId,
      friendId,
    });

    const operations = operationItems(result);
    expect(operations).toHaveLength(1);
    expect(operations[0].projection.originalCashAmount).toBe(7);
    expect(operations[0].projection.cancellations.map(row => row.id)).toEqual(['c-net']);
  });
});

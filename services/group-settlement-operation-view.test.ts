import { describe, expect, it } from 'vitest';
import {
  buildGroupSettlementOperationActivity,
  canDeleteGroupOperation,
  getGroupOperationCashAmount,
  getGroupOperationDisplayKind,
  getGroupOperationParticipants,
  getGroupSettlementDeleteRequest,
} from '@/services/group-settlement-operation-view';
import { getGroupLocalCancellations } from '@/services/settlement-operation-projection';
import type { Settlement, SettlementCancellation } from '@/types/database';
import type { SettlementOperationStatusRecord } from '@/services/settlement-operation-projection';

const currentUserId = 'user-you';
const friendId = 'user-avee';
const outsiderId = 'user-outsider';
const groupId = 'group-1';
const otherGroupId = 'group-2';

const t0 = Date.parse('2026-08-20T12:00:00.000Z');
const DAY = 86_400_000;

function settlement(overrides: Partial<Settlement> & { id: string }): Settlement {
  return {
    groupId,
    fromUserId: friendId,
    toUserId: currentUserId,
    amount: 0,
    currency: 'USD',
    date: t0,
    createdAt: t0,
    ...overrides,
  };
}

function cancellation(overrides: Partial<SettlementCancellation> & { id: string }): SettlementCancellation {
  return {
    operationId: 'op-1',
    groupId,
    amount: 8,
    currency: 'USD',
    actorUserId: friendId,
    friendUserId: currentUserId,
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

describe('buildGroupSettlementOperationActivity', () => {

  it('ignores operations that do not affect this group', () => {
    const result = buildGroupSettlementOperationActivity({
      settlements: [settlement({ id: 's-other', operationId: 'op-other', amount: 5, groupId: otherGroupId })],
      cancellations: [cancellation({ id: 't-other', operationId: 'op-other', groupId: otherGroupId })],
      operations: [operation({ operationId: 'op-other', requestedPaymentAmount: 5, currency: 'USD' })],
      groupId,
      currentUserId,
    });

    expect(result.operations).toHaveLength(0);
  });

  it('maps receipt cancellations into group-local cleared-balance details', () => {
    const result = buildGroupSettlementOperationActivity({
      settlements: [],
      cancellations: [
        {
          id: 'c-local',
          operationId: 'op-full',
          groupId,
          amount: 8,
          currency: 'USD',
          createdAt: t0,
        },
        {
          id: 'c-other',
          operationId: 'op-full',
          groupId: otherGroupId,
          amount: 3,
          currency: 'USD',
          createdAt: t0,
        },
      ],
      operations: [operation({ operationId: 'op-full', requestedPaymentAmount: 12, currency: 'USD' })],
      groupId,
      currentUserId,
    });

    expect(result.operations).toHaveLength(1);
    expect(result.operations[0].operationId).toBe('op-full');
    // Cash counted once: no cash recorded in this group, so this group reads
    // as a clearing even though the operation paid cash elsewhere.
    expect(getGroupOperationDisplayKind(result.operations[0], groupId)).toBe('clearing');
    expect(getGroupOperationCashAmount(result.operations[0], groupId)).toBe(0);
    // Only this group's cleared scope is exposed here.
    expect(result.operations[0].cancellations.map(row => row.id)).toEqual(['c-local', 'c-other']);
    expect(getGroupLocalCancellations(result.operations[0], groupId).map(row => row.id)).toEqual(['c-local']);
  });

  it('preserves distinct equal-amount operations newest first', () => {
    const result = buildGroupSettlementOperationActivity({
      settlements: [
        settlement({ id: 's-a', operationId: 'op-a', amount: 10, date: t0, createdAt: t0 }),
        settlement({ id: 's-b', operationId: 'op-b', amount: 10, date: t0 + DAY, createdAt: t0 + DAY }),
      ],
      operations: [
        operation({ operationId: 'op-a', requestedPaymentAmount: 10 }),
        operation({ operationId: 'op-b', requestedPaymentAmount: 10 }),
      ],
      groupId,
      currentUserId,
    });

    expect(result.operations.map(op => op.operationId)).toEqual(['op-b', 'op-a']);
  });
});

describe('canDeleteGroupOperation', () => {

  it('uses group-local metadata for an off-page cash payment and cancellation-only clearing', () => {
    const payment = buildGroupSettlementOperationActivity({
      settlements: [], groupId, currentUserId,
      operations: [operation({ operationId: 'op-cash-off-page', groupId, localCashAmount: 8, localDate: t0, localFromUserId: friendId, localToUserId: currentUserId })],
    }).operations[0];
    expect(getGroupOperationDisplayKind(payment, groupId)).toBe('payment');
    expect(getGroupOperationParticipants(payment, groupId)).toEqual({ fromUserId: friendId, toUserId: currentUserId });

    const clearing = buildGroupSettlementOperationActivity({
      settlements: [], cancellations: [cancellation({ id: 't-clear', operationId: 'op-clear' })], groupId, currentUserId,
      operations: [operation({ operationId: 'op-clear', groupId })],
    }).operations[0];
    expect(getGroupOperationDisplayKind(clearing, groupId)).toBe('clearing');
    expect(getGroupOperationParticipants(clearing, groupId)).toEqual({ fromUserId: friendId, toUserId: currentUserId });
  });

  it('reaches Delete for a cancellation-only operation through the row-carried operation pair', () => {
    // Critical-1: full settlement with direct-scope cash (invisible to the
    // group view) plus a group-scope cancellation. No local cash,
    // or participant metadata — only the cancellation row's settling pair.
    const result = buildGroupSettlementOperationActivity({
      settlements: [],
      cancellations: [
        {
          id: 'c-local',
          operationId: 'op-full',
          groupId,
          amount: 8,
          currency: 'USD',
          createdAt: t0,
          actorUserId: friendId,
          friendUserId: currentUserId,
        },
      ],
      operations: [operation({ operationId: 'op-full', requestedPaymentAmount: 12, currency: 'USD' })],
      groupId,
      currentUserId,
    });

    expect(result.operations).toHaveLength(1);
    expect(getGroupOperationDisplayKind(result.operations[0], groupId)).toBe('clearing');
    expect(getGroupOperationCashAmount(result.operations[0], groupId)).toBe(0);
    expect(getGroupOperationParticipants(result.operations[0], groupId)).toEqual({
      fromUserId: friendId,
      toUserId: currentUserId,
    });
    expect(canDeleteGroupOperation(result.operations[0], groupId, currentUserId)).toBe(true);
    expect(canDeleteGroupOperation(result.operations[0], groupId, friendId)).toBe(true);
    expect(canDeleteGroupOperation(result.operations[0], groupId, outsiderId)).toBe(false);
  });

  it('falls back to the operation-level pair only when the group holds a cancellation row', () => {
    const withCancellation = buildGroupSettlementOperationActivity({
      settlements: [],
      cancellations: [
        {
          id: 'c-nopair',
          operationId: 'op-member',
          groupId,
          amount: 8,
          currency: 'USD',
          createdAt: t0,
        },
      ],
      operations: [operation({ operationId: 'op-member', fromUserId: friendId, toUserId: currentUserId })],
      groupId,
      currentUserId,
    }).operations[0];
    expect(getGroupOperationParticipants(withCancellation, groupId)).toEqual({
      fromUserId: friendId,
      toUserId: currentUserId,
    });
    expect(canDeleteGroupOperation(withCancellation, groupId, currentUserId)).toBe(true);

    // Same operation-level pair but no group-local cancellation row: no
    // participants, so an unrelated group never gains a Delete.
    const gated = getGroupOperationParticipants(
      { ...withCancellation, cancellations: [], reversalCancellations: [] },
      groupId,
    );
    expect(gated).toBeUndefined();
  });
});

describe('getGroupSettlementDeleteRequest', () => {
  it('resolves the authorized participant, currency, and friend name', () => {
    expect(getGroupSettlementDeleteRequest({
      operationId: 'op-1',
      settlements: [settlement({ id: 's-1', operationId: 'op-1', amount: 10, currency: 'EUR' })],
      operations: [operation({ operationId: 'op-1', currency: 'EUR' })],
      groupId,
      currentUserId,
      namesById: new Map([[friendId, 'Avee']]),
    })).toEqual({ operationId: 'op-1', currency: 'EUR', friendId, friendName: 'Avee' });
  });

  it('rejects deleted, unknown, and unauthorized operations', () => {
    const input = {
      operationId: 'op-1',
      settlements: [settlement({ id: 's-1', operationId: 'op-1', amount: 10 })],
      operations: [operation({ operationId: 'op-1', status: 'reversed', currency: 'USD' })],
      groupId,
      currentUserId,
    };
    expect(getGroupSettlementDeleteRequest(input)).toBeUndefined();
    expect(getGroupSettlementDeleteRequest({ ...input, operationId: 'missing' })).toBeUndefined();
    expect(getGroupSettlementDeleteRequest({
      ...input,
      operations: [operation({ operationId: 'op-1', currency: 'USD' })],
      currentUserId: outsiderId,
    })).toBeUndefined();
  });
});

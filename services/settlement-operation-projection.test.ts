import { describe, expect, it } from 'vitest';
import {
  getGroupLocalCashAmount,
  projectSettlementOperations,
  type SettlementOperationStatusRecord,
} from '@/services/settlement-operation-projection';
import type { Settlement, SettlementCancellation } from '@/types/database';

const currentUserId = 'user-a';
const friendId = 'user-b';

const DAY = 86_400_000;
const t0 = Date.parse('2026-08-20T12:00:00.000Z');

function settlement(overrides: Partial<Settlement> & { id: string }): Settlement {
  return {
    operationId: undefined,
    groupId: undefined,
    fromUserId: friendId,
    toUserId: currentUserId,
    amount: 0,
    currency: 'USD',
    date: t0,
    createdAt: t0,
    ...overrides,
  };
}

function cancellation(overrides: Partial<SettlementCancellation> & { id: string; operationId: string }): SettlementCancellation {
  return {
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

describe('projectSettlementOperations', () => {
  it('projects a direct-only payment as one committed operation', () => {
    const result = projectSettlementOperations({
      settlements: [
        settlement({ id: 's-1', operationId: 'op-direct', amount: 15 }),
      ],
      operations: [operation({ operationId: 'op-direct', requestedPaymentAmount: 15, currency: 'USD' })],
    });

    expect(result.operations).toHaveLength(1);
    const [projection] = result.operations;
    expect(projection.operationId).toBe('op-direct');
    expect(projection.status).toBe('committed');
    expect(projection.isDeleted).toBe(false);
    expect(projection.originalCashAmount).toBe(15);
    expect(projection.fromUserId).toBe(friendId);
    expect(projection.toUserId).toBe(currentUserId);
    expect(projection.isZeroPayment).toBe(false);
    expect(projection.cashUnknown).toBe(false);
    expect(projection.allocations.map(row => row.id)).toEqual(['s-1']);
    expect(projection.cancellations).toEqual([]);
    expect(projection.reversalSettlements).toEqual([]);
    expect(projection.originalDate).toBe(t0);
  });

  it('projects a group-only payment as one committed operation', () => {
    const result = projectSettlementOperations({
      settlements: [
        settlement({ id: 's-g1', operationId: 'op-group', groupId: 'group-1', amount: 20 }),
      ],
      operations: [operation({ operationId: 'op-group', requestedPaymentAmount: 20, currency: 'USD' })],
    });

    expect(result.operations).toHaveLength(1);
    const [projection] = result.operations;
    expect(projection.originalCashAmount).toBe(20);
    expect(projection.allocations.map(row => row.id)).toEqual(['s-g1']);
    expect(getGroupLocalCashAmount(projection, 'group-1')).toBe(20);
    expect(getGroupLocalCashAmount(projection, 'group-2')).toBe(0);
    expect(projection.isDeleted).toBe(false);
  });

  it('does not mistake a missing off-page payment for a zero-payment operation', () => {
    const result = projectSettlementOperations({
      settlements: [],
      cancellations: [
        cancellation({ id: 't-off', operationId: 'op-offpage', groupId: 'group-1' }),
      ],
      operations: [operation({ operationId: 'op-offpage', requestedPaymentAmount: 7, currency: 'USD' })],
    });

    expect(result.operations).toHaveLength(1);
    const [projection] = result.operations;
    expect(projection.isZeroPayment).toBe(false);
    expect(projection.cashUnknown).toBe(true);
    expect(projection.hasKnownPayment).toBe(true);
    expect(projection.authoritativeCashTotal).toBe(7);
    expect(projection.originalCashAmount).toBe(0);
  });

  it('treats operation cancellations without metadata or cash rows as unknown cash, not zero-payment', () => {
    const result = projectSettlementOperations({
      settlements: [],
      cancellations: [
        cancellation({ id: 't-nometa', operationId: 'op-nometa', groupId: 'group-1' }),
      ],
      operations: [],
    });

    expect(result.operations).toHaveLength(1);
    const [projection] = result.operations;
    expect(projection.isZeroPayment).toBe(false);
    expect(projection.cashUnknown).toBe(true);
  });

  it('ignores settlement rows without an operation ID', () => {
    const result = projectSettlementOperations({
      settlements: [settlement({ id: 's-orphan', amount: 12 })],
      operations: [],
    });

    expect(result.operations).toEqual([]);
  });

  it('folds compensating reversal rows into an already-reversed operation without counting them as cash', () => {
    const reversedAt = t0 + DAY;
    const result = projectSettlementOperations({
      settlements: [
        settlement({ id: 's-orig', operationId: 'op-reversed', amount: 7, date: t0, createdAt: t0 }),
        settlement({
          id: 's-comp',
          operationId: 'op-reversed',
          amount: 7,
          fromUserId: currentUserId,
          toUserId: friendId,
          date: reversedAt,
          createdAt: reversedAt,
        }),
      ],
      cancellations: [
        cancellation({ id: 't-orig', operationId: 'op-reversed', groupId: 'group-1', createdAt: t0 }),
        cancellation({ id: 't-comp', operationId: 'op-reversed', groupId: 'group-1', isReversal: true, createdAt: reversedAt }),
      ],
      operations: [
        operation({
          operationId: 'op-reversed',
          status: 'reversed',
          requestedPaymentAmount: 7,
          currency: 'USD',
          reversedAt,
        }),
      ],
    });

    expect(result.operations).toHaveLength(1);
    const [projection] = result.operations;
    expect(projection.status).toBe('reversed');
    expect(projection.isDeleted).toBe(true);
    expect(projection.reversedAt).toBe(reversedAt);
    // Original payer/payee, amount, and date are retained.
    expect(projection.originalCashAmount).toBe(7);
    expect(projection.fromUserId).toBe(friendId);
    expect(projection.toUserId).toBe(currentUserId);
    expect(projection.originalDate).toBe(t0);
    expect(projection.allocations.map(row => row.id)).toEqual(['s-orig']);
    expect(projection.reversalSettlements.map(row => row.id)).toEqual(['s-comp']);
    expect(projection.cancellations.map(row => row.id)).toEqual(['t-orig']);
    expect(projection.reversalCancellations.map(row => row.id)).toEqual(['t-comp']);
  });

  it('does not classify a lone compensating row as the original payment with metadata', () => {
    const result = projectSettlementOperations({
      settlements: [settlement({ id: 's-comp', operationId: 'op-reversed', amount: 12, createdAt: 20 })],
      operations: [operation({ operationId: 'op-reversed', status: 'reversed', requestedPaymentAmount: 12, reversedAt: 15, originalDate: 4 })],
    });

    expect(result.operations[0]).toMatchObject({
      allocations: [],
      reversalSettlements: [{ id: 's-comp' }],
      originalDate: 4,
      isDeleted: true,
    });
  });
});

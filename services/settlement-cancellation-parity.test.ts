import { describe, expect, it } from 'vitest';
import { applyCancellationToGroupReadModel, buildGroupDetailReadModel } from '@/services/group-detail-read-model';
import {
  getGroupLocalCancellations,
  operationAffectsGroup,
  projectSettlementOperations,
} from '@/services/settlement-operation-projection';
import type {
  Expense,
  ExpenseSplit,
  Group,
  GroupMember,
  Settlement,
  SettlementCancellation,
  User,
} from '@/types/database';

// Task 7 parity: the decoy fixture (reviewer paid $31 + $10 with even splits,
// one $36 group cash payment friend -> reviewer) plus one
// `{group: decoy, amount: 15.5}` cancellation and NO transfer row must read
// 0/0 for both parties in every balance function. Reversal rows negate.

const currentUserId = 'current-user';
const friendId = 'friend-a';
const otherId = 'other-user';
const groupId = 'group-decoy';

const decoyExpenses: Expense[] = [
  { id: 'dinner', groupId, description: 'Dinner', amount: 31, currency: 'USD', paidBy: currentUserId, date: 1, createdAt: 1, updatedAt: 1 },
  { id: 'taxi', groupId, description: 'Taxi', amount: 10, currency: 'USD', paidBy: currentUserId, date: 2, createdAt: 2, updatedAt: 2 },
];

const decoySplits: ExpenseSplit[] = [
  { id: 'split-dinner-current', expenseId: 'dinner', userId: currentUserId, amount: 15.5, splitType: 'equal' },
  { id: 'split-dinner-friend', expenseId: 'dinner', userId: friendId, amount: 15.5, splitType: 'equal' },
  { id: 'split-taxi-current', expenseId: 'taxi', userId: currentUserId, amount: 5, splitType: 'equal' },
  { id: 'split-taxi-friend', expenseId: 'taxi', userId: friendId, amount: 5, splitType: 'equal' },
];

const decoyCash: Settlement[] = [
  {
    id: 'group-cash',
    groupId,
    fromUserId: friendId,
    toUserId: currentUserId,
    amount: 36,
    currency: 'USD',
    date: 4,
    createdAt: 4,
  },
];

function cancellation(overrides: Partial<SettlementCancellation> & { id: string }): SettlementCancellation {
  return {
    operationId: 'operation-cancellation',
    groupId,
    amount: 15.5,
    currency: 'USD',
    createdAt: 5,
    ...overrides,
  };
}

const decoyCancellation = cancellation({ id: 'cancellation-1' });

const decoyGroup: Group = { id: groupId, name: 'Decoy', createdAt: 1, updatedAt: 1 };
const currentUser: User = { id: currentUserId, name: 'Current', isActive: true, createdAt: 1 };
const friendUser: User = { id: friendId, name: 'Friend', isActive: true, createdAt: 1 };
const otherUser: User = { id: otherId, name: 'Other', isActive: true, createdAt: 1 };
const decoyMembers: GroupMember[] = [
  { id: 'member-current', groupId, userId: currentUserId, role: 'admin', joinedAt: 1 },
  { id: 'member-friend', groupId, userId: friendId, role: 'member', joinedAt: 1 },
];

describe('cancellation operation projection', () => {
  it('groups a cancellation-only operation and marks the group affected', () => {
    const result = projectSettlementOperations({
      settlements: [],
      transfers: [],
      cancellations: [cancellation({ id: 'cancellation-1' })],
      operations: [{
        operationId: 'operation-cancellation',
        status: 'committed',
        createdAt: 5,
        requestedPaymentAmount: 9,
        currency: 'USD',
      }],
    });

    expect(result.operations).toHaveLength(1);
    const [projection] = result.operations;
    expect(projection.cancellations.map(row => row.id)).toEqual(['cancellation-1']);
    expect(projection.reversalCancellations).toEqual([]);
    expect(getGroupLocalCancellations(projection, groupId).map(row => row.id)).toEqual(['cancellation-1']);
    expect(getGroupLocalCancellations(projection, 'other-group')).toEqual([]);
    expect(operationAffectsGroup(projection, groupId)).toBe(true);
    expect(operationAffectsGroup(projection, 'other-group')).toBe(false);
    expect(projection.currency).toBe('USD');
  });

  it('folds compensating cancellation rows into deletion history', () => {
    const result = projectSettlementOperations({
      settlements: [],
      transfers: [],
      cancellations: [
        cancellation({ id: 'cancellation-orig' }),
        cancellation({ id: 'cancellation-rev', isReversal: true, createdAt: 6 }),
      ],
      operations: [{
        operationId: 'operation-cancellation',
        status: 'reversed',
        createdAt: 5,
        reversedAt: 6,
        currency: 'USD',
      }],
    });

    const [projection] = result.operations;
    expect(projection.cancellations.map(row => row.id)).toEqual(['cancellation-orig']);
    expect(projection.reversalCancellations.map(row => row.id)).toEqual(['cancellation-rev']);
    expect(projection.isDeleted).toBe(true);
  });
});

describe('cancellation group cache projection', () => {
  it('appends a receipt cancellation to the cached read model exactly once', () => {
    const model = buildGroupDetailReadModel({
      currentUserId,
      group: decoyGroup,
      expenses: decoyExpenses,
      members: [
        ...decoyMembers,
        { id: 'member-other', groupId, userId: otherId, role: 'member', joinedAt: 1 },
      ],
      users: [currentUser, friendUser, otherUser],
      userFriends: [],
      friendships: [],
      splits: [
        ...decoySplits,
        { id: 'split-other', expenseId: 'taxi', userId: otherId, amount: 0, splitType: 'equal' },
      ],
      settlements: decoyCash,
    });

    const next = applyCancellationToGroupReadModel(model, decoyCancellation);

    expect(next.cancellations).toHaveLength(1);
    expect(applyCancellationToGroupReadModel(next, decoyCancellation)).toBe(next);
  });
});

import { describe, expect, it } from 'vitest';
import type { Expense, ExpenseSplit, Group, GroupMember, Settlement, SettlementScopeTransfer, User } from '@/types/database';
import {
  addExpenseToGroupReadModel,
  applyScopeTransferToGroupReadModel,
  applySettlementToGroupReadModel,
  buildGroupDetailReadModel,
  removeExpenseFromHomeFriends,
  removeExpenseFromGroupReadModel,
} from './group-detail-read-model';

const group: Group = { id: 'group-1', name: 'Trip', createdAt: 1, updatedAt: 1 };
const alex: User = { id: 'user-a', name: 'Alex', isActive: true, createdAt: 1 };
const blair: User = { id: 'user-b', name: 'Blair', isActive: true, createdAt: 1 };
const members: GroupMember[] = [
  { id: 'member-a', groupId: group.id, userId: alex.id, role: 'admin', joinedAt: 1 },
  { id: 'member-b', groupId: group.id, userId: blair.id, role: 'member', joinedAt: 1 },
];

function expense(id = 'expense-1', amount = 30): Expense {
  return {
    id,
    groupId: group.id,
    description: 'Dinner',
    amount,
    currency: 'USD',
    paidBy: alex.id,
    date: 1,
    createdAt: 1,
    updatedAt: 1,
  };
}

function split(id: string, expenseId: string, userId: string, amount: number): ExpenseSplit {
  return { id, expenseId, userId, amount, splitType: 'equal' };
}

function settlement(id: string): Settlement {
  return {
    id,
    groupId: group.id,
    fromUserId: blair.id,
    toUserId: alex.id,
    amount: 15,
    currency: 'USD',
    date: 1,
    createdAt: 1,
  };
}

function readModel() {
  return buildGroupDetailReadModel({
    currentUserId: alex.id,
    group,
    expenses: [expense()],
    members,
    users: [alex, blair],
    userFriends: [],
    friendships: [],
    splits: [split('split-a', 'expense-1', alex.id, 15), split('split-b', 'expense-1', blair.id, 15)],
    settlements: [],
  });
}

describe('group detail read model', () => {
  it('materializes each expense with its payer and resolved splits', () => {
    const model = readModel();

    expect(model.expenses[0].paidByUser?.name).toBe('Alex');
    expect(model.expenses[0].splits).toMatchObject([
      { userId: alex.id, user: { name: 'Alex' } },
      { userId: blair.id, user: { name: 'Blair' } },
    ]);
  });

  it('adds an expense without caller-side joins', () => {
    const model = readModel();
    const next = addExpenseToGroupReadModel(model, expense('expense-2', 20), [
      split('split-c', 'expense-2', alex.id, 10),
      split('split-d', 'expense-2', blair.id, 10),
    ]);

    expect(next.expenses.map(item => item.id)).toEqual(['expense-2', 'expense-1']);
    expect(next.expenses[0].splits[1].user?.name).toBe('Blair');
  });

  it('applies a settlement exactly once', () => {
    const next = applySettlementToGroupReadModel(readModel(), settlement('settlement-1'));

    expect(next.settlements).toHaveLength(1);
    expect(applySettlementToGroupReadModel(next, settlement('settlement-1'))).toBe(next);
  });

  it('applies a scope transfer exactly once', () => {
    const transfer: SettlementScopeTransfer = {
      id: 'transfer-1',
      operationId: 'operation-1',
      groupId: group.id,
      fromUserId: blair.id,
      toUserId: alex.id,
      currency: 'USD',
      signedGroupBalanceDelta: 15,
      createdAt: 1,
    };
    const next = applyScopeTransferToGroupReadModel(readModel(), transfer);

    expect(next.scopeTransfers).toEqual([transfer]);
    expect(applyScopeTransferToGroupReadModel(next, transfer)).toBe(next);
  });

  it('removes an expense', () => {
    const next = removeExpenseFromGroupReadModel(readModel(), 'expense-1');

    expect(next.expenses).toEqual([]);
  });

  it.each([true, false])('projects deleting an expense out of the home friend summary when the payer shares the cost: %s', payerSharesCost => {
    const next = removeExpenseFromHomeFriends(
      [{ ...blair, balance: 15, recentExpenses: [expense()] }],
      expense(),
      payerSharesCost
        ? [split('split-a', 'expense-1', alex.id, 15), split('split-b', 'expense-1', blair.id, 15)]
        : [split('split-b', 'expense-1', blair.id, 15)],
      alex.id,
    );

    expect(next).toEqual([{ ...blair, balance: 0, recentExpenses: [] }]);
  });

  it('carries additive operation status without changing existing response fields', () => {
    const model = buildGroupDetailReadModel({
      currentUserId: alex.id,
      group,
      expenses: [expense()],
      members,
      users: [alex, blair],
      userFriends: [],
      friendships: [],
      splits: [split('split-a', 'expense-1', alex.id, 15), split('split-b', 'expense-1', blair.id, 15)],
      settlements: [settlement('settlement-1')],
      settlementOperations: [
        { operationId: 'operation-1', status: 'reversed', createdAt: 1, reversedAt: 2, currency: 'USD' },
      ],
    });

    // Group-visible facts only: identity, lifecycle status, dates. Never a
    // cross-scope cash total (no requestedPaymentAmount in group responses).
    expect(model.settlementOperations).toEqual([
      { operationId: 'operation-1', status: 'reversed', createdAt: 1, reversedAt: 2, currency: 'USD' },
    ]);
    expect(model.settlements).toHaveLength(1);
    expect(model.expenses).toHaveLength(1);
  });
});

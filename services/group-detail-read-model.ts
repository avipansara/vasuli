import type { Expense, ExpenseSplit, Group, GroupMember, Settlement, SettlementCancellation, SettlementScopeTransfer, User } from '@/types/database';
import type { Friendship } from './friendship-service';
import type { SettlementOperationStatusRecord } from './settlement-operation-projection';
import { normalizeBalance } from '@/utils/currency';

export type FriendshipStatus = 'none' | 'pending_sent' | 'pending_received' | 'accepted';

export interface GroupExpenseSplitView extends ExpenseSplit {
  user?: User;
}

export interface GroupExpenseView extends Expense {
  paidByUser?: User;
  splits: GroupExpenseSplitView[];
}

export interface GroupMemberView extends GroupMember {
  user?: User;
}

export interface GroupDetailReadModel {
  group: Group;
  expenses: GroupExpenseView[];
  members: GroupMemberView[];
  availableUsers: User[];
  friendshipStatus: Map<string, FriendshipStatus>;
  settlements: Settlement[];
  scopeTransfers: SettlementScopeTransfer[];
  cancellations: SettlementCancellation[];
  // ADR-0001: additive operation lifecycle metadata for the one-activity
  // Group view. Group responses expose group-visible facts only (identity,
  // status, dates, currency) — never a cross-scope cash total. Full
  // confirmation amounts load only through the authorized participant read
  // (group-detail settlement mutation). Absent until the read RPC exposes
  // status; the Group operation view falls back to explicit local reversal
  // links and never to rendered text.
  settlementOperations?: SettlementOperationStatusRecord[];
}

export type GroupDetailReadModelInput = {
  currentUserId: string;
  group: Group;
  expenses: Expense[];
  members: GroupMember[];
  users: User[];
  userFriends: User[];
  friendships: Friendship[];
  splits: ExpenseSplit[];
  settlements: Settlement[];
  scopeTransfers?: SettlementScopeTransfer[];
  cancellations?: SettlementCancellation[];
  settlementOperations?: SettlementOperationStatusRecord[];
};

export function buildFriendshipStatus(
  currentUserId: string,
  friendships: Friendship[],
): Map<string, FriendshipStatus> {
  const statusMap = new Map<string, FriendshipStatus>();

  for (const friendship of friendships) {
    const otherId = friendship.userId === currentUserId ? friendship.friendId : friendship.userId;

    if (friendship.status === 'accepted') {
      statusMap.set(otherId, 'accepted');
    } else if (friendship.status === 'pending') {
      statusMap.set(otherId, friendship.userId === currentUserId ? 'pending_sent' : 'pending_received');
    }
  }

  return statusMap;
}

function createExpenseView(
  expense: Expense,
  splits: ExpenseSplit[],
  usersById: Map<string, User>,
): GroupExpenseView {
  return {
    ...expense,
    paidByUser: usersById.get(expense.paidBy),
    splits: splits.map(split => ({
      ...split,
      user: usersById.get(split.userId),
    })),
  };
}

export function buildGroupDetailReadModel(input: GroupDetailReadModelInput): GroupDetailReadModel {
  const usersById = new Map(input.users.map(user => [user.id, user]));
  const splitsByExpenseId = new Map<string, ExpenseSplit[]>();

  for (const split of input.splits) {
    const expenseSplits = splitsByExpenseId.get(split.expenseId) ?? [];
    expenseSplits.push(split);
    splitsByExpenseId.set(split.expenseId, expenseSplits);
  }

  const memberIds = new Set(input.members.map(member => member.userId));

  return {
    group: input.group,
    expenses: input.expenses.map(expense => createExpenseView(expense, splitsByExpenseId.get(expense.id) ?? [], usersById)),
    members: input.members.map(member => ({ ...member, user: usersById.get(member.userId) })),
    availableUsers: input.userFriends.filter(user => !memberIds.has(user.id)),
    friendshipStatus: buildFriendshipStatus(input.currentUserId, input.friendships),
    settlements: input.settlements,
    scopeTransfers: input.scopeTransfers ?? [],
    cancellations: input.cancellations ?? [],
    ...(input.settlementOperations ? { settlementOperations: input.settlementOperations } : {}),
  };
}

export function addExpenseToGroupReadModel(
  model: GroupDetailReadModel,
  expense: Expense,
  splits: ExpenseSplit[],
): GroupDetailReadModel {
  const usersById = new Map(model.members.flatMap(member => member.user ? [[member.user.id, member.user] as const] : []));
  return {
    ...model,
    expenses: [
      createExpenseView(expense, splits, usersById),
      ...model.expenses.filter(existing => existing.id !== expense.id),
    ],
  };
}

export function applySettlementToGroupReadModel(
  model: GroupDetailReadModel,
  settlement: Settlement,
): GroupDetailReadModel {
  if (model.settlements.some(existing => existing.id === settlement.id)) return model;
  return { ...model, settlements: [...model.settlements, settlement] };
}

export function applyScopeTransferToGroupReadModel(
  model: GroupDetailReadModel,
  transfer: SettlementScopeTransfer,
): GroupDetailReadModel {
  if (model.scopeTransfers.some(existing => existing.id === transfer.id)) return model;
  return { ...model, scopeTransfers: [...model.scopeTransfers, transfer] };
}

export function applyCancellationToGroupReadModel(
  model: GroupDetailReadModel,
  cancellation: SettlementCancellation,
): GroupDetailReadModel {
  if (model.cancellations.some(existing => existing.id === cancellation.id)) return model;
  return { ...model, cancellations: [...model.cancellations, cancellation] };
}

export function removeExpenseFromGroupReadModel(
  model: GroupDetailReadModel,
  expenseId: string,
): GroupDetailReadModel {
  return { ...model, expenses: model.expenses.filter(expense => expense.id !== expenseId) };
}

export type GroupHomeFriendView = Pick<User, 'id'> & {
  balance: number;
  recentExpenses?: Expense[];
};

export function removeExpenseFromHomeFriends<T extends GroupHomeFriendView>(
  current: T[] | undefined,
  expense: Expense,
  splits: ExpenseSplit[],
  currentUserId: string,
): T[] | undefined {
  if (!current) return current;

  const currentUserSplit = splits.find(split => split.userId === currentUserId);
  return current.map(friend => {
    const friendSplit = splits.find(split => split.userId === friend.id);
    const balanceDelta = expense.paidBy === currentUserId
      ? -(friendSplit?.amount ?? 0)
      : expense.paidBy === friend.id ? (currentUserSplit?.amount ?? 0) : 0;
    if (balanceDelta === 0) return friend;

    const nextBalance = friend.balance + balanceDelta;
    return {
      ...friend,
      balance: normalizeBalance(nextBalance),
      recentExpenses: friend.recentExpenses?.filter(item => item.id !== expense.id),
    };
  });
}

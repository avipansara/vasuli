import { ActivityType, type Expense, type SettlementCancellation, type SettlementScopeTransfer, type User } from '@/types/database';
import type {
  SettlementOperationProjection,
  SettlementOperationStatusRecord,
} from './settlement-operation-projection';

export interface FriendWithBalance extends User {
  balance: number;
}

export interface FriendExpenseWithSplit extends Expense {
  yourShare: number;
  friendShare: number;
  paidByName: string;
  groupName?: string;
}

export type FriendSettlementDirection = 'you_paid_friend' | 'friend_paid_you';

export type FriendGroupBalanceSummary = {
  groupId: string;
  groupName: string;
  currency: string;
  amount: number;
  direction: 'you_owe' | 'you_are_owed' | 'settled';
  lastActivityAt?: number;
};

export type FriendActivityItem =
  | {
    id: string;
    type: 'expense';
    date: number;
    expense: FriendExpenseWithSplit;
  }
  | {
    id: string;
    type: 'group_expense';
    date: number;
    expense: FriendExpenseWithSplit;
  }
  | {
    id: string;
    type: 'settlement';
    date: number;
    settlementId: string;
    operationId?: string;
    backfilledTransferId?: string;
    createdAt?: number;
    amount: number;
    currency: string;
    direction: FriendSettlementDirection;
    groupId?: string;
    groupName?: string;
    notes?: string;
  }
  | {
    id: string;
    type: 'expense_activity';
    date: number;
    activityId: string;
    activityType: ActivityType.EXPENSE_UPDATED | ActivityType.EXPENSE_DELETED;
    targetId: string;
    description: string;
    amount?: number;
    userId: string;
    userName?: string;
    groupId?: string;
    groupName?: string;
    isDeleted: boolean;
    isUpdated: boolean;
  }
  | {
    id: string;
    type: 'scope_transfer';
    date: number;
    transferId: string;
    operationId: string;
    groupId: string;
    groupName?: string;
    amount: number;
    currency: string;
    fromUserId: string;
    toUserId: string;
    direction: FriendSettlementDirection;
    isReversal?: boolean;
    notes?: string;
  }
  | {
    // ADR-0001: one settlement operation renders as one Friend activity.
    // The projection carries the grouped cash/adjustment records; balance
    // math still consumes the original plus compensating rows exactly as
    // today.
    id: string;
    type: 'settlement_operation';
    date: number;
    operationId: string;
    direction?: FriendSettlementDirection;
    projection: SettlementOperationProjection;
    groupNames?: Record<string, string>;
  };

export type FriendSettlementOperationItem = Extract<FriendActivityItem, { type: 'settlement_operation' }>;

export type FriendRelationshipTotal = {
  currency: string;
  amount: number;
  direction: 'you_owe' | 'you_are_owed' | 'settled';
};

export type FriendRelationshipProjection = {
  directBalance: number;
  directCurrency?: string;
  groupBalances: FriendGroupBalanceSummary[];
  activity: FriendActivityItem[];
  totalsByCurrency: FriendRelationshipTotal[];
  settleableTotal?: FriendRelationshipTotal;
  zeroNetCurrency?: string;
};

export interface FriendDetailData {
  friend: FriendWithBalance;
  expenses: FriendExpenseWithSplit[];
  activity: FriendActivityItem[];
  groupBalances?: FriendGroupBalanceSummary[];
  scopeTransfers?: SettlementScopeTransfer[];
  cancellations?: SettlementCancellation[];
  // Authoritative per-operation status for the settlement-operation
  // projection. Absent until the read model exposes it; the Friend
  // operation view falls back to explicit reversal links (see
  // friend-settlement-operation-view.ts) and never to rendered text.
  settlementOperations?: SettlementOperationStatusRecord[];
  relationship: FriendRelationshipProjection;
}

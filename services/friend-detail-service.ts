import { ActivityType, type Expense, type ExpenseActivityChange, type SettlementCancellation, type User } from '@/types/database';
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
    /** What an edit changed, when it was recorded. */
    changes?: ExpenseActivityChange[];
  }
  | {
    id: string;
    type: 'settlement_operation';
    date: number;
    operationId: string;
    direction?: FriendSettlementDirection;
    projection: SettlementOperationProjection;
    groupNames?: Record<string, string>;
  };

export type FriendSettlementOperationItem = Extract<FriendActivityItem, { type: 'settlement_operation' }>;

/**
 * What the Friend detail timeline renders. The read model emits one raw
 * `settlement` item per payment row; `buildFriendSettlementOperationActivity`
 * folds them into one `settlement_operation` item per operation, so no raw
 * `settlement` item reaches the screen.
 */
export type FriendTimelineItem = Exclude<FriendActivityItem, { type: 'settlement' }>;

export type FriendRelationshipTotal = {
  currency: string;
  amount: number;
  direction: 'you_owe' | 'you_are_owed' | 'settled';
};

export type FriendCurrencyAmount = { currency: string; amount: number };

export type FriendRelationshipProjection = {
  directBalance: number;
  directCurrency?: string;
  /**
   * Direct (non-group) balance per outstanding currency. Older servers omit
   * it; `directBalance`/`directCurrency` cover only a single-currency pair.
   */
  directBalances?: FriendCurrencyAmount[];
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
  cancellations?: SettlementCancellation[];
  // Authoritative per-operation status for the settlement-operation
  // projection. Absent until the read model exposes it; the Friend
  // operation view falls back to explicit reversal links (see
  // friend-settlement-operation-view.ts) and never to rendered text.
  settlementOperations?: SettlementOperationStatusRecord[];
  relationship: FriendRelationshipProjection;
}

export interface User {
  id: string;
  name: string;
  email?: string;
  phone?: string;
  avatar?: string;
  pushToken?: string;
  isActive: boolean;
  createdAt: number;
}

export interface Group {
  id: string;
  name: string;
  description?: string;
  imageUrl?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
  deletedBy?: string;
}

export interface GroupMember {
  id: string;
  groupId: string;
  userId: string;
  role: 'admin' | 'member';
  joinedAt: number;
}

export interface Expense {
  id: string;
  groupId?: string;
  description: string;
  amount: number;
  currency: string;
  paidBy: string;
  createdBy?: string;
  category?: string;
  date: number;
  imageUrl?: string;
  notes?: string;
  createdAt: number;
  updatedAt: number;
  deletedAt?: number;
  deletedBy?: string;
  /** Rule that created this expense, when it is a posted recurring occurrence. */
  recurringRuleId?: string;
  /** Local due date stored by the recurring rule, independent of createdAt. */
  scheduledFor?: string;
  /** Effective calendar date for a recurring occurrence, including an intentional historical date edit. */
  effectiveDate?: string;
}

export type RecurringExpenseCadence = 'weekly' | 'monthly';
export type RecurringExpenseStatus = 'active' | 'paused' | 'stopped' | 'ended';
export type RecurringExpenseScope = 'group' | 'friends';
export type RecurringExpenseSplitMethod = 'equal' | 'unequal' | 'percentage' | 'shares';
export type ExpenseSplitType = 'equal' | 'exact' | 'percentage';

export interface RecurringExpenseParticipant {
  userId: string;
  shareAmount: number;
  percentage?: number;
}

/** Readable schedule data returned by the authenticated recurring rule RPCs. */
export interface RecurringExpenseRule {
  id: string;
  /** Null for a shared participant; the owner identity is not needed to read a rule. */
  ownerId?: string;
  scopeType: RecurringExpenseScope;
  groupId?: string;
  description: string;
  amount: number;
  currency: string;
  paidBy: string;
  splitMethod: RecurringExpenseSplitMethod;
  splitType: ExpenseSplitType;
  cadence: RecurringExpenseCadence;
  anchorDay: number;
  timeZone: string;
  firstDueOn: string;
  nextDueOn?: string;
  lastDueOn?: string;
  status: RecurringExpenseStatus;
  pausedReason?: string;
  /** Operator/posting diagnostic returned only by a separate owner-RLS read. */
  lastError?: string;
  lastErrorAt?: number;
  createdAt: number;
  updatedAt: number;
  participants: RecurringExpenseParticipant[];
}

export type RecurringExpenseRuleInput = Omit<RecurringExpenseRule,
  'id' | 'ownerId' | 'nextDueOn' | 'status' | 'pausedReason' | 'createdAt' | 'updatedAt'>;

export interface RecurringExpenseRuleCommandResult {
  ruleId: string;
  status?: RecurringExpenseStatus;
  nextDueOn?: string;
  appliesFrom?: string;
  expenseId?: string;
  action?: 'post' | 'skip';
  materialChange?: boolean;
  duplicateWarning?: boolean;
  existingRuleId?: string;
  alreadyReviewed?: boolean;
  staleExpectedDate?: boolean;
  lastPostedDueOn?: string;
  stoppedAfterDueOn?: string;
  reason?: string;
  reviewed?: string | null;
  reviewOutcome?: 'reviewed' | 'already_reviewed' | 'needs_repair' | 'stale';
}

export interface ExpenseSplit {
  id: string;
  expenseId: string;
  userId: string;
  amount: number;
  splitType: 'equal' | 'exact' | 'percentage';
  percentage?: number;
}

export interface Settlement {
  id: string;
  operationId?: string;
  groupId?: string;
  fromUserId: string;
  toUserId: string;
  amount: number;
  currency: string;
  date: number;
  notes?: string;
  createdAt: number;
}

export interface SettlementCancellation {
  id: string;
  operationId: string;
  groupId: string;
  amount: number;
  /** Immutable effect on the operation actor's group balance, when available. */
  signedGroupBalanceDelta?: number;
  currency: string;
  note?: string;
  isReversal?: boolean;
  createdAt: number;
  /**
   * Settling pair attribution from the parent operation (exposed by the
   * `get_friend_cancellations` / `get_group_cancellations` read RPCs).
   * Cancellations still name the cleared scope and amount only — these
   * columns let client resolvers scope nets to the operation pair for
   * cancellation-only operations with no sibling rows or metadata.
   */
  actorUserId?: string;
  friendUserId?: string;
}

export interface Balance {
  userId: string;
  groupId: string;
  balance: number;
}

export type SplitType = 'equal' | 'exact' | 'percentage';

export interface ExpenseWithDetails extends Expense {
  paidByUser?: User;
  splits?: (ExpenseSplit & { user?: User })[];
  group?: Group;
}

export interface GroupWithMembers extends Group {
  members?: (GroupMember & { user?: User })[];
  totalExpenses?: number;
  yourBalance?: number;
}

export interface Invitation {
  id: string;
  inviterId: string;
  inviteeEmail: string;
  inviteePhone?: string;
  inviteeName?: string;
  status: 'pending' | 'accepted' | 'declined' | 'expired';
  createdAt: number;
  expiresAt: number;
}

export enum ActivityType {
  EXPENSE_CREATED = 'expense_created',
  EXPENSE_UPDATED = 'expense_updated',
  EXPENSE_DELETED = 'expense_deleted',
  SETTLEMENT_CREATED = 'settlement_created',
  SETTLEMENT_UPDATED = 'settlement_updated',
  SETTLEMENT_DELETED = 'settlement_deleted',
  GROUP_CREATED = 'group_created',
  GROUP_UPDATED = 'group_updated',
  MEMBER_ADDED = 'member_added',
  MEMBER_REMOVED = 'member_removed',
}

export interface Activity {
  id: string;
  type: ActivityType;
  userId: string;           // Who performed the action
  userName?: string;        // Cached user name for display
  targetId: string;         // ID of the expense/settlement/group
  groupId?: string;         // Associated group (if applicable)
  groupName?: string;       // Cached group name for display
  description: string;      // Human-readable description
  amount?: number;          // For expense/settlement amounts
  metadata?: string;        // Additional data (JSON string)
  createdAt: number;        // Timestamp
  /** Current expense facts for expense activities, relative to the viewer. */
  expenseDetails?: ActivityExpenseDetails;
}

/** The viewer's side of an expense referenced by an Activity row. */
export interface ActivityExpenseDetails {
  paidBy: string;
  payerName?: string;
  totalAmount: number;
  currency: string;
  category?: string;
  hasReceipt: boolean;
  hasNotes: boolean;
  /** People who share the cost. */
  splitCount: number;
  /** Up to three names of the other people on the expense (splits and payer). */
  otherParticipantNames: string[];
  /** User ids of `otherParticipantNames`, in the same order. Empty when the server predates the column. */
  otherParticipantIds: string[];
  otherParticipantCount: number;
  /** Positive when the viewer lent money, negative when the viewer owes. */
  viewerNet: number;
  viewerInvolved: boolean;
  isDeleted: boolean;
}

/** One field an expense edit changed, stored in `expense_updated` metadata. */
export type ExpenseActivityChange =
  | { field: 'amount'; from: number; to: number }
  | { field: 'description'; from: string; to: string }
  | { field: 'payer' }
  | { field: 'date' }
  | { field: 'split' };

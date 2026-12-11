import type { ExpenseActivityChange } from '@/types/database';
import {
  CENT,
  describeChanges,
  describeMeta,
  type ActivityCardHeadline,
  type ActivityCardMeta,
  netExpenseMoney,
  settlementCashMoney,
  stripActivityPrefix,
  type ActivityCardMoney,
} from '@/utils/activity-card-view';
import { getFirstName } from '@/utils/validation';

type FormatCurrency = (amount: number, currencyCode?: string) => string;

type GroupExpenseInput = {
  description: string;
  amount: number;
  currency: string;
  paidBy: string;
  paidByUser?: { name: string };
  splits: { userId: string; amount: number; user?: { name: string } }[];
  imageUrl?: string;
  notes?: string;
  recurringRuleId?: string;
};

export type GroupExpenseActivityView = {
  meta: string;
  money: ActivityCardMoney;
  isAutomatic: boolean;
  hasReceipt: boolean;
  hasNotes: boolean;
  accessibilityLabel: string;
};

/**
 * What a group expense means for the viewer: "You paid · split 4 ways" with
 * "you lent $90.00" of the total, "you owe $15.00", or "not involved".
 */
export function buildGroupExpenseActivityView(
  expense: GroupExpenseInput,
  { currentUserId, formatCurrency, dateLabel }: { currentUserId: string; formatCurrency: FormatCurrency; dateLabel: string },
): GroupExpenseActivityView {
  const paidByYou = expense.paidBy === currentUserId;
  const payer = paidByYou ? 'You' : getFirstName(expense.paidByUser?.name || 'Someone');
  const ownSplit = expense.splits.find(split => split.userId === currentUserId);
  const involved = paidByYou || !!ownSplit;
  const net = (paidByYou ? expense.amount : 0) - (ownSplit?.amount ?? 0);
  const total = formatCurrency(expense.amount, expense.currency);

  const splitCount = expense.splits.length;
  let split = '';
  if (splitCount > 1) {
    split = ` · split ${splitCount} ways`;
  } else if (splitCount === 1) {
    const only = expense.splits[0];
    const forWhom = only.userId === currentUserId ? 'you' : getFirstName(only.user?.name || 'someone');
    split = ` · for ${forWhom}`;
  }
  const meta = `${payer} paid${split}`;

  const money = netExpenseMoney(
    net,
    total,
    amount => formatCurrency(amount, expense.currency),
    involved ? { label: 'no balance', tone: 'neutral' } : { label: 'not involved', tone: 'muted' },
  );

  const isAutomatic = !!expense.recurringRuleId;
  const hasReceipt = !!expense.imageUrl;
  const hasNotes = !!expense.notes?.trim();
  const accessibilityLabel = [
    expense.description,
    isAutomatic ? 'recurring' : null,
    meta,
    dateLabel,
    money.label ? `${money.label} ${money.amount}` : money.amount,
    money.total ?? null,
    hasReceipt ? 'has receipt' : null,
    hasNotes ? 'has notes' : null,
  ].filter(Boolean).join(', ');

  return { meta, money, isAutomatic, hasReceipt, hasNotes, accessibilityLabel };
}

export type GroupSettlementActivityView = {
  title: string;
  meta: string;
  money?: ActivityCardMoney;
  accessibilityLabel: string;
};

/**
 * A group payment or balance clearing. A payment leads with the cash recorded
 * in this group; a clearing has no payment and never uses "paid" wording.
 */
export function buildGroupSettlementActivityView(input: {
  isPayment: boolean;
  isDeleted: boolean;
  /** Cash recorded in this group; 0 when none. */
  cash: number;
  currency: string;
  payerName: string;
  payeeName: string;
  isPayerYou: boolean;
  isPayeeYou: boolean;
  /** Balances this operation cleared in this group without cash. */
  clearedCount: number;
  dateLabel: string;
  formatCurrency: FormatCurrency;
}): GroupSettlementActivityView {
  const payer = getFirstName(input.payerName);
  const payee = getFirstName(input.payeeName);

  if (!input.isPayment) {
    const who = input.isPayerYou ? `You and ${payee}` : input.isPayeeYou ? `${payer} and you` : `${payer} and ${payee}`;
    const meta = input.isDeleted ? 'Clearing removed' : `${who} · no payment in this group`;
    return {
      title: 'Group balance cleared',
      meta,
      accessibilityLabel: ['Group balance cleared', meta, input.dateLabel, input.isDeleted ? 'Deleted' : null].filter(Boolean).join(', '),
    };
  }

  const title = input.isPayerYou ? `You paid ${payee}` : input.isPayeeYou ? `${payer} paid you` : `${payer} paid ${payee}`;
  const meta = input.isDeleted
    ? 'Payment removed'
    : input.clearedCount > 0
      ? 'Payment · balance also cleared'
      : 'Payment';
  const cash = input.cash > CENT ? input.formatCurrency(input.cash, input.currency) : null;

  const money = cash
    ? settlementCashMoney(
      cash,
      { isDeleted: input.isDeleted, role: input.isPayeeYou ? 'payee' : input.isPayerYou ? 'payer' : 'other' },
      { label: 'not involved', tone: 'muted' },
    )
    : undefined;

  return {
    title,
    meta,
    money,
    accessibilityLabel: [
      title,
      meta,
      input.dateLabel,
      money ? (money.label ? `${money.label} ${money.amount}` : money.amount) : null,
      input.isDeleted ? 'Deleted' : null,
    ].filter(Boolean).join(', '),
  };
}

export type MonthHeader = { type: 'month'; key: string; label: string };

/**
 * Inserts a month heading ("December 2026") before the first item of each
 * month. Items must already be sorted newest first.
 */
export function withMonthHeaders<T extends { date: number }>(items: T[], locale = 'en-US'): (T | MonthHeader)[] {
  const result: (T | MonthHeader)[] = [];
  let lastKey = '';
  for (const item of items) {
    const date = new Date(item.date);
    const key = Number.isNaN(date.getTime()) ? 'unknown' : `${date.getFullYear()}-${date.getMonth()}`;
    if (key !== lastKey) {
      const label = key === 'unknown'
        ? 'Earlier'
        : new Intl.DateTimeFormat(locale, { month: 'long', year: 'numeric' }).format(date);
      result.push({ type: 'month', key: `month:${key}`, label });
      lastKey = key;
    }
    result.push(item);
  }
  return result;
}

type FriendExpenseInput = {
  description: string;
  amount: number;
  currency: string;
  paidBy: string;
  paidByName: string;
  /** The viewer's share of the expense. */
  yourShare: number;
  /** This friend's share of the expense. */
  friendShare: number;
  groupId?: string;
  groupName?: string;
  imageUrl?: string;
  notes?: string;
  recurringRuleId?: string;
};

export type FriendExpenseActivityView = GroupExpenseActivityView & {
  context?: { label: string; isGroup: boolean };
};

/**
 * An expense on a friend page, as it stands between the viewer and this
 * friend. A group expense only counts the part between the two of you.
 */
export function buildFriendExpenseActivityView(
  expense: FriendExpenseInput,
  { currentUserId, friendName, formatCurrency, dateLabel }: {
    currentUserId: string;
    friendName: string;
    formatCurrency: FormatCurrency;
    dateLabel: string;
  },
): FriendExpenseActivityView {
  const paidByYou = expense.paidBy === currentUserId;
  const paidByFriend = !paidByYou && expense.paidByName === friendName;
  const total = formatCurrency(expense.amount, expense.currency);
  const meta = `${paidByYou ? 'You' : getFirstName(expense.paidByName || 'Someone')} paid`;

  // Direct expenses are always between the two of you; in a group, only the
  // share one of you paid for the other counts.
  let net = 0;
  if (paidByYou) net = expense.friendShare;
  else if (paidByFriend || !expense.groupId) net = -expense.yourShare;

  const money = netExpenseMoney(net, total, amount => formatCurrency(amount, expense.currency), { label: 'no balance', tone: 'muted' });

  const context = expense.groupId ? { label: expense.groupName || 'Group', isGroup: true } : undefined;
  const isAutomatic = !!expense.recurringRuleId;
  const hasReceipt = !!expense.imageUrl;
  const hasNotes = !!expense.notes?.trim();
  const accessibilityLabel = [
    expense.description,
    isAutomatic ? 'recurring' : null,
    context ? `in ${context.label}` : null,
    meta,
    dateLabel,
    `${money.label} ${money.amount}`,
    money.total ?? null,
    hasReceipt ? 'has receipt' : null,
    hasNotes ? 'has notes' : null,
  ].filter(Boolean).join(', ');

  return { meta, money, context, isAutomatic, hasReceipt, hasNotes, accessibilityLabel };
}

/**
 * A payment or clearing on a friend page. The direction may be unknown, in
 * which case the title stays neutral rather than guessing who paid.
 */
export function buildFriendSettlementActivityView(input: {
  isPayment: boolean;
  isDeleted: boolean;
  direction?: 'you_paid_friend' | 'friend_paid_you';
  cash: number;
  currency: string;
  friendName: string;
  /** Group balances this operation cleared without cash. */
  clearedCount: number;
  dateLabel: string;
  formatCurrency: FormatCurrency;
}): GroupSettlementActivityView {
  const friend = getFirstName(input.friendName);

  if (!input.isPayment) {
    const title = `Balances cleared with ${friend}`;
    const meta = input.isDeleted ? 'Clearing removed' : 'No payment was made';
    return {
      title,
      meta,
      accessibilityLabel: [title, meta, input.dateLabel, input.isDeleted ? 'Deleted' : null].filter(Boolean).join(', '),
    };
  }

  const title = input.direction === 'you_paid_friend'
    ? `You paid ${friend}`
    : input.direction === 'friend_paid_you'
      ? `${friend} paid you`
      : `Settlement with ${friend}`;
  const meta = input.isDeleted
    ? 'Payment removed'
    : input.clearedCount > 0
      ? 'Payment · balances also cleared'
      : 'Payment';
  const cash = input.cash > CENT ? input.formatCurrency(input.cash, input.currency) : null;

  const role = input.direction === 'friend_paid_you' ? 'payee' : input.direction === 'you_paid_friend' ? 'payer' : 'other';
  const money = cash
    ? settlementCashMoney(cash, { isDeleted: input.isDeleted, role }, { tone: 'neutral' })
    : undefined;

  return {
    title,
    meta,
    money,
    accessibilityLabel: [
      title,
      meta,
      input.dateLabel,
      money ? (money.label ? `${money.label} ${money.amount}` : money.amount) : null,
      input.isDeleted ? 'Deleted' : null,
    ].filter(Boolean).join(', '),
  };
}

/** "Priya edited Dinner" / "You deleted Dinner" events about an expense. */
export function buildExpenseEventActivityView(input: {
  description: string;
  isDeleted: boolean;
  actorIsYou: boolean;
  actorName: string;
  amount?: number;
  groupId?: string;
  groupName?: string;
  /** What an edit changed, when it was recorded. */
  changes?: ExpenseActivityChange[];
  dateLabel: string;
  formatCurrency: FormatCurrency;
}): {
  title: string;
  headline: ActivityCardHeadline;
  meta?: ActivityCardMeta;
  money?: ActivityCardMoney;
  context?: { label: string; isGroup: boolean };
  accessibilityLabel: string;
} {
  const title = stripActivityPrefix(input.description);
  const changes = input.changes ?? [];
  const renamedOnly = changes.length === 1 && changes[0].field === 'description';
  const headline = {
    actor: input.actorIsYou ? 'You' : getFirstName(input.actorName),
    verb: input.isDeleted ? 'deleted' : renamedOnly ? 'renamed' : 'edited',
    subject: title,
  };
  // This feed has no payer for the expense, so a payer change reads "Changed who paid".
  const meta: ActivityCardMeta | undefined = input.isDeleted
    ? { kind: 'text', text: 'Removed from balances' }
    : describeChanges(changes, amount => input.formatCurrency(amount), undefined);
  const money: ActivityCardMoney | undefined = input.amount === undefined
    ? undefined
    : {
      amount: input.formatCurrency(input.amount),
      tone: input.isDeleted ? 'muted' : 'neutral',
      strikethrough: input.isDeleted,
    };
  const context = input.groupId ? { label: input.groupName || 'Group', isGroup: true } : undefined;
  return {
    title,
    headline,
    meta,
    money,
    context,
    accessibilityLabel: [
      `${headline.actor} ${headline.verb} ${title}`,
      describeMeta(meta),
      context ? `in ${context.label}` : null,
      input.dateLabel,
      money ? money.amount : null,
    ].filter(Boolean).join(', '),
  };
}

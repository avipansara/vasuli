import { ActivityType, type Activity, type ExpenseActivityChange } from '@/types/database';
import { parseActivityMetadata } from '@/utils/activity-metadata';
import { formatDate } from '@/utils/date';
import { getFirstName } from '@/utils/validation';

export type ActivityCardKind = 'expense' | 'settlement' | 'group';
export type ActivityCardStatus = 'deleted' | 'updated' | null;
export type ActivityMoneyTone = 'positive' | 'negative' | 'neutral' | 'muted';

export type ActivityCardMeta =
  | { kind: 'text'; text: string }
  /** "Priya · $42.00 → $48.00", with the old amount struck through. */
  | { kind: 'amountChange'; actor: string; from: string; to: string };

export type ActivityCardMoney = {
  label?: string;
  amount: string;
  tone: ActivityMoneyTone;
  strikethrough: boolean;
  /** "$20.00 total", shown when the main amount is the viewer's share. */
  total?: string;
};

export type ActivityCardView = {
  kind: ActivityCardKind;
  title: string;
  status: ActivityCardStatus;
  isAutomatic: boolean;
  category?: string;
  meta: ActivityCardMeta;
  context?: { label: string; isGroup: boolean };
  timeLabel: string;
  hasReceipt: boolean;
  hasNotes: boolean;
  money?: ActivityCardMoney;
  accessibilityLabel: string;
};

type BuildOptions = {
  currentUserId?: string;
  formatCurrency: (amount: number, currencyCode?: string) => string;
  now?: number;
};

/** Amounts below half a cent count as zero. */
export const CENT = 0.005;

/** Removes the "Updated:" or "Deleted:" prefix stored in activity descriptions. */
export function stripActivityPrefix(description: string): string {
  return description.replace(/^(Deleted|Updated):\s*/i, '');
}

/**
 * "you lent $20.00" / "you owe $15.00" with the total underneath, or the
 * total alone with `settled` (such as "no balance") when nothing is owed.
 */
export function netExpenseMoney(
  net: number,
  total: string,
  formatAmount: (amount: number) => string,
  settled: { label: string; tone: ActivityMoneyTone },
): ActivityCardMoney {
  if (net > CENT) return { label: 'you lent', amount: formatAmount(net), tone: 'positive', strikethrough: false, total: `${total} total` };
  if (net < -CENT) return { label: 'you owe', amount: formatAmount(-net), tone: 'negative', strikethrough: false, total: `${total} total` };
  return { ...settled, amount: total, strikethrough: false };
}

/**
 * A payment's amount: "received +$10.00", "you paid $10.00", struck through
 * once deleted, or `other` when the viewer is neither side.
 */
export function settlementCashMoney(
  cash: string,
  input: { isDeleted: boolean; role: 'payee' | 'payer' | 'other' },
  other: { label?: string; tone: ActivityMoneyTone },
): ActivityCardMoney {
  if (input.isDeleted) return { amount: cash, tone: 'muted', strikethrough: true };
  if (input.role === 'payee') return { label: 'received', amount: `+${cash}`, tone: 'positive', strikethrough: false };
  if (input.role === 'payer') return { label: 'you paid', amount: cash, tone: 'neutral', strikethrough: false };
  return { ...other, amount: cash, strikethrough: false };
}

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

function getKind(type: ActivityType): ActivityCardKind {
  const value = String(type);
  if (value.includes('expense')) return 'expense';
  if (value.includes('settlement')) return 'settlement';
  return 'group';
}

/** "Just now", "12m ago", "3h ago" today; "Yesterday"; then "Dec 2". */
export function formatActivityTime(timestamp: number, now: number = Date.now()): string {
  const date = new Date(timestamp);
  if (Number.isNaN(date.getTime())) return '';
  const current = new Date(now);
  const startOfToday = new Date(current.getFullYear(), current.getMonth(), current.getDate()).getTime();
  const elapsed = now - timestamp;
  if (timestamp >= startOfToday && elapsed >= 0) {
    if (elapsed < MINUTE) return 'Just now';
    if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m ago`;
    return `${Math.floor(elapsed / HOUR)}h ago`;
  }
  const startOfYesterday = new Date(current.getFullYear(), current.getMonth(), current.getDate() - 1).getTime();
  if (timestamp >= startOfYesterday && timestamp < startOfToday) return 'Yesterday';
  return formatDate(timestamp, date.getFullYear() === current.getFullYear() ? 'monthDay' : 'short');
}

function describeEdit(changes: ExpenseActivityChange[]): string {
  const fields = changes.filter((change) => change.field !== 'amount').map((change) => change.field);
  if (fields.length !== 1) return 'edited the details';
  switch (fields[0]) {
    case 'description': return 'renamed it';
    case 'payer': return 'changed who paid';
    case 'date': return 'changed the date';
    default: return 'changed the split';
  }
}

/**
 * Everything the Activity card shows for one row, worked out from the cached
 * activity and, for expenses, the current expense details for the viewer.
 */
export function buildActivityCardView(activity: Activity, options: BuildOptions): ActivityCardView {
  const { currentUserId, formatCurrency } = options;
  const now = options.now ?? Date.now();
  const kind = getKind(activity.type);
  const typeName = String(activity.type);
  const metadata = parseActivityMetadata(activity.metadata);
  const details = kind === 'expense' ? activity.expenseDetails : undefined;

  const status: ActivityCardStatus = typeName.includes('deleted') || activity.description.startsWith('Deleted:')
    ? 'deleted'
    : typeName.includes('updated') || activity.description.startsWith('Updated:')
      ? 'updated'
      : null;
  const isAutomatic = Boolean(metadata.recurring);
  const title = stripActivityPrefix(activity.description);
  const isMe = (userId: string | undefined) => Boolean(currentUserId && userId === currentUserId);
  const actor = isMe(activity.userId) ? 'You' : getFirstName(activity.userName?.trim() || undefined);

  let meta: ActivityCardMeta;
  if (status === 'deleted' && kind === 'settlement') {
    // Synthesised from the reversal, whose actor is the original payer, not who removed it.
    meta = { kind: 'text', text: 'Payment removed' };
  } else if (status === 'deleted') {
    meta = { kind: 'text', text: `Deleted by ${actor}` };
  } else if (kind === 'expense' && status === 'updated') {
    const changes = metadata.changes ?? [];
    const amountChange = changes.find((change) => change.field === 'amount');
    if (amountChange && amountChange.field === 'amount') {
      meta = {
        kind: 'amountChange',
        actor,
        from: formatCurrency(amountChange.from, details?.currency),
        to: formatCurrency(amountChange.to, details?.currency),
      };
    } else if (changes.length > 0) {
      meta = { kind: 'text', text: `${actor} ${describeEdit(changes)}` };
    } else {
      meta = { kind: 'text', text: `Updated by ${actor}` };
    }
  } else if (kind === 'expense') {
    if (details) {
      const payer = isMe(details.paidBy) ? 'You' : getFirstName(details.payerName);
      meta = {
        kind: 'text',
        text: details.splitCount >= 3 ? `${payer} paid · split ${details.splitCount} ways` : `${payer} paid`,
      };
    } else {
      meta = { kind: 'text', text: `Added by ${actor}` };
    }
  } else if (kind === 'settlement') {
    meta = { kind: 'text', text: 'Settled up' };
  } else {
    meta = { kind: 'text', text: `By ${actor}` };
  }

  let context: ActivityCardView['context'];
  if (activity.groupName) {
    context = { label: activity.groupName, isGroup: true };
  } else if (details && details.otherParticipantNames.length > 0) {
    const first = getFirstName(details.otherParticipantNames[0]);
    const more = details.otherParticipantCount - 1;
    context = { label: more > 0 ? `with ${first} +${more}` : `with ${first}`, isGroup: false };
  }

  let money: ActivityCardMoney | undefined;
  const rawAmount = details && status !== 'deleted' ? details.totalAmount : activity.amount;
  if (rawAmount !== undefined && rawAmount !== null) {
    const currency = details?.currency;
    const total = formatCurrency(rawAmount, currency);
    if (status === 'deleted') {
      money = { amount: total, tone: 'muted', strikethrough: true };
    } else if (kind === 'settlement') {
      money = isMe(activity.userId)
        ? { label: 'you paid', amount: total, tone: 'neutral', strikethrough: false }
        : { label: 'received', amount: `+${total}`, tone: 'positive', strikethrough: false };
    } else if (details) {
      money = netExpenseMoney(
        details.viewerInvolved ? details.viewerNet : 0,
        total,
        amount => formatCurrency(amount, currency),
        { label: details.viewerInvolved ? 'no balance' : 'not involved', tone: 'neutral' },
      );
    } else {
      money = { amount: total, tone: 'neutral', strikethrough: false };
    }
  }

  const timeLabel = formatActivityTime(activity.createdAt, now);
  const hasReceipt = Boolean(details?.hasReceipt);
  const hasNotes = Boolean(details?.hasNotes);
  const metaText = meta.kind === 'text' ? meta.text : `${meta.actor} changed the amount from ${meta.from} to ${meta.to}`;
  const accessibilityLabel = [
    status === 'deleted' ? 'Deleted' : status === 'updated' ? 'Updated' : null,
    isAutomatic ? 'Created automatically' : null,
    title,
    metaText,
    context ? (context.isGroup ? `in ${context.label}` : context.label) : null,
    timeLabel,
    hasReceipt ? 'has receipt' : null,
    hasNotes ? 'has notes' : null,
    money ? [money.label, money.amount, money.total ? `of ${money.total}` : null].filter(Boolean).join(' ') : null,
  ].filter(Boolean).join(', ');

  return {
    kind,
    title,
    status,
    isAutomatic,
    category: details?.category,
    meta,
    context,
    timeLabel,
    hasReceipt,
    hasNotes,
    money,
    accessibilityLabel,
  };
}

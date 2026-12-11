import { ActivityType, type Activity, type ExpenseActivityChange } from '@/types/database';
import { parseActivityMetadata } from '@/utils/activity-metadata';
import { formatDate } from '@/utils/date';
import { labelForPerson, type KnownPerson, type PersonLabels } from '@/utils/person-labels';

export type ActivityCardKind = 'expense' | 'settlement' | 'group';
export type ActivityCardStatus = 'deleted' | 'updated' | null;
export type ActivityMoneyTone = 'positive' | 'negative' | 'neutral' | 'muted';

export type ActivityCardMeta =
  | { kind: 'text'; text: string }
  /** "Amount ~~$42.00~~ → $48.00" or "Was ~~Dinner~~": the old value struck through. */
  | { kind: 'change'; label: string; from: string; to?: string };

/** An edit or deletion told as a sentence: "You edited Luigi's dinner". */
export type ActivityCardHeadline = { actor: string; verb: string; subject: string };

/** Who an item is with, drawn as a small badge on the card's icon. */
export type ActivityContextBadge =
  | { kind: 'person'; initial: string; colorIndex: number }
  /** Several other people: the badge shows "+N". */
  | { kind: 'count'; count: number };

export type ActivityCardContext = {
  label: string;
  isGroup: boolean;
  /** Only for people; a group always shows the group badge. */
  badge?: ActivityContextBadge;
};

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
  /** Replaces the title for edits and deletions. */
  headline?: ActivityCardHeadline;
  status: ActivityCardStatus;
  isAutomatic: boolean;
  category?: string;
  meta?: ActivityCardMeta;
  context?: ActivityCardContext;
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
  /** Names that tell people with the same first name apart. */
  people?: PersonLabels;
};

/** Everyone named on these activities, for `resolvePersonLabels`. */
export function activityPeople(activities: readonly Activity[]): KnownPerson[] {
  const people: KnownPerson[] = [];
  for (const activity of activities) {
    if (activity.userId) people.push({ id: activity.userId, name: activity.userName });
    const details = activity.expenseDetails;
    if (!details) continue;
    people.push({ id: details.paidBy, name: details.payerName });
    details.otherParticipantIds.forEach((id, index) => {
      people.push({ id, name: details.otherParticipantNames[index] });
    });
  }
  return people;
}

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

const CHANGE_NAMES: Record<ExpenseActivityChange['field'], string> = {
  amount: 'amount',
  description: 'name',
  payer: 'payer',
  date: 'date',
  split: 'split',
};

/** "amount, date and split" */
function listChanges(changes: ExpenseActivityChange[]): string {
  const names = [...new Set(changes.map((change) => CHANGE_NAMES[change.field]))];
  return names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names[names.length - 1]}` : names[0] ?? '';
}

/**
 * What an edit changed, as concretely as the stored change allows: the old
 * and new amount, the old name, the current payer, or the fields that changed.
 */
export function describeChanges(
  changes: ExpenseActivityChange[],
  formatAmount: (amount: number) => string,
  currentPayer: string | undefined,
): ActivityCardMeta | undefined {
  if (changes.length === 0) return undefined;
  const only = changes.length === 1 ? changes[0] : undefined;
  if (!only) {
    const list = listChanges(changes);
    return { kind: 'text', text: `${list.charAt(0).toUpperCase()}${list.slice(1)} changed` };
  }
  switch (only.field) {
    case 'amount': return { kind: 'change', label: 'Amount', from: formatAmount(only.from), to: formatAmount(only.to) };
    case 'description': return { kind: 'change', label: 'Was', from: only.from };
    case 'payer': return { kind: 'text', text: currentPayer ? `Now paid by ${currentPayer}` : 'Changed who paid' };
    case 'date': return { kind: 'text', text: 'Date changed' };
    case 'split': return { kind: 'text', text: 'Split changed' };
  }
}

/** The meta line as one sentence, for screen readers. */
export function describeMeta(meta: ActivityCardMeta | undefined): string | null {
  if (!meta) return null;
  if (meta.kind === 'text') return meta.text;
  return meta.to ? `${meta.label} changed from ${meta.from} to ${meta.to}` : `Previously ${meta.from}`;
}

/**
 * Everything the Activity card shows for one row, worked out from the cached
 * activity and, for expenses, the current expense details for the viewer.
 */
export function buildActivityCardView(activity: Activity, options: BuildOptions): ActivityCardView {
  const { currentUserId, formatCurrency, people } = options;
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
  const actor = isMe(activity.userId) ? 'You' : labelForPerson(people, activity.userId, activity.userName).short;

  const payerLabel = (capitalized: boolean) => details && (isMe(details.paidBy)
    ? (capitalized ? 'You' : 'you')
    : labelForPerson(people, details.paidBy, details.payerName).short);
  const paidSummary = (): ActivityCardMeta | undefined => details
    ? { kind: 'text', text: details.splitCount >= 3 ? `${payerLabel(true)} paid · split ${details.splitCount} ways` : `${payerLabel(true)} paid` }
    : undefined;

  // Edits and deletions read as a sentence ("You edited Dinner") with the change underneath.
  let headline: ActivityCardHeadline | undefined;
  let meta: ActivityCardMeta | undefined;
  if (status === 'deleted' && kind === 'settlement') {
    // Synthesised from the reversal, whose actor is the original payer, not who removed it.
    meta = { kind: 'text', text: 'Payment removed' };
  } else if (status === 'deleted') {
    headline = { actor, verb: 'deleted', subject: title };
    if (kind === 'expense') meta = { kind: 'text', text: 'Removed from balances' };
  } else if (status === 'updated' && kind === 'expense') {
    const changes = metadata.changes ?? [];
    const renamedOnly = changes.length === 1 && changes[0].field === 'description';
    headline = { actor, verb: renamedOnly ? 'renamed' : 'edited', subject: title };
    meta = describeChanges(changes, amount => formatCurrency(amount, details?.currency), payerLabel(false) || undefined)
      ?? paidSummary();
  } else if (status === 'updated') {
    headline = { actor, verb: 'updated', subject: title };
  } else if (kind === 'expense') {
    meta = paidSummary() ?? { kind: 'text', text: `Added by ${actor}` };
  } else if (kind === 'settlement') {
    meta = { kind: 'text', text: 'Settled up' };
  } else {
    meta = { kind: 'text', text: `By ${actor}` };
  }

  let context: ActivityCardView['context'];
  if (activity.groupName) {
    context = { label: activity.groupName, isGroup: true };
  } else if (details && details.otherParticipantNames.length > 0) {
    const first = labelForPerson(people, details.otherParticipantIds[0], details.otherParticipantNames[0]);
    const more = details.otherParticipantCount - 1;
    context = {
      label: more > 0 ? `with ${first.short} +${more}` : `with ${first.short}`,
      isGroup: false,
      badge: more > 0
        ? { kind: 'count', count: details.otherParticipantCount }
        : { kind: 'person', initial: first.initial, colorIndex: first.colorIndex },
    };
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
  const accessibilityLabel = [
    status === 'deleted' && !headline ? 'Deleted' : null,
    isAutomatic ? 'Created automatically' : null,
    headline ? `${headline.actor} ${headline.verb} ${headline.subject}` : title,
    describeMeta(meta),
    context ? (context.isGroup ? `in ${context.label}` : context.label) : null,
    timeLabel,
    hasReceipt ? 'has receipt' : null,
    hasNotes ? 'has notes' : null,
    money ? [money.label, money.amount, money.total ? `of ${money.total}` : null].filter(Boolean).join(' ') : null,
  ].filter(Boolean).join(', ');

  return {
    kind,
    title,
    headline,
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

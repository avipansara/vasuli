import { describe, expect, it } from 'vitest';
import { ActivityType, type Activity, type ActivityExpenseDetails } from '@/types/database';
import { buildActivityCardView, formatActivityTime } from '@/utils/activity-card-view';

const ME = 'me';
const NOW = new Date(2026, 11, 10, 14, 0).getTime();
const formatCurrency = (amount: number) => `$${amount.toFixed(2)}`;
const build = (activity: Activity) => buildActivityCardView(activity, { currentUserId: ME, formatCurrency, now: NOW });

function activity(overrides: Partial<Activity>): Activity {
  return {
    id: 'a1',
    type: ActivityType.EXPENSE_CREATED,
    userId: ME,
    userName: 'Varun Yadav',
    targetId: 'e1',
    description: 'Dosa',
    amount: 20,
    createdAt: NOW - 2 * 60 * 60 * 1000,
    ...overrides,
  };
}

function details(overrides: Partial<ActivityExpenseDetails>): ActivityExpenseDetails {
  return {
    paidBy: ME,
    payerName: 'Varun Yadav',
    totalAmount: 20,
    currency: 'USD',
    hasReceipt: false,
    hasNotes: false,
    splitCount: 3,
    otherParticipantNames: ['Arjun Rao', 'Priya Shah'],
    otherParticipantCount: 2,
    viewerNet: 13.34,
    viewerInvolved: true,
    isDeleted: false,
    ...overrides,
  };
}

describe('buildActivityCardView: expenses', () => {
  it('shows who paid, the split, the group, and what the viewer lent', () => {
    const view = build(activity({ groupName: 'Goa Trip', expenseDetails: details({ category: 'Food' }) }));
    expect(view.meta).toEqual({ kind: 'text', text: 'You paid · split 3 ways' });
    expect(view.context).toEqual({ label: 'Goa Trip', isGroup: true });
    expect(view.timeLabel).toBe('2h ago');
    expect(view.category).toBe('Food');
    expect(view.money).toEqual({
      label: 'you lent', amount: '$13.34', tone: 'positive', strikethrough: false, total: '$20.00 total',
    });
    expect(view.accessibilityLabel).toBe('Dosa, You paid · split 3 ways, in Goa Trip, 2h ago, you lent $13.34 of $20.00 total');
  });

  it('names the friend and shows what the viewer owes on a two-person expense', () => {
    const view = build(activity({
      description: 'Uber to airport',
      userId: 'priya',
      userName: 'Priya Shah',
      expenseDetails: details({
        paidBy: 'priya', payerName: 'Priya Shah', totalAmount: 19, splitCount: 2,
        otherParticipantNames: ['Priya Shah'], otherParticipantCount: 1, viewerNet: -9.5, hasReceipt: true,
      }),
    }));
    expect(view.meta).toEqual({ kind: 'text', text: 'Priya paid' });
    expect(view.context).toEqual({ label: 'with Priya', isGroup: false });
    expect(view.hasReceipt).toBe(true);
    expect(view.money).toMatchObject({ label: 'you owe', amount: '$9.50', tone: 'negative', total: '$19.00 total' });
  });

  it('counts extra people on a non-group expense', () => {
    const view = build(activity({ expenseDetails: details({ otherParticipantNames: ['Arjun', 'Priya', 'Rahul'], otherParticipantCount: 4 }) }));
    expect(view.context?.label).toBe('with Arjun +3');
  });

  it('marks group expenses the viewer is not part of', () => {
    const view = build(activity({ groupName: 'Flatmates', expenseDetails: details({ paidBy: 'priya', viewerInvolved: false, viewerNet: 0 }) }));
    expect(view.money).toEqual({ label: 'not involved', amount: '$20.00', tone: 'neutral', strikethrough: false });
  });

  it('falls back to the cached activity when expense details are unavailable', () => {
    const view = build(activity({ userId: 'priya', userName: 'Priya Shah' }));
    expect(view.meta).toEqual({ kind: 'text', text: 'Added by Priya' });
    expect(view.money).toEqual({ amount: '$20.00', tone: 'neutral', strikethrough: false });
  });

  it('shows the recurring badge for automatic expenses', () => {
    expect(build(activity({ metadata: JSON.stringify({ recurring: { ruleId: 'r1' } }) })).isAutomatic).toBe(true);
  });
});

describe('buildActivityCardView: updates and deletions', () => {
  it('shows who changed the amount and the old and new totals', () => {
    const view = build(activity({
      type: ActivityType.EXPENSE_UPDATED,
      description: 'Updated: Groceries',
      userId: 'priya',
      userName: 'Priya Shah',
      groupName: 'Flatmates',
      metadata: JSON.stringify({ changes: [{ field: 'amount', from: 42, to: 48 }, { field: 'split' }] }),
      expenseDetails: details({ totalAmount: 48, viewerNet: 24 }),
    }));
    expect(view.title).toBe('Groceries');
    expect(view.status).toBe('updated');
    expect(view.meta).toEqual({ kind: 'amountChange', actor: 'Priya', from: '$42.00', to: '$48.00' });
    expect(view.context).toEqual({ label: 'Flatmates', isGroup: true });
    expect(view.money).toMatchObject({ label: 'you lent', amount: '$24.00', total: '$48.00 total' });
    expect(view.accessibilityLabel).toContain('Priya changed the amount from $42.00 to $48.00');
  });

  it('describes a single non-amount edit', () => {
    const view = build(activity({
      type: ActivityType.EXPENSE_UPDATED,
      description: 'Updated: Groceries',
      metadata: JSON.stringify({ changes: [{ field: 'payer' }] }),
    }));
    expect(view.meta).toEqual({ kind: 'text', text: 'You changed who paid' });
  });

  it('summarises several non-amount edits', () => {
    const view = build(activity({
      type: ActivityType.EXPENSE_UPDATED,
      description: 'Updated: Groceries',
      metadata: JSON.stringify({ changes: [{ field: 'payer' }, { field: 'date' }] }),
    }));
    expect(view.meta).toEqual({ kind: 'text', text: 'You edited the details' });
  });

  it('still names the editor for updates logged before changes were recorded', () => {
    const legacy = JSON.stringify(JSON.stringify({ participantIds: ['me', 'priya'] }));
    const view = build(activity({
      type: ActivityType.EXPENSE_UPDATED,
      description: 'Updated: Groceries',
      userId: 'priya',
      userName: 'Priya Shah',
      metadata: legacy,
    }));
    expect(view.meta).toEqual({ kind: 'text', text: 'Updated by Priya' });
  });

  it('strikes through a deleted expense and names who deleted it', () => {
    const view = build(activity({
      type: ActivityType.EXPENSE_DELETED,
      description: 'Deleted: Movie tickets',
      userId: 'priya',
      userName: 'Priya Shah',
      amount: 30,
      groupName: 'Goa Trip',
      expenseDetails: details({ isDeleted: true, totalAmount: 30 }),
    }));
    expect(view.status).toBe('deleted');
    expect(view.meta).toEqual({ kind: 'text', text: 'Deleted by Priya' });
    expect(view.money).toEqual({ amount: '$30.00', tone: 'muted', strikethrough: true });
  });
});

describe('buildActivityCardView: payments and groups', () => {
  it('shows a received payment as positive', () => {
    const view = build(activity({ type: ActivityType.SETTLEMENT_CREATED, description: 'Arjun paid You', userId: 'arjun', amount: 40 }));
    expect(view.kind).toBe('settlement');
    expect(view.meta).toEqual({ kind: 'text', text: 'Settled up' });
    expect(view.money).toEqual({ label: 'received', amount: '+$40.00', tone: 'positive', strikethrough: false });
  });

  it('shows a payment the viewer made as neutral', () => {
    const view = build(activity({ type: ActivityType.SETTLEMENT_CREATED, description: 'You paid Arjun', amount: 40 }));
    expect(view.money).toEqual({ label: 'you paid', amount: '$40.00', tone: 'neutral', strikethrough: false });
  });

  it('does not credit the original payer with removing a payment', () => {
    const view = build(activity({ type: ActivityType.SETTLEMENT_DELETED, description: 'Deleted: Arjun paid You', userId: 'arjun', amount: 40 }));
    expect(view.meta).toEqual({ kind: 'text', text: 'Payment removed' });
  });

  it('shows who made a group change, with no amount', () => {
    const view = build(activity({
      type: ActivityType.MEMBER_ADDED,
      description: 'Added Rahul to Flatmates',
      groupName: 'Flatmates',
      amount: undefined,
    }));
    expect(view.kind).toBe('group');
    expect(view.meta).toEqual({ kind: 'text', text: 'By You' });
    expect(view.money).toBeUndefined();
  });
});

describe('formatActivityTime', () => {
  it('uses relative times today, then Yesterday, then a date', () => {
    expect(formatActivityTime(NOW - 20_000, NOW)).toBe('Just now');
    expect(formatActivityTime(NOW - 12 * 60_000, NOW)).toBe('12m ago');
    expect(formatActivityTime(NOW - 5 * 60 * 60_000, NOW)).toBe('5h ago');
    expect(formatActivityTime(new Date(2026, 11, 9, 22, 0).getTime(), NOW)).toBe('Yesterday');
    expect(formatActivityTime(new Date(2026, 11, 2, 9, 0).getTime(), NOW)).toBe('Dec 2');
    expect(formatActivityTime(new Date(2025, 10, 2, 9, 0).getTime(), NOW)).toBe('Nov 2, 2025');
  });
});

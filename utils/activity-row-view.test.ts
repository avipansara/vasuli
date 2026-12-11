import { describe, expect, it } from 'vitest';
import {
  buildExpenseEventActivityView,
  buildFriendExpenseActivityView,
  buildFriendSettlementActivityView,
  buildGroupExpenseActivityView,
  buildGroupSettlementActivityView,
  withMonthHeaders,
} from './activity-row-view';

const formatCurrency = (amount: number) => `$${amount.toFixed(2)}`;
const me = 'me';
const base = {
  description: 'Dinner',
  amount: 120,
  currency: 'USD',
  paidBy: me,
  paidByUser: { name: 'Me Myself' },
  splits: [
    { userId: me, amount: 30 },
    { userId: 'priya', amount: 30, user: { name: 'Priya Shah' } },
    { userId: 'sam', amount: 30, user: { name: 'Sam' } },
    { userId: 'alex', amount: 30, user: { name: 'Alex' } },
  ],
};
const options = { currentUserId: me, formatCurrency, dateLabel: 'Dec 8' };

describe('buildGroupExpenseActivityView', () => {
  it('shows what you lent when you paid', () => {
    const view = buildGroupExpenseActivityView(base, options);
    expect(view.meta).toBe('You paid · split 4 ways');
    expect(view.money).toEqual({ label: 'you lent', amount: '$90.00', tone: 'positive', strikethrough: false, total: '$120.00 total' });
  });

  it('shows what you owe when someone else paid', () => {
    const view = buildGroupExpenseActivityView(
      { ...base, paidBy: 'priya', paidByUser: { name: 'Priya Shah' } },
      options,
    );
    expect(view.meta).toBe('Priya paid · split 4 ways');
    expect(view.money).toMatchObject({ label: 'you owe', amount: '$30.00', tone: 'negative', total: '$120.00 total' });
  });

  it('marks expenses you are not part of as not involved', () => {
    const view = buildGroupExpenseActivityView(
      { ...base, paidBy: 'sam', paidByUser: { name: 'Sam' }, splits: base.splits.filter(s => s.userId !== me) },
      options,
    );
    expect(view.money).toEqual({ label: 'not involved', amount: '$120.00', tone: 'muted', strikethrough: false });
  });

  it('shows no balance when you paid only your own share', () => {
    const view = buildGroupExpenseActivityView(
      { ...base, amount: 30, splits: [{ userId: me, amount: 30 }] },
      options,
    );
    expect(view.meta).toBe('You paid · for you');
    expect(view.money).toMatchObject({ label: 'no balance', tone: 'neutral' });
  });

  it('names the single person an expense was for', () => {
    const view = buildGroupExpenseActivityView(
      { ...base, amount: 20, splits: [{ userId: 'priya', amount: 20, user: { name: 'Priya Shah' } }] },
      options,
    );
    expect(view.meta).toBe('You paid · for Priya');
    expect(view.money).toMatchObject({ label: 'you lent', amount: '$20.00' });
  });

  it('flags recurring, receipt and notes, and reads them out', () => {
    const view = buildGroupExpenseActivityView(
      { ...base, recurringRuleId: 'rule', imageUrl: 'receipt.jpg', notes: '  table 4 ' },
      options,
    );
    expect(view).toMatchObject({ isAutomatic: true, hasReceipt: true, hasNotes: true });
    expect(view.accessibilityLabel).toBe(
      'Dinner, recurring, You paid · split 4 ways, Dec 8, you lent $90.00, $120.00 total, has receipt, has notes',
    );
  });

  it('ignores blank notes', () => {
    expect(buildGroupExpenseActivityView({ ...base, notes: '   ' }, options).hasNotes).toBe(false);
  });
});

describe('buildGroupSettlementActivityView', () => {
  const payment = {
    isPayment: true,
    isDeleted: false,
    cash: 40,
    currency: 'USD',
    payerName: 'Priya Shah',
    payeeName: 'Me Myself',
    isPayerYou: false,
    isPayeeYou: true,
    clearedCount: 0,
    dateLabel: 'Nov 28',
    formatCurrency,
  };

  it('shows money you received', () => {
    expect(buildGroupSettlementActivityView(payment)).toEqual({
      title: 'Priya paid you',
      meta: 'Payment',
      money: { label: 'received', amount: '+$40.00', tone: 'positive', strikethrough: false },
      accessibilityLabel: 'Priya paid you, Payment, Nov 28, received +$40.00',
    });
  });

  it('shows money you paid, and payments between others', () => {
    expect(buildGroupSettlementActivityView({ ...payment, isPayerYou: true, isPayeeYou: false, payerName: 'Me', payeeName: 'Sam' }))
      .toMatchObject({ title: 'You paid Sam', money: { label: 'you paid', amount: '$40.00', tone: 'neutral' } });
    expect(buildGroupSettlementActivityView({ ...payment, isPayeeYou: false, payeeName: 'Sam' }))
      .toMatchObject({ title: 'Priya paid Sam', money: { label: 'not involved', tone: 'muted' } });
  });

  it('notes balances cleared alongside the payment', () => {
    expect(buildGroupSettlementActivityView({ ...payment, clearedCount: 1 }).meta).toBe('Payment · balance also cleared');
  });

  it('strikes through a deleted payment', () => {
    expect(buildGroupSettlementActivityView({ ...payment, isDeleted: true })).toMatchObject({
      meta: 'Payment removed',
      money: { amount: '$40.00', tone: 'muted', strikethrough: true },
    });
  });

  it('hides the amount when no cash was recorded in this group', () => {
    expect(buildGroupSettlementActivityView({ ...payment, cash: 0 }).money).toBeUndefined();
  });

  it('describes a clearing without paid wording or an amount', () => {
    const view = buildGroupSettlementActivityView({ ...payment, isPayment: false, cash: 0 });
    expect(view).toEqual({
      title: 'Group balance cleared',
      meta: 'Priya and you · no payment in this group',
      accessibilityLabel: 'Group balance cleared, Priya and you · no payment in this group, Nov 28',
    });
    expect(`${view.title} ${view.meta}`).not.toMatch(/paid/);
  });
});

describe('withMonthHeaders', () => {
  const at = (y: number, m: number, d: number) => ({ date: new Date(y, m, d, 12).getTime() });

  it('adds a heading before each new month', () => {
    const items = [at(2026, 11, 8), at(2026, 11, 1), at(2026, 10, 28), at(2025, 10, 2)];
    const result = withMonthHeaders(items);
    expect(result.map(item => ('type' in item ? item.label : 'item'))).toEqual([
      'December 2026', 'item', 'item', 'November 2026', 'item', 'November 2025', 'item',
    ]);
  });

  it('returns nothing for an empty list', () => {
    expect(withMonthHeaders([])).toEqual([]);
  });
});

describe('buildFriendExpenseActivityView', () => {
  const direct = {
    description: 'Groceries',
    amount: 20,
    currency: 'USD',
    paidBy: me,
    paidByName: 'Me Myself',
    yourShare: 10,
    friendShare: 10,
  };
  const opts = { currentUserId: me, friendName: 'Priya Shah', formatCurrency, dateLabel: 'Dec 8' };

  it('shows what the friend owes you on a direct expense you paid', () => {
    const view = buildFriendExpenseActivityView(direct, opts);
    expect(view.meta).toBe('You paid');
    expect(view.context).toBeUndefined();
    expect(view.money).toEqual({ label: 'you lent', amount: '$10.00', tone: 'positive', strikethrough: false, total: '$20.00 total' });
  });

  it('shows what you owe on a direct expense the friend paid', () => {
    const view = buildFriendExpenseActivityView({ ...direct, paidBy: 'priya', paidByName: 'Priya Shah', yourShare: 7 }, opts);
    expect(view.meta).toBe('Priya paid');
    expect(view.money).toMatchObject({ label: 'you owe', amount: '$7.00', tone: 'negative' });
  });

  it('counts only the part between you two in a group, with the group as context', () => {
    const inGroup = { ...direct, groupId: 'g1', groupName: 'Goa Trip' };
    expect(buildFriendExpenseActivityView(inGroup, opts)).toMatchObject({
      context: { label: 'Goa Trip', isGroup: true },
      money: { label: 'you lent', amount: '$10.00' },
    });
    // Someone else paid: nothing moves between you and this friend.
    expect(buildFriendExpenseActivityView({ ...inGroup, paidBy: 'sam', paidByName: 'Sam' }, opts).money)
      .toEqual({ label: 'no balance', amount: '$20.00', tone: 'muted', strikethrough: false });
  });

  it('reads the group and balance out', () => {
    const view = buildFriendExpenseActivityView({ ...direct, groupId: 'g1', groupName: 'Goa Trip' }, opts);
    expect(view.accessibilityLabel).toBe('Groceries, in Goa Trip, You paid, Dec 8, you lent $10.00, $20.00 total');
  });
});

describe('buildFriendSettlementActivityView', () => {
  const payment = {
    isPayment: true,
    isDeleted: false,
    direction: 'friend_paid_you' as const,
    cash: 12,
    currency: 'USD',
    friendName: 'Avee Lopez',
    clearedCount: 0,
    dateLabel: 'Aug 20',
    formatCurrency,
  };

  it('names who paid and shows the money from your side', () => {
    expect(buildFriendSettlementActivityView(payment)).toMatchObject({
      title: 'Avee paid you',
      meta: 'Payment',
      money: { label: 'received', amount: '+$12.00', tone: 'positive' },
    });
    expect(buildFriendSettlementActivityView({ ...payment, direction: 'you_paid_friend' })).toMatchObject({
      title: 'You paid Avee',
      money: { label: 'you paid', amount: '$12.00', tone: 'neutral' },
    });
  });

  it('stays neutral when the direction is unknown', () => {
    expect(buildFriendSettlementActivityView({ ...payment, direction: undefined })).toMatchObject({
      title: 'Settlement with Avee',
      money: { amount: '$12.00', tone: 'neutral' },
    });
  });

  it('mentions group balances cleared with the payment, and strikes a deleted one', () => {
    expect(buildFriendSettlementActivityView({ ...payment, clearedCount: 2 }).meta).toBe('Payment · balances also cleared');
    expect(buildFriendSettlementActivityView({ ...payment, isDeleted: true })).toMatchObject({
      meta: 'Payment removed',
      money: { amount: '$12.00', strikethrough: true, tone: 'muted' },
    });
  });

  it('describes a clearing without an amount', () => {
    expect(buildFriendSettlementActivityView({ ...payment, isPayment: false, cash: 0 })).toEqual({
      title: 'Balances cleared with Avee',
      meta: 'No payment was made',
      accessibilityLabel: 'Balances cleared with Avee, No payment was made, Aug 20',
    });
  });
  it('says a deleted clearing was removed, since the card has no Deleted tag', () => {
    expect(buildFriendSettlementActivityView({ ...payment, isPayment: false, cash: 0, isDeleted: true }).meta)
      .toBe('Clearing removed');
  });
});

describe('buildExpenseEventActivityView', () => {
  const event = {
    description: 'Updated: Dinner',
    isDeleted: false,
    actorIsYou: false,
    actorName: 'Priya Shah',
    amount: 48,
    currency: 'USD',
    dateLabel: 'Dec 2',
    formatCurrency,
  };

  it('strips the stored prefix and tells who edited it', () => {
    const view = buildExpenseEventActivityView(event);
    expect(view).toMatchObject({
      title: 'Dinner',
      headline: { actor: 'Priya', verb: 'edited', subject: 'Dinner' },
      money: { amount: '$48.00', tone: 'neutral', strikethrough: false },
    });
    expect(view.meta).toBeUndefined();
  });

  it('shows what an edit changed when it was recorded', () => {
    expect(buildExpenseEventActivityView({ ...event, changes: [{ field: 'amount', from: 40, to: 48 }] })).toMatchObject({
      headline: { actor: 'Priya', verb: 'edited', subject: 'Dinner' },
      meta: { kind: 'change', label: 'Amount', from: '$40.00', to: '$48.00' },
      accessibilityLabel: 'Priya edited Dinner, Amount changed from $40.00 to $48.00, Dec 2, $48.00',
    });
    expect(buildExpenseEventActivityView({ ...event, changes: [{ field: 'description', from: 'Lunch', to: 'Dinner' }] }))
      .toMatchObject({ headline: { verb: 'renamed' }, meta: { kind: 'change', label: 'Was', from: 'Lunch' } });
    expect(buildExpenseEventActivityView({ ...event, changes: [{ field: 'payer' }] }).meta)
      .toEqual({ kind: 'text', text: 'Changed who paid' });
  });

  it('strikes the amount of a deleted expense and says it was you', () => {
    expect(buildExpenseEventActivityView({ ...event, description: 'Deleted: Dinner', isDeleted: true, actorIsYou: true, groupId: 'g', groupName: 'Trip' }))
      .toMatchObject({
        headline: { actor: 'You', verb: 'deleted', subject: 'Dinner' },
        meta: { kind: 'text', text: 'Removed from balances' },
        money: { strikethrough: true, tone: 'muted' },
        context: { label: 'Trip', isGroup: true },
        accessibilityLabel: 'You deleted Dinner, Removed from balances, in Trip, Dec 2, $48.00',
      });
  });
});

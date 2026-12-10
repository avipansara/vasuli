import { describe, expect, it } from 'vitest';
import {
  filterGroupExpenses,
  getDeleteGroupBlock,
  getGroupActivityCountLabel,
  getGroupActivityEmptyState,
  getGroupBalanceSummary,
  getRemoveMemberBlock,
  getSettledBadgeText,
  GROUP_NOT_SETTLED,
} from './group-detail-view';

describe('getSettledBadgeText', () => {
  const balances = (...settled: boolean[]) => new Map(settled.map((s, i) => [`u${i}`, { settled: s }]));

  it('waits for balances before claiming anything is settled', () => {
    expect(getSettledBadgeText(false, balances(true, true))).toBe('Checking balances');
  });

  it('counts members who still have a balance', () => {
    expect(getSettledBadgeText(true, balances(true, true))).toBe('All settled');
    expect(getSettledBadgeText(true, balances(true, false))).toBe('All settled except 1');
    expect(getSettledBadgeText(true, balances(false, false, true))).toBe('All settled except 2');
  });
});

describe('getGroupBalanceSummary', () => {
  it('describes the viewer balance', () => {
    expect(getGroupBalanceSummary(12)).toEqual({ tone: 'positive', heading: 'YOU ARE OWED', copy: 'You are owed', sign: '+' });
    expect(getGroupBalanceSummary(-3)).toEqual({ tone: 'negative', heading: 'YOU OWE', copy: 'You owe', sign: '-' });
    expect(getGroupBalanceSummary(0)).toMatchObject({ tone: 'neutral', heading: 'SETTLED UP IN THIS GROUP', sign: '' });
  });
});

describe('filterGroupExpenses', () => {
  const expenses = [
    { id: '1', description: 'Groceries', paidByUser: { name: 'Priya Shah' } },
    { id: '2', description: 'Taxi', paidByUser: { name: 'Sam' } },
    { id: '3', description: 'Hotel' },
  ];

  it('returns every expense for a blank search', () => {
    expect(filterGroupExpenses(expenses, '  ')).toBe(expenses);
  });

  it('matches description or payer name, ignoring case and spaces', () => {
    expect(filterGroupExpenses(expenses, ' gRoc ').map(e => e.id)).toEqual(['1']);
    expect(filterGroupExpenses(expenses, 'sam').map(e => e.id)).toEqual(['2']);
    expect(filterGroupExpenses(expenses, 'zzz')).toEqual([]);
  });
});

describe('getGroupActivityCountLabel', () => {
  const counts = { timelineCount: 1, expenseCount: 5, filteredCount: 2, searching: false };

  it('counts timeline items on the All tab', () => {
    expect(getGroupActivityCountLabel({ ...counts, tab: 'all' })).toBe('1 item');
    expect(getGroupActivityCountLabel({ ...counts, tab: 'all', timelineCount: 4 })).toBe('4 items');
  });

  it('counts expenses, or matches while searching, on the Expenses tab', () => {
    expect(getGroupActivityCountLabel({ ...counts, tab: 'expenses' })).toBe('5 expenses');
    expect(getGroupActivityCountLabel({ ...counts, tab: 'expenses', expenseCount: 1 })).toBe('1 expense');
    expect(getGroupActivityCountLabel({ ...counts, tab: 'expenses', searching: true })).toBe('2 of 5');
  });
});

describe('getGroupActivityEmptyState', () => {
  it('shows no-expenses when the tab has nothing at all', () => {
    expect(getGroupActivityEmptyState({ tab: 'all', timelineCount: 0, expenseCount: 0, filteredCount: 0 })).toBe('no-expenses');
    expect(getGroupActivityEmptyState({ tab: 'expenses', timelineCount: 2, expenseCount: 0, filteredCount: 0 })).toBe('no-expenses');
  });

  it('shows no-matches only when a search on the Expenses tab finds nothing', () => {
    expect(getGroupActivityEmptyState({ tab: 'expenses', timelineCount: 2, expenseCount: 2, filteredCount: 0 })).toBe('no-matches');
    expect(getGroupActivityEmptyState({ tab: 'all', timelineCount: 2, expenseCount: 2, filteredCount: 0 })).toBeNull();
    expect(getGroupActivityEmptyState({ tab: 'expenses', timelineCount: 2, expenseCount: 2, filteredCount: 1 })).toBeNull();
  });
});

describe('getRemoveMemberBlock', () => {
  const ok = { memberName: 'Priya', isSelf: false, viewerIsAdmin: true, balancesLoaded: true, hasOpenPairs: false };

  it('allows an admin to remove a settled member', () => {
    expect(getRemoveMemberBlock(ok)).toBeNull();
  });

  it('checks self, admin, loading, then open balances, in that order', () => {
    expect(getRemoveMemberBlock({ ...ok, isSelf: true, viewerIsAdmin: false })?.title).toBe('Cannot Remove');
    expect(getRemoveMemberBlock({ ...ok, viewerIsAdmin: false, balancesLoaded: false })?.title).toBe('Permission Denied');
    expect(getRemoveMemberBlock({ ...ok, balancesLoaded: false, hasOpenPairs: true })?.title).toBe('Checking Balances');
    expect(getRemoveMemberBlock({ ...ok, hasOpenPairs: true })).toEqual({
      title: 'Settle Balance First',
      message: 'Priya has an outstanding group balance. Record the settlement before removing them.',
    });
  });

  it('falls back to "This member" without a name', () => {
    expect(getRemoveMemberBlock({ ...ok, memberName: undefined, hasOpenPairs: true })?.message).toMatch(/^This member has/);
  });
});

describe('getDeleteGroupBlock', () => {
  it('waits for balances, then requires the group to be settled', () => {
    expect(getDeleteGroupBlock({ balancesLoaded: false, canDelete: true })?.title).toBe('Checking Balances');
    expect(getDeleteGroupBlock({ balancesLoaded: true, canDelete: false })).toBe(GROUP_NOT_SETTLED);
    expect(getDeleteGroupBlock({ balancesLoaded: true, canDelete: true })).toBeNull();
  });
});

import { describe, expect, it, vi } from 'vitest';
import type { Expense } from '@/types/database';
import { createQueryCacheAdapter } from './query-cache-adapter';
import { applyEditToHomeFriends, updateExpense, type UpdateExpenseInput } from './expense-update';
import { ExpenseWriteError } from './expense-write-error';

function createCache() {
  const values = new Map<string, unknown>();
  const events: string[] = [];
  const cache = createQueryCacheAdapter({
    get: <T,>(key: unknown) => values.get(String(key)) as T | undefined,
    set: <T,>(key: unknown, updater: T | ((current: T | undefined) => T)) => {
      const current = values.get(String(key)) as T | undefined;
      values.set(String(key), typeof updater === 'function' ? (updater as (value: T | undefined) => T)(current) : updater);
      events.push(`set:${String(key)}`);
    },
    cancel: async key => { events.push(`cancel:${String(key)}`); },
    invalidate: async key => { events.push(`invalidate:${String(key)}`); },
  });
  return Object.assign(cache, { values, events });
}

const original: Expense = {
  id: 'expense-1',
  description: 'Dinner',
  amount: 30,
  currency: 'USD',
  paidBy: 'me',
  createdBy: 'me',
  date: 1,
  createdAt: 0,
  updatedAt: 0,
} as Expense;
const originalSplits = [
  { userId: 'me', amount: 15, splitType: 'equal' as const },
  { userId: 'friend', amount: 15, splitType: 'equal' as const },
];

function input(overrides: Partial<UpdateExpenseInput> = {}) {
  const cache = createCache();
  cache.values.set('home', [{ id: 'friend', balance: 15, recentExpenses: [original] }]);
  const calls: string[] = [];
  const base: UpdateExpenseInput = {
    original,
    originalSplits,
    changes: { description: 'Dinner out', amount: 40, paidBy: 'me' },
    splits: [{ userId: 'me', amount: 20, splitType: 'equal' }, { userId: 'friend', amount: 20, splitType: 'equal' }],
    splitsChanged: true,
    currentUserId: 'me',
    cache,
    homeKey: 'home',
    activityKey: 'activity',
    invalidationKeys: ['home', 'expenses'],
    save: vi.fn(async () => { calls.push('save'); }),
    navigateBack: vi.fn(() => { calls.push('back'); }),
    logActivity: vi.fn(async () => { calls.push('activity'); }),
    notify: vi.fn(async () => { calls.push('notify'); }),
    warn: vi.fn(),
    now: () => 99,
    ...overrides,
  };
  return { input: base, cache, calls };
}

describe('applyEditToHomeFriends', () => {
  it('moves a friend balance from the old share to the new one', () => {
    const next = { ...original, paidBy: 'friend' };
    const friends = applyEditToHomeFriends(
      [{ id: 'friend', balance: 15, recentExpenses: [] as Expense[] }],
      { expense: original, splits: originalSplits },
      { expense: next, splits: originalSplits },
      'me',
    );
    expect(friends?.[0].balance).toBe(-15);
    expect(friends?.[0].recentExpenses?.[0]).toMatchObject({ id: 'expense-1', amount: 15 });
  });
});

describe('updateExpense', () => {
  it('updates Home optimistically, closes, saves, refreshes, then logs and notifies others', async () => {
    const { input: request, cache, calls } = input();
    await updateExpense(request);

    expect(cache.values.get('home')).toEqual([expect.objectContaining({ id: 'friend', balance: 20 })]);
    expect(calls).toEqual(['back', 'save', 'activity', 'notify']);
    expect(request.save).toHaveBeenCalledWith('expense-1', { description: 'Dinner out', amount: 40 }, request.splits);
    expect(cache.events).toEqual([
      'cancel:home', 'set:home', 'invalidate:home', 'invalidate:expenses', 'invalidate:activity',
    ]);
    expect(request.logActivity).toHaveBeenCalledWith({ participantIds: ['me', 'friend'] });
    expect(request.notify).toHaveBeenCalledWith({ participantIds: ['friend'] });
  });

  it('keeps saved split rows and sends a changed payer', async () => {
    const { input: request } = input({
      changes: { description: 'Dinner', amount: 30, paidBy: 'friend' },
      splits: originalSplits,
      splitsChanged: false,
    });
    await updateExpense(request);
    expect(request.save).toHaveBeenCalledWith('expense-1', { paidBy: 'friend' }, undefined);
  });

  it('leaves the amount out of an edit that keeps it, so old split rows are not re-checked', async () => {
    // Saved before splits were cent-exact: 10.00 split as 3.33 x 3.
    const legacy = { ...original, amount: 10 } as Expense;
    const legacySplits = ['me', 'friend', 'other'].map(userId => ({ userId, amount: 3.33, splitType: 'equal' as const }));
    const { input: request } = input({
      original: legacy,
      originalSplits: legacySplits,
      changes: { description: 'Dinner out', amount: 10, paidBy: 'me' },
      splits: legacySplits,
      splitsChanged: false,
    });
    await updateExpense(request);
    expect(request.save).toHaveBeenCalledWith('expense-1', { description: 'Dinner out' }, undefined);
  });

  it('renames an expense the user only added, without its hidden split or touching Home', async () => {
    // Maya paid and is in the split with a friend; the user only added it, so
    // the split rows are hidden from them and load as an empty list.
    const addedForOthers = { ...original, paidBy: 'maya', createdBy: 'me' } as Expense;
    const { input: request, cache } = input({
      original: addedForOthers,
      originalSplits: [],
      changes: { description: 'Dinner out', amount: 30, paidBy: 'maya' },
      splits: [],
      splitsChanged: false,
    });
    await updateExpense(request);
    expect(request.save).toHaveBeenCalledWith('expense-1', { description: 'Dinner out' }, undefined);
    expect(cache.values.get('home')).toMatchObject([{ id: 'friend', balance: 15 }]);
  });

  it('passes a changed date through with the other changed fields', async () => {
    const { input: request } = input({
      changes: { description: 'Dinner', amount: 30, paidBy: 'me', date: 5, effectiveDate: '2026-03-01' },
      splits: originalSplits,
      splitsChanged: false,
    });
    await updateExpense(request);
    expect(request.save).toHaveBeenCalledWith('expense-1', { date: 5, effectiveDate: '2026-03-01' }, undefined);
  });

  it('sends the splits whenever the amount changes, even when they were flagged unchanged', async () => {
    const splits = [{ userId: 'me', amount: 20, splitType: 'equal' as const }, { userId: 'friend', amount: 20, splitType: 'equal' as const }];
    const { input: request } = input({ splits, splitsChanged: false });
    await updateExpense(request);
    expect(request.save).toHaveBeenCalledWith('expense-1', { description: 'Dinner out', amount: 40 }, splits);
  });

  it('refuses a new amount with splits that do not add up, before touching Home or closing', async () => {
    const { input: request, cache } = input({ splits: originalSplits, splitsChanged: false });
    await expect(updateExpense(request)).rejects.toThrow("The split doesn't add up to the total.");
    expect(request.save).not.toHaveBeenCalled();
    expect(request.navigateBack).not.toHaveBeenCalled();
    expect(cache.events).toEqual([]);
  });

  it('refuses changed splits that are a cent off the amount', async () => {
    const { input: request } = input({
      changes: { description: 'Dinner', amount: 10, paidBy: 'me' },
      splits: ['me', 'friend', 'other'].map(userId => ({ userId, amount: 3.33, splitType: 'equal' as const })),
    });
    await expect(updateExpense(request)).rejects.toBeInstanceOf(ExpenseWriteError);
    expect(request.save).not.toHaveBeenCalled();
  });

  it('restores Home and rethrows when saving fails', async () => {
    const { input: request, cache } = input({ save: vi.fn(async () => { throw new Error('offline'); }) });
    await expect(updateExpense(request)).rejects.toThrow('offline');
    expect(cache.values.get('home')).toEqual([expect.objectContaining({ balance: 15 })]);
    expect(cache.events.at(-1)).toBe('invalidate:home');
    expect(request.logActivity).not.toHaveBeenCalled();
  });

  it('reports follow-up failures without failing the saved edit', async () => {
    const { input: request } = input({ logActivity: vi.fn(async () => { throw new Error('activity down'); }) });
    await expect(updateExpense(request)).resolves.toBeUndefined();
    expect(request.warn).toHaveBeenCalledWith(expect.objectContaining({ message: 'activity down' }));
    expect(request.notify).not.toHaveBeenCalled();
  });
});

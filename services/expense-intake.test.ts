import { describe, expect, it, vi } from 'vitest';
import type { Expense } from '@/types/database';
import { submitExpense } from './expense-intake';
import { createQueryCacheAdapter } from './query-cache-adapter';

function createCache() {
  const values = new Map<string, unknown>();
  const events: string[] = [];
  const snapshots: { key: string; value: unknown }[] = [];

  const baseCache = {
    events,
    get<T>(key: string): T | undefined {
      return values.get(key) as T | undefined;
    },
    set<T>(key: string, updater: T | ((current: T | undefined) => T)): void {
      const current = values.get(key) as T | undefined;
      const next = typeof updater === 'function' ? (updater as (value: T | undefined) => T)(current) : updater;
      values.set(key, next);
      snapshots.push({ key, value: next });
      events.push(`set:${key}`);
    },
    async cancel(key: string): Promise<void> {
      events.push(`cancel:${key}`);
    },
    async invalidate(key: string): Promise<void> {
      events.push(`invalidate:${key}`);
    },
    seed<T>(key: string, value: T): void {
      values.set(key, value);
    },
  };

  return Object.assign(createQueryCacheAdapter(baseCache), { events, snapshots, seed: baseCache.seed });
}

const group = { id: 'group-1', name: 'Trip', createdAt: 0, updatedAt: 0 };
const user = { id: 'user-1', name: 'Alex', isActive: true, createdAt: 0 };

function expense(overrides: Partial<Expense> = {}): Expense {
  return {
    id: 'expense-1',
    groupId: group.id,
    description: 'Dinner',
    amount: 30,
    currency: 'USD',
    paidBy: user.id,
    createdBy: user.id,
    date: 1,
    createdAt: 1,
    updatedAt: 1,
    ...overrides,
  };
}

describe('submitExpense', () => {
  it.each([
    { payerId: 'user-1', expectedBalance: 15, payerSharesCost: true, caseName: 'the current User paid' },
    { payerId: 'user-2', expectedBalance: -15, payerSharesCost: true, caseName: 'another GroupMember paid' },
    { payerId: 'user-1', expectedBalance: 30, payerSharesCost: false, caseName: 'the payer is excluded from the split' },
  ])('replaces the optimistic Group expense without changing the projected balance when $caseName', async ({ payerId, expectedBalance, payerSharesCost }) => {
    const cache = createCache();
    cache.seed('home', [{ id: 'user-2', balance: 0 }]);
    cache.seed('group-detail', {
      group,
      expenses: [],
      members: [
        { id: 'member-1', groupId: group.id, userId: 'user-1', role: 'admin', joinedAt: 0, user },
        { id: 'member-2', groupId: group.id, userId: 'user-2', role: 'member', joinedAt: 0, user: { id: 'user-2', name: 'Blair', isActive: true, createdAt: 0 } },
      ],
      settlements: [],
      scopeTransfers: [],
      availableUsers: [],
      friendshipStatus: new Map(),
    });

    await submitExpense({
      target: { kind: 'group', groupId: group.id, memberIds: ['user-1', 'user-2'] },
      description: 'Dinner',
      amount: 30,
      currency: 'USD',
      date: 1,
      payerId,
      currentUser: user,
      currentUserId: user.id,
      splits: payerSharesCost ? [
        { userId: 'user-1', amount: 15, splitType: 'equal' },
        { userId: 'user-2', amount: 15, splitType: 'equal' },
      ] : [{ userId: 'user-2', amount: 30, splitType: 'equal' }],
      group,
      cache,
      keys: { home: 'home', groupDetail: 'group-detail', groups: 'groups', expenses: 'expenses', activity: 'activity' },
      save: vi.fn(async () => expense({ paidBy: payerId })),
      navigateBack: vi.fn(),
      logActivity: vi.fn(async () => undefined),
      warn: vi.fn(),
      now: () => 100,
    });

    const detail = cache.get<{ expenses: Expense[] }>('group-detail');
    expect(detail?.expenses.map(item => item.id)).toEqual(['expense-1']);
    expect(cache.get<{ balance: number }[]>('home')?.[0].balance).toBe(expectedBalance);
    expect(cache.snapshots
      .filter(snapshot => snapshot.key === 'group-detail')
      .map(snapshot => (snapshot.value as { expenses: Expense[] }).expenses.map(item => item.id))
    ).toEqual([['optimistic:100'], ['expense-1']]);
  });

  it('returns to Group Detail only after the expense is persisted', async () => {
    const cache = createCache();
    const navigateBack = vi.fn();
    let resolveSave!: (value: Expense) => void;
    const pendingSave = new Promise<Expense>(resolve => {
      resolveSave = resolve;
    });
    const save = vi.fn(() => pendingSave);

    const submission = submitExpense({
      target: { kind: 'group', groupId: group.id, memberIds: ['user-1', 'user-2'] },
      description: 'Dinner',
      amount: 30,
      currency: 'USD',
      date: 1,
      payerId: user.id,
      currentUser: user,
      currentUserId: user.id,
      splits: [
        { userId: 'user-1', amount: 15, splitType: 'equal' },
        { userId: 'user-2', amount: 15, splitType: 'equal' },
      ],
      group,
      cache,
      keys: { home: 'home', groupDetail: 'group-detail', groups: 'groups', expenses: 'expenses', activity: 'activity' },
      save,
      navigateBack,
      logActivity: vi.fn(async () => undefined),
      warn: vi.fn(),
      now: () => 100,
    });

    await vi.waitFor(() => expect(save).toHaveBeenCalledOnce());
    expect(navigateBack).not.toHaveBeenCalled();

    resolveSave(expense());
    await submission;
    expect(navigateBack).toHaveBeenCalledOnce();
  });

  it('navigates after persistence and reconciles the Home expense ID', async () => {
    const cache = createCache();
    const navigateBack = vi.fn(() => cache.events.push('navigate'));
    const save = vi.fn(async () => expense());
    cache.seed('home', [{ id: 'user-2', balance: 15, recentExpenses: [expense({ id: 'optimistic:100' })] }]);

    await submitExpense({
      target: { kind: 'group', groupId: group.id, memberIds: ['user-1', 'user-2'] },
      description: 'Dinner',
      amount: 30,
      currency: 'USD',
      date: 1,
      payerId: user.id,
      currentUser: user,
      currentUserId: user.id,
      splits: [
        { userId: 'user-1', amount: 15, splitType: 'equal' },
        { userId: 'user-2', amount: 15, splitType: 'equal' },
      ],
      group,
      cache,
      keys: { home: 'home', groupDetail: 'group-detail', groups: 'groups', expenses: 'expenses', activity: 'activity' },
      save,
      navigateBack,
      logActivity: vi.fn(async () => undefined),
      warn: vi.fn(),
      now: () => 100,
    });

    expect(navigateBack).toHaveBeenCalledOnce();
    expect(cache.events.indexOf('navigate')).toBeGreaterThan(cache.events.indexOf('set:group-detail'));
    expect(save).toHaveBeenCalledOnce();
    expect(cache.get<{ recentExpenses?: Expense[] }[]>('home')?.[0].recentExpenses?.[0].id).toBe('expense-1');
  });

  it('rolls back optimistic state and keeps the form open when persistence fails', async () => {
    const cache = createCache();
    const original = {
      group,
      expenses: [],
      members: [{ id: 'member-a', groupId: group.id, userId: user.id, role: 'admin', joinedAt: 0, user }],
      settlements: [],
      availableUsers: [],
      friendshipStatus: new Map(),
    };
    cache.seed('group-detail', original);
    const navigateBack = vi.fn();
    const persistenceError = new Error('write failed');

    await expect(submitExpense({
      target: { kind: 'group', groupId: group.id, memberIds: ['user-1', 'user-2'] },
      description: 'Dinner',
      amount: 30,
      currency: 'USD',
      date: 1,
      payerId: user.id,
      currentUser: user,
      currentUserId: user.id,
      splits: [{ userId: 'user-1', amount: 15, splitType: 'equal' }, { userId: 'user-2', amount: 15, splitType: 'equal' }],
      group,
      cache,
      keys: { home: 'home', groupDetail: 'group-detail', groups: 'groups', expenses: 'expenses', activity: 'activity' },
      save: vi.fn(async () => { throw persistenceError; }),
      navigateBack,
      logActivity: vi.fn(async () => undefined),
      warn: vi.fn(),
    })).rejects.toBe(persistenceError);

    expect(cache.get('group-detail')).toBe(original);
    expect(navigateBack).not.toHaveBeenCalled();
    expect(cache.events).toContain('invalidate:group-detail');
  });

  it('keeps the expense when activity logging fails after creation', async () => {
    const cache = createCache();
    const warn = vi.fn();

    await expect(submitExpense({
      target: { kind: 'group', groupId: group.id, memberIds: ['user-1', 'user-2'] },
      description: 'Dinner',
      amount: 30,
      currency: 'USD',
      date: 1,
      payerId: user.id,
      currentUser: user,
      currentUserId: user.id,
      splits: [{ userId: 'user-1', amount: 15, splitType: 'equal' }, { userId: 'user-2', amount: 15, splitType: 'equal' }],
      group,
      cache,
      keys: { home: 'home', groupDetail: 'group-detail', groups: 'groups', expenses: 'expenses', activity: 'activity' },
      save: vi.fn(async () => expense()),
      navigateBack: vi.fn(),
      logActivity: vi.fn(async () => { throw new Error('activity unavailable'); }),
      warn,
    })).resolves.toBeUndefined();

    expect(warn).toHaveBeenCalledTimes(1);
  });

  it('adds a friend expense to the friend detail list, keeps the server relationship, and invalidates it', async () => {
    const cache = createCache();
    const serverRelationship = {
      directBalance: 0,
      groupBalances: [],
      activity: [],
      totalsByCurrency: [],
    };
    cache.seed('friend-detail', {
      friend: { id: 'user-2', name: 'Blair', isActive: true, createdAt: 0, balance: 0 },
      expenses: [],
      activity: [],
      relationship: serverRelationship,
    });

    await submitExpense({
      target: { kind: 'friends', friendIds: ['user-2'] },
      description: 'Coffee',
      amount: 30,
      currency: 'USD',
      date: 1,
      payerId: user.id,
      currentUser: user,
      currentUserId: user.id,
      splits: [{ userId: 'user-1', amount: 15, splitType: 'equal' }, { userId: 'user-2', amount: 15, splitType: 'equal' }],
      cache,
      keys: { home: 'home', friendDetails: ['friend-detail'], groups: 'groups', expenses: 'expenses', activity: 'activity' },
      save: vi.fn(async () => expense({ id: 'friend-expense-1', groupId: undefined, description: 'Coffee' })),
      navigateBack: vi.fn(),
      logActivity: vi.fn(async () => undefined),
      warn: vi.fn(),
    });

    expect(cache.get<{ friend: { balance: number }; expenses: Expense[] }>('friend-detail')).toMatchObject({
      friend: { balance: 15 },
      expenses: [{ id: 'friend-expense-1', description: 'Coffee' }],
    });
    // Balances are not recomputed optimistically: the server relationship is
    // kept as-is and refetched through the friend detail invalidation.
    expect(cache.get<{ relationship: unknown }>('friend-detail')?.relationship).toBe(serverRelationship);
    expect(cache.events).toContain('invalidate:friend-detail');
  });

  it('leaves unseeded friend detail cache keys undefined instead of setting them to null', async () => {
    const cache = createCache();

    await submitExpense({
      target: { kind: 'friends', friendIds: ['user-2'] },
      description: 'Lunch',
      amount: 40,
      currency: 'USD',
      date: 1,
      payerId: user.id,
      currentUser: user,
      currentUserId: user.id,
      splits: [{ userId: 'user-1', amount: 20, splitType: 'equal' }, { userId: 'user-2', amount: 20, splitType: 'equal' }],
      cache,
      keys: { home: 'home', friendDetails: ['friend-detail-unseeded'], groups: 'groups', expenses: 'expenses', activity: 'activity' },
      save: vi.fn(async () => expense({ id: 'friend-expense-2', groupId: undefined, description: 'Lunch' })),
      navigateBack: vi.fn(),
      logActivity: vi.fn(async () => undefined),
      warn: vi.fn(),
    });

    expect(cache.get('friend-detail-unseeded')).toBeUndefined();
  });

  it('leaves unseeded group detail cache keys undefined instead of setting them to null', async () => {
    const cache = createCache();

    await submitExpense({
      target: { kind: 'group', groupId: group.id, memberIds: ['user-1', 'user-2'] },
      description: 'Snacks',
      amount: 20,
      currency: 'USD',
      date: 1,
      payerId: user.id,
      currentUser: user,
      currentUserId: user.id,
      splits: [{ userId: 'user-1', amount: 10, splitType: 'equal' }, { userId: 'user-2', amount: 10, splitType: 'equal' }],
      group,
      cache,
      keys: { home: 'home', groupDetail: 'group-detail-unseeded', groups: 'groups', expenses: 'expenses', activity: 'activity' },
      save: vi.fn(async () => expense({ id: 'group-expense-2', groupId: group.id, description: 'Snacks' })),
      navigateBack: vi.fn(),
      logActivity: vi.fn(async () => undefined),
      warn: vi.fn(),
    });

    expect(cache.get('group-detail-unseeded')).toBeUndefined();
  });
});

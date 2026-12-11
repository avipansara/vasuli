import { describe, expect, it } from 'vitest';
import {
  buildSplitPickerSections,
  deriveRecentSplitTargets,
  describeSplitTarget,
  joinFriendNames,
  sameSplitTarget,
  splitTargetKey,
  toggleFriendInDraft,
  type SplitTarget,
} from './split-target';

const ME = 'me';
const groups = [
  { id: 'goa', name: 'Goa Trip' },
  { id: 'flat', name: 'Flatmates' },
  { id: 'raj', name: 'Rajasthan Roadtrip' },
];
const friends = [
  { id: 'rahul', name: 'Rahul Mehta', email: 'rahul@example.com' },
  { id: 'priya', name: 'Priya', email: 'priya@example.com' },
  { id: 'aman', name: 'Aman', email: 'aman@example.com' },
  { id: 'neha', name: 'Neha', email: 'neha@example.com' },
];

describe('deriveRecentSplitTargets', () => {
  const base = { currentUserId: ME, groupIds: groups.map(g => g.id), friendIds: friends.map(f => f.id) };

  it('keeps newest-first order and drops repeats', () => {
    const targets = deriveRecentSplitTargets({
      ...base,
      source: {
        expenses: [
          { id: 'e1', groupId: 'goa' },
          { id: 'e2', groupId: null },
          { id: 'e3', groupId: 'goa' },
          { id: 'e4', groupId: null },
          { id: 'e5', groupId: 'flat' },
        ],
        splits: [
          { expenseId: 'e2', userId: ME },
          { expenseId: 'e2', userId: 'priya' },
          { expenseId: 'e2', userId: 'rahul' },
          { expenseId: 'e4', userId: 'rahul' },
          { expenseId: 'e4', userId: 'priya' },
        ],
      },
    });
    expect(targets).toEqual([
      { kind: 'group', groupId: 'goa' },
      { kind: 'friends', friendIds: ['priya', 'rahul'] },
      { kind: 'group', groupId: 'flat' },
    ]);
  });

  it('skips groups the user left and friend sets with a non-friend', () => {
    const targets = deriveRecentSplitTargets({
      ...base,
      source: {
        expenses: [
          { id: 'e1', groupId: 'old-group' },
          { id: 'e2' },
          { id: 'e3' },
        ],
        splits: [
          { expenseId: 'e2', userId: 'rahul' },
          { expenseId: 'e2', userId: 'stranger' },
          { expenseId: 'e3', userId: 'aman' },
        ],
      },
    });
    expect(targets).toEqual([{ kind: 'friends', friendIds: ['aman'] }]);
  });

  it('ignores a direct expense with only the current user in it', () => {
    const targets = deriveRecentSplitTargets({
      ...base,
      source: { expenses: [{ id: 'e1' }], splits: [{ expenseId: 'e1', userId: ME }] },
    });
    expect(targets).toEqual([]);
  });

  it('stops at the limit', () => {
    const targets = deriveRecentSplitTargets({
      ...base,
      limit: 2,
      source: {
        expenses: [{ id: 'a', groupId: 'goa' }, { id: 'b', groupId: 'flat' }, { id: 'c', groupId: 'raj' }],
        splits: [],
      },
    });
    expect(targets.map(splitTargetKey)).toEqual(['group:goa', 'group:flat']);
  });
});

describe('sameSplitTarget', () => {
  it('ignores friend order', () => {
    expect(sameSplitTarget(
      { kind: 'friends', friendIds: ['a', 'b'] },
      { kind: 'friends', friendIds: ['b', 'a'] },
    )).toBe(true);
    expect(sameSplitTarget({ kind: 'group', groupId: 'a' }, { kind: 'friends', friendIds: ['a'] })).toBe(false);
    expect(sameSplitTarget(null, null)).toBe(true);
  });
});

describe('joinFriendNames', () => {
  it('reads naturally for each count', () => {
    expect(joinFriendNames([])).toBe('');
    expect(joinFriendNames(['Rahul'])).toBe('Rahul');
    expect(joinFriendNames(['Rahul', 'Priya'])).toBe('Rahul & Priya');
    expect(joinFriendNames(['Rahul', 'Priya', 'Aman'])).toBe('Rahul, Priya & Aman');
    expect(joinFriendNames(['Rahul', 'Priya', 'Aman', 'Neha'])).toBe('Rahul, Priya & 2 others');
  });
});

describe('describeSplitTarget', () => {
  it('names a group and a friend set', () => {
    expect(describeSplitTarget({ kind: 'group', groupId: 'goa' }, groups, friends))
      .toEqual({ title: 'Goa Trip', subtitle: 'Group' });
    expect(describeSplitTarget({ kind: 'friends', friendIds: ['rahul', 'priya'] }, groups, friends))
      .toEqual({ title: 'Rahul Mehta & Priya', subtitle: '2 friends' });
    expect(describeSplitTarget({ kind: 'friends', friendIds: ['aman'] }, groups, friends))
      .toEqual({ title: 'Aman', subtitle: '1 friend' });
  });
});

describe('toggleFriendInDraft', () => {
  it('switches from a group to the tapped friend', () => {
    expect(toggleFriendInDraft({ kind: 'group', groupId: 'goa' }, 'rahul'))
      .toEqual({ kind: 'friends', friendIds: ['rahul'] });
  });

  it('adds and removes friends, clearing when the last one goes', () => {
    const one = toggleFriendInDraft(null, 'rahul');
    const two = toggleFriendInDraft(one, 'priya');
    expect(two).toEqual({ kind: 'friends', friendIds: ['rahul', 'priya'] });
    expect(toggleFriendInDraft(two, 'rahul')).toEqual({ kind: 'friends', friendIds: ['priya'] });
    expect(toggleFriendInDraft(one, 'rahul')).toBeNull();
  });
});

describe('buildSplitPickerSections', () => {
  const recents: SplitTarget[] = [
    { kind: 'group', groupId: 'goa' },
    { kind: 'friends', friendIds: ['rahul', 'priya'] },
  ];

  it('filters every section with one search', () => {
    const sections = buildSplitPickerSections({ query: 'ra', recents, groups, friends, selectedFriendIds: [] });
    expect(sections.recent.map(item => item.label.title)).toEqual(['Rahul Mehta & Priya']);
    expect(sections.groups.map(group => group.name)).toEqual(['Rajasthan Roadtrip']);
    expect(sections.friends.map(friend => friend.name)).toEqual(['Rahul Mehta']);
  });

  it('shows everything without a search', () => {
    const sections = buildSplitPickerSections({ query: '  ', recents, groups, friends, selectedFriendIds: [] });
    expect(sections.recent).toHaveLength(2);
    expect(sections.groups).toHaveLength(3);
    expect(sections.friends).toHaveLength(4);
    expect(sections.hiddenFriendCount).toBe(0);
  });

  it('caps a long friend list but keeps selected friends first', () => {
    const many = Array.from({ length: 30 }, (_, i) => ({ id: `f${i}`, name: `Friend ${i}`, email: `f${i}@example.com` }));
    const sections = buildSplitPickerSections({ query: '', recents: [], groups: [], friends: many, selectedFriendIds: ['f29'] });
    expect(sections.friends).toHaveLength(20);
    expect(sections.friends[0].id).toBe('f29');
    expect(sections.hiddenFriendCount).toBe(10);
  });
});

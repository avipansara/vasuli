import type { Group, User } from '@/types/database';
import { filterFriendsForExpenseSearch } from '@/utils/friend-search';

/** Who an expense is shared with: one group, or you and one or more friends. */
export type SplitTarget =
  | { kind: 'group'; groupId: string }
  | { kind: 'friends'; friendIds: string[] };

export type RecentSplitSource = {
  expenses: { id: string; groupId?: string | null }[];
  splits: { expenseId: string; userId: string }[];
};

export function splitTargetKey(target: SplitTarget): string {
  return target.kind === 'group'
    ? `group:${target.groupId}`
    : `friends:${[...target.friendIds].sort().join(',')}`;
}

export function sameSplitTarget(a: SplitTarget | null, b: SplitTarget | null): boolean {
  if (!a || !b) return a === b;
  return splitTargetKey(a) === splitTargetKey(b);
}

/**
 * The groups and friend sets the user added expenses with most recently,
 * newest first and without repeats. Expenses must arrive newest first. A
 * target is kept only while it can still be chosen: the group is still one of
 * the user's groups, and every friend is still a friend.
 */
export function deriveRecentSplitTargets({
  source,
  currentUserId,
  groupIds,
  friendIds,
  limit = 4,
}: {
  source: RecentSplitSource;
  currentUserId: string;
  groupIds: readonly string[];
  friendIds: readonly string[];
  limit?: number;
}): SplitTarget[] {
  const groups = new Set(groupIds);
  const friends = new Set(friendIds);
  const splitUsers = new Map<string, string[]>();
  for (const split of source.splits) {
    const users = splitUsers.get(split.expenseId) ?? [];
    users.push(split.userId);
    splitUsers.set(split.expenseId, users);
  }

  const seen = new Set<string>();
  const targets: SplitTarget[] = [];
  for (const expense of source.expenses) {
    if (targets.length >= limit) break;
    let target: SplitTarget | null = null;
    if (expense.groupId) {
      if (groups.has(expense.groupId)) target = { kind: 'group', groupId: expense.groupId };
    } else {
      const others = [...new Set(splitUsers.get(expense.id) ?? [])]
        .filter(userId => userId !== currentUserId)
        .sort();
      if (others.length > 0 && others.every(userId => friends.has(userId))) {
        target = { kind: 'friends', friendIds: others };
      }
    }
    if (!target) continue;
    const key = splitTargetKey(target);
    if (seen.has(key)) continue;
    seen.add(key);
    targets.push(target);
  }
  return targets;
}

/** "Rahul", "Rahul & Priya", "Rahul, Priya & Aman", "Rahul, Priya & 2 others". */
export function joinFriendNames(names: readonly string[]): string {
  if (names.length <= 1) return names[0] ?? '';
  if (names.length === 2) return `${names[0]} & ${names[1]}`;
  if (names.length === 3) return `${names[0]}, ${names[1]} & ${names[2]}`;
  return `${names[0]}, ${names[1]} & ${names.length - 2} others`;
}

export type SplitTargetLabel = { title: string; subtitle: string };

export function describeSplitTarget(
  target: SplitTarget,
  groups: readonly Pick<Group, 'id' | 'name'>[],
  friends: readonly Pick<User, 'id' | 'name'>[],
): SplitTargetLabel {
  if (target.kind === 'group') {
    const group = groups.find(item => item.id === target.groupId);
    return { title: group?.name || 'Selected group', subtitle: 'Group' };
  }
  const names = target.friendIds
    .map(id => friends.find(friend => friend.id === id)?.name)
    .filter((name): name is string => !!name);
  return {
    title: joinFriendNames(names) || 'Selected friends',
    subtitle: target.friendIds.length === 1 ? '1 friend' : `${target.friendIds.length} friends`,
  };
}

/** Picking a group replaces the whole selection; tapping it again keeps it. */
export function selectGroupInDraft(groupId: string): SplitTarget {
  return { kind: 'group', groupId };
}

/**
 * Tapping a friend adds or removes them. Starting from a group switches to
 * just that friend, and removing the last friend leaves nothing selected.
 */
export function toggleFriendInDraft(draft: SplitTarget | null, friendId: string): SplitTarget | null {
  if (!draft || draft.kind === 'group') return { kind: 'friends', friendIds: [friendId] };
  const friendIds = draft.friendIds.includes(friendId)
    ? draft.friendIds.filter(id => id !== friendId)
    : [...draft.friendIds, friendId];
  return friendIds.length > 0 ? { kind: 'friends', friendIds } : null;
}

export function isFriendInDraft(draft: SplitTarget | null, friendId: string): boolean {
  return draft?.kind === 'friends' && draft.friendIds.includes(friendId);
}

const matchesTerms = (text: string, query: string) => {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = text.toLowerCase();
  return terms.every(term => haystack.includes(term));
};

export type SplitPickerSections<G, F> = {
  recent: { target: SplitTarget; label: SplitTargetLabel }[];
  groups: G[];
  friends: F[];
  /** Friends matching the search beyond the ones shown. */
  hiddenFriendCount: number;
};

/**
 * Filters every section of the "Split with" sheet by one search. Friends are
 * capped so a long friend list stays quick to scroll; selected friends always
 * stay in view.
 */
export function buildSplitPickerSections<
  G extends Pick<Group, 'id' | 'name'>,
  F extends Pick<User, 'id' | 'name' | 'email'>,
>({
  query,
  recents,
  groups,
  friends,
  selectedFriendIds,
}: {
  query: string;
  recents: readonly SplitTarget[];
  groups: readonly G[];
  friends: readonly F[];
  selectedFriendIds: readonly string[];
}): SplitPickerSections<G, F> {
  const searching = query.trim().length > 0;
  const recent = recents
    .map(target => ({ target, label: describeSplitTarget(target, groups, friends) }))
    .filter(item => matchesTerms(item.label.title, query));
  const matchedGroups = groups.filter(group => matchesTerms(group.name, query));
  const matchedFriends = filterFriendsForExpenseSearch([...friends], query);
  const selected = matchedFriends.filter(friend => selectedFriendIds.includes(friend.id));
  const rest = matchedFriends.filter(friend => !selectedFriendIds.includes(friend.id));
  const cap = Math.max(searching ? 40 : 20, selected.length);
  const shownFriends = [...selected, ...rest].slice(0, cap);
  return {
    recent,
    groups: matchedGroups,
    friends: shownFriends,
    hiddenFriendCount: matchedFriends.length - shownFriends.length,
  };
}

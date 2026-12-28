import type { User } from '@/types/database';
import { getVisibleEmail } from '@/utils/validation';

type SearchableFriend = Pick<User, 'email' | 'name'>;

/** Whether the text contains every word of the query; an empty query matches. */
export function matchesTerms(text: string, query: string): boolean {
  const terms = query.trim().toLowerCase().split(/\s+/).filter(Boolean);
  const haystack = text.toLowerCase();
  return terms.every(term => haystack.includes(term));
}

export function filterFriendsForExpenseSearch<T extends SearchableFriend>(
  friends: T[],
  query: string
): T[] {
  return friends.filter(friend => matchesTerms(`${friend.name} ${getVisibleEmail(friend.email) ?? ''}`, query));
}

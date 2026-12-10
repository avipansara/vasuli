import { describe, expect, it } from 'vitest';

import { filterFriendsForExpenseSearch } from './friend-search';

const friends = [
  { name: 'Asha Patel', email: 'asha@example.com' },
  { name: 'Ben Rivera', email: 'ben.rivera@example.com' },
  { name: 'Casey Morgan' },
];

describe('filterFriendsForExpenseSearch', () => {

  it('requires every search term to match the same friend', () => {
    expect(filterFriendsForExpenseSearch(friends, 'ben example')).toEqual([friends[1]]);
    expect(filterFriendsForExpenseSearch(friends, 'ben asha')).toEqual([]);
  });
});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { FriendRelationshipTotal } from '@/services/friend-detail-service';

const mocks = vi.hoisted(() => ({
  getHomeSummaries: vi.fn(),
  deleteOr: vi.fn(),
  deleteInvitationsForRemovedFriendship: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: () => ({ delete: () => ({ or: mocks.deleteOr }) }),
  },
}));

vi.mock('@/services/user-service', () => ({ userService: {} }));

vi.mock('@/services/friend-summary-service', () => ({
  friendSummaryService: { getHomeSummaries: mocks.getHomeSummaries },
}));

vi.mock('@/services/invitation-service', () => ({
  invitationService: {
    deleteInvitationsForRemovedFriendship: mocks.deleteInvitationsForRemovedFriendship,
  },
}));

import { friendshipService } from '@/services/friendship-service';

function homeWith(friendId: string, totalsByCurrency: FriendRelationshipTotal[]) {
  return [{ id: friendId, relationship: { totalsByCurrency } }];
}

describe('friendshipService.remove balance guard', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mocks.deleteOr.mockResolvedValue({ error: null });
    mocks.deleteInvitationsForRemovedFriendship.mockResolvedValue(undefined);
  });

  it('blocks removal while the server relationship has an outstanding balance', async () => {
    mocks.getHomeSummaries.mockResolvedValue(homeWith('friend-1', [
      { currency: 'USD', amount: 0, direction: 'settled' },
      { currency: 'GBP', amount: 12.5, direction: 'you_are_owed' },
    ]));

    await expect(friendshipService.remove('me', 'friend-1'))
      .rejects.toThrow('Cannot remove friend. They owe you £12.50. Please settle up first.');
    expect(mocks.deleteOr).not.toHaveBeenCalled();
  });

  it('reports what the viewer owes in the outstanding currency', async () => {
    mocks.getHomeSummaries.mockResolvedValue(homeWith('friend-1', [
      { currency: 'USD', amount: -7.25, direction: 'you_owe' },
    ]));

    await expect(friendshipService.remove('me', 'friend-1'))
      .rejects.toThrow('Cannot remove friend. You owe them $7.25. Please settle up first.');
  });

  it('removes a friend whose every currency is settled', async () => {
    mocks.getHomeSummaries.mockResolvedValue(homeWith('friend-1', [
      { currency: 'USD', amount: 0, direction: 'settled' },
    ]));

    await friendshipService.remove('me', 'friend-1');

    expect(mocks.deleteInvitationsForRemovedFriendship).toHaveBeenCalledWith('me', 'friend-1');
    expect(mocks.deleteOr).toHaveBeenCalledTimes(1);
  });
});

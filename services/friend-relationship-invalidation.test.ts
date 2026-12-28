import { describe, expect, it, vi } from 'vitest';
import {
  invalidateFriendRelationshipSurfaces,
} from '@/services/friend-relationship-invalidation';

describe('friend relationship freshness contract', () => {
  it('invalidates Home and one Friend detail together', async () => {
    const queryClient = { invalidateQueries: vi.fn().mockResolvedValue(undefined) };

    await invalidateFriendRelationshipSurfaces(queryClient, 'current-user', 'friend-1');

    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['friends', 'home', 'current-user'],
    });
    expect(queryClient.invalidateQueries).toHaveBeenCalledWith({
      queryKey: ['friends', 'detail', 'current-user', 'friend-1'],
    });
  });
});

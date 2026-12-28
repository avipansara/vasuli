import { describe, expect, it } from 'vitest';
import { createFriendDetailModule } from './friend-detail-module';

const relationshipAdapter = {
  getRelationship: async () => ({ directBalance: 0, groupBalances: [], activity: [], totalsByCurrency: [] }),
};

describe('friend detail operation metadata wiring', () => {
  it('adds the authorized operation read into Friend detail data', async () => {
    const module = createFriendDetailModule({
      readAdapter: { getDetail: async () => ({
        friend: { id: 'friend', name: 'Friend', isActive: true, createdAt: 1, balance: 0 },
        expenses: [], activity: [],
      }) },
      relationshipAdapter,
      settlementOperationMetadataAdapter: {
        getByFriend: async () => [{ operationId: 'op-1', status: 'committed', createdAt: 10, requestedPaymentAmount: 7, fromUserId: 'friend', toUserId: 'actor' }],
      },
    });

    await expect(module.getDetail('actor', 'friend')).resolves.toMatchObject({
      settlementOperations: [{ operationId: 'op-1', requestedPaymentAmount: 7, fromUserId: 'friend' }],
    });
  });
});

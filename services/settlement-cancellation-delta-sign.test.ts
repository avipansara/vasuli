import { describe, expect, it } from 'vitest';
import { settlementModule } from '@/services/settlement-service';

// Dedicated cancellation surface: the full-settlement planner emits one
// `{groupId, amount, currency}` entry per nonzero group residual. The commit
// captures the signed effect from the settled snapshot. The read-model checks below pin the frozen legacy
// transfer rows only and are decoupled from the planner.

const currentUserId = 'current-user';
const friendId = 'friend-a';

describe('cancellation planner shape', () => {

  it('emits a participant-free cancellation for a receivable-like residual', () => {
    const plan = settlementModule.preview({
      currentUserId,
      friendId,
      currency: 'USD',
      amount: 12,
      directBalance: -22,
      groupBalances: [
        { groupId: 'trip', groupName: 'Trip', currency: 'USD', amount: 10, direction: 'you_are_owed' },
      ],
    });

    expect(plan.cancellations).toHaveLength(1);
    expect(plan.cancellations).toEqual([
      { groupId: 'trip', amount: 10, currency: 'USD' },
    ]);
  });

  it('emits a participant-free cancellation for a debt-like residual', () => {
    const plan = settlementModule.preview({
      currentUserId,
      friendId,
      currency: 'USD',
      amount: 10,
      directBalance: 25.5,
      groupBalances: [
        { groupId: 'group-decoy', groupName: 'Decoy', currency: 'USD', amount: -15.5, direction: 'you_owe' },
      ],
    });

    expect(plan.cancellations).toHaveLength(1);
    expect(plan.cancellations).toEqual([
      { groupId: 'group-decoy', amount: 15.5, currency: 'USD' },
    ]);
  });

});

import { beforeEach, describe, expect, it, vi } from 'vitest';
import { settlementCancellationService } from './settlement-cancellation-service';

const { rpc } = vi.hoisted(() => ({ rpc: vi.fn() }));
vi.mock('@/lib/supabase', () => ({ supabase: { rpc } }));

const row = {
  id: 'cancellation-1', operation_id: 'op-1', group_id: 'group-1', amount: 10,
  signed_group_balance_delta: -10, currency: 'USD', note: null, is_reversal: true,
  created_at: '2026-09-01T10:00:00Z', actor_user_id: 'actor', friend_user_id: 'friend',
};
const cancellation = {
  id: 'cancellation-1', operationId: 'op-1', groupId: 'group-1', amount: 10,
  signedGroupBalanceDelta: -10, currency: 'USD', note: undefined, isReversal: true,
  createdAt: Date.parse('2026-09-01T10:00:00Z'), actorUserId: 'actor', friendUserId: 'friend',
};

describe('settlement cancellation reads', () => {
  beforeEach(() => rpc.mockReset());

  it.each([
    ['getByFriend', 'get_friend_cancellations', { p_friend_id: 'id-1' }],
    ['getByGroup', 'get_group_cancellations', { p_group_id: 'id-1' }],
  ] as const)('%s maps the signed effect and the settling pair', async (method, fn, args) => {
    rpc.mockResolvedValueOnce({ data: [row], error: null });

    await expect(settlementCancellationService[method]('id-1')).resolves.toStrictEqual([cancellation]);
    expect(rpc).toHaveBeenCalledWith(fn, args);
  });

  it('passes read errors on', async () => {
    const error = new Error('permission denied');
    rpc.mockResolvedValueOnce({ data: null, error });

    await expect(settlementCancellationService.getByFriend('id-1')).rejects.toBe(error);
  });
});

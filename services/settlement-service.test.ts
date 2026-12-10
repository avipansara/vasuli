import { describe, expect, it, vi, beforeEach } from 'vitest';
import { QueryClient } from '@tanstack/react-query';
import type { User, Settlement } from '@/types/database';
import type { FriendGroupBalanceSummary } from '@/services/friend-detail-service';
import { settlementModule, settlementService } from '@/services/settlement-service';
import { queryKeys } from '@/services/query-keys';

const rpc = vi.hoisted(() => vi.fn());
const logSettlementCreated = vi.hoisted(() => vi.fn());

vi.mock('@/lib/supabase', () => ({
  supabase: { rpc },
}));

vi.mock('@/services/activity-service', () => ({
  activityService: {
    logSettlementCreated,
  },
}));


const currentUser: User = {
  id: 'current-user',
  name: 'Current User',
  email: 'current@example.com',
  isActive: true,
  createdAt: Date.now(),
};

const friend: User = {
  id: 'friend-a',
  name: 'Friend A',
  email: 'friend@example.com',
  isActive: true,
  createdAt: Date.now(),
};

const settlement = (input: Partial<Settlement>): Settlement => ({
  id: input.id ?? 'settlement',
  operationId: input.operationId,
  groupId: input.groupId,
  fromUserId: input.fromUserId ?? 'current-user',
  toUserId: input.toUserId ?? 'friend-a',
  amount: input.amount ?? 0,
  currency: input.currency ?? 'USD',
  date: input.date ?? Date.parse('2026-08-18T03:00:00.000Z'),
  notes: input.notes,
  createdAt: input.createdAt ?? Date.parse('2026-08-18T03:00:00.000Z'),
});

const rawSettlement = (input: Partial<{
  id: string;
  groupId: string | null;
  fromUserId: string;
  toUserId: string;
  amount: number;
  currency: string;
  date: string;
  createdAt: string;
}>) => ({
  id: input.id ?? 'settlement',
  groupId: input.groupId ?? null,
  fromUserId: input.fromUserId ?? 'current-user',
  toUserId: input.toUserId ?? 'friend-a',
  amount: input.amount ?? 0,
  currency: input.currency ?? 'USD',
  date: input.date ?? '2026-08-18T03:00:00.000Z',
  createdAt: input.createdAt ?? '2026-08-18T03:00:00.000Z',
});

const groupBalances: FriendGroupBalanceSummary[] = [
  {
    groupId: 'group-1',
    groupName: 'Trip',
    currency: 'USD',
    amount: -20,
    direction: 'you_owe',
    lastActivityAt: 10,
  },
];

describe('settlementModule.preview', () => {

  it('returns no writes for a naturally zero overall balance', () => {
    expect(settlementModule.preview({
      currentUserId: 'current-user', friendId: 'friend-a', currency: 'USD', amount: 0,
      directBalance: 8,
      groupBalances: [{ groupId: 'group-1', groupName: 'Test Group', currency: 'USD', amount: -8, direction: 'you_owe' }],
    })).toEqual({ allocations: [], cancellations: [] });
  });

  it('keeps opposing scopes unchanged for a partial payment', () => {
    expect(settlementModule.preview({
      currentUserId: 'current-user',
      friendId: 'friend-a',
      currency: 'USD',
      amount: 20,
      directBalance: -20,
      groupBalances: [
        { groupId: 'trip', groupName: 'Test Group', currency: 'USD', amount: 5, direction: 'you_are_owed' },
        { groupId: 'roommates', groupName: 'Test Group', currency: 'USD', amount: -8, direction: 'you_owe' },
      ],
    })).toEqual({
      cancellations: [],
      allocations: [{
        groupId: undefined,
        fromUserId: 'current-user',
        toUserId: 'friend-a',
        amount: 20,
        currency: 'USD',
      }],
    });
  });

  it('emits a participant-free cancellation for a negative group balance', () => {
    const plan = settlementModule.preview({
      currentUserId: 'current-user',
      friendId: 'friend-a',
      currency: 'USD',
      amount: 12,
      directBalance: 22,
      groupBalances: [{
        groupId: 'trip', groupName: 'Test Group', currency: 'USD', amount: -10, direction: 'you_owe',
      }],
    });
    expect(plan).toMatchObject({
      allocations: [{ groupId: undefined, fromUserId: 'friend-a', toUserId: 'current-user', amount: 12 }],
    });
    expect(plan.cancellations).toEqual([{ groupId: 'trip', amount: 10, currency: 'USD' }]);
  });

  it('allocates across multiple groups and cancels every residual scope on full payment', () => {
    expect(settlementModule.preview({
      currentUserId: 'current-user',
      friendId: 'friend-a',
      currency: 'USD',
      amount: 5,
      directBalance: -2,
      groupBalances: [
        { groupId: 'large-debt', groupName: 'Large', currency: 'USD', amount: -3, direction: 'you_owe' },
        { groupId: 'small-debt', groupName: 'Small', currency: 'USD', amount: -1, direction: 'you_owe' },
        { groupId: 'receivable', groupName: 'Receivable', currency: 'USD', amount: 1, direction: 'you_are_owed' },
      ],
    })).toMatchObject({
      allocations: [
        { groupId: undefined, fromUserId: 'current-user', toUserId: 'friend-a', amount: 2 },
        { groupId: 'small-debt', fromUserId: 'current-user', toUserId: 'friend-a', amount: 1 },
        { groupId: 'large-debt', fromUserId: 'current-user', toUserId: 'friend-a', amount: 2 },
      ],
      cancellations: [
        { groupId: 'receivable', amount: 1, currency: 'USD' },
        { groupId: 'large-debt', amount: 1, currency: 'USD' },
      ],
    });
  });

  it('rejects amounts above the absolute overall balance', () => {
    expect(() => settlementModule.preview({ currentUserId: 'current-user', friendId: 'friend-a', currency: 'USD', amount: 13, directBalance: -22, groupBalances: [{ groupId: 'group-1', groupName: 'Test Group', currency: 'USD', amount: 10, direction: 'you_are_owed' }] })).toThrow(/exceed/i);
  });

  it('uses group UUID order when outstanding amounts tie in cents', () => {
    expect(settlementModule.preview({
      currentUserId: 'current-user', friendId: 'friend-a', currency: 'USD', amount: 3,
      directBalance: 0,
      groupBalances: [
        { groupId: 'zzz-group', groupName: 'Later', currency: 'USD', amount: 2.001, direction: 'you_are_owed' },
        { groupId: 'aaa-group', groupName: 'Earlier', currency: 'USD', amount: 2.004, direction: 'you_are_owed' },
      ],
    }).allocations).toMatchObject([
      { groupId: 'aaa-group', amount: 2 },
      { groupId: 'zzz-group', amount: 1 },
    ]);
  });

});

describe('settlementModule.reverse', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('reverses an operation and invalidates relationship caches', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        operationId: 'operation-1',
        status: 'reversed',
        reversedAt: '2026-08-18T04:00:00.000Z',
        reused: false,
      },
      error: null,
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');

    const result = await settlementModule.reverse({
      operationId: 'operation-1',
      expectedBalance: 15,
      currentUserId: currentUser.id,
      friendId: 'friend-a',
      queryClient,
    });

    expect(result).toEqual({
      operationId: 'operation-1',
      status: 'reversed',
      reversedAt: Date.parse('2026-08-18T04:00:00.000Z'),
      reused: false,
    });

    expect(rpc).toHaveBeenCalledWith('reverse_settlement_operation', {
      p_operation_id: 'operation-1',
      p_expected_balance: 15,
    });

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.friends.home(currentUser.id) });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.friends.detail(currentUser.id, 'friend-a') });

    invalidateSpy.mockRestore();
  });

  it('maps a cancellation-plan rejection to invalid_input with user-safe copy', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'SETTLEMENT_TRANSFER_INVALID' },
    });

    const error = await settlementService.commit({
      paymentIntentId: 'intent-cancellation-invalid',
      friendId: 'friend-a',
      amount: 30,
      currency: 'USD',
      date: Date.parse('2026-08-18T03:00:00.000Z'),
      expectedBalance: 30,
      allocations: [],
    }).then(() => null, (failure: unknown) => failure);

    expect(error).toMatchObject({ code: 'invalid_input' });
    expect(error instanceof Error ? error.message : String(error)).toMatch(/balance cancellation/i);
  });
});

describe('settlementModule.commit', () => {
  beforeEach(() => {
    rpc.mockReset();
    logSettlementCreated.mockReset();
  });

  it('commits the planned allocations and returns one allocation receipt', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        paymentIntentId: 'intent-1',
        reused: false,
        committedAt: '2026-08-18T03:00:00.000Z',
        totalAmount: 30,
        currency: 'USD',
        direction: 'you_paid_friend',
        settlements: [
          rawSettlement({ id: 'direct-settlement', amount: 10 }),
          rawSettlement({ id: 'group-settlement', groupId: 'group-1', amount: 20 }),
        ],
      },
      error: null,
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await expect(settlementModule.commit({
      currentUserId: currentUser.id,
      friendId: 'friend-a',
      paymentIntentId: 'intent-1',
      amount: 30,
      currency: 'USD',
      date: Date.parse('2026-08-18T03:00:00.000Z'),
      expectedBalance: -30,
      directBalance: -10,
      groupBalances,
      friend,
      currentUser,
      queryClient,
    })).resolves.toEqual({
      paymentIntentId: 'intent-1',
      reused: false,
      committedAt: Date.parse('2026-08-18T03:00:00.000Z'),
      totalAmount: 30,
      currency: 'USD',
      direction: 'you_paid_friend',
      settlements: [
        settlement({ id: 'direct-settlement', amount: 10 }),
        settlement({ id: 'group-settlement', groupId: 'group-1', amount: 20 }),
      ],
      mode: 'all_balances',
      affectedGroupIds: ['group-1'],
      cancellations: [],
    });

    expect(rpc).toHaveBeenCalledTimes(1);
    expect(rpc).toHaveBeenCalledWith('commit_settlement_operation', {
      p_payment_intent_id: 'intent-1',
      p_friend_id: 'friend-a',
      p_group_id: null,
      p_mode: 'all_balances',
      p_amount: 30,
      p_currency: 'USD',
      p_date: '2026-08-18T03:00:00.000Z',
      p_expected_balance: -30,
      p_allocations: [
        {
          groupId: undefined,
          fromUserId: 'current-user',
          toUserId: 'friend-a',
          amount: 10,
          currency: 'USD',
        },
        {
          groupId: 'group-1',
          fromUserId: 'current-user',
          toUserId: 'friend-a',
          amount: 20,
          currency: 'USD',
        },
      ],
      p_cancellations: [],
    });
  });

  it('does not persist when planning rejects the combined payment', async () => {
    await expect(settlementModule.commit({
      currentUserId: currentUser.id,
      friendId: 'friend-a',
      paymentIntentId: 'intent-1',
      amount: 30,
      currency: 'USD',
      date: Date.parse('2026-08-18T03:00:00.000Z'),
      expectedBalance: -30,
      directBalance: -10,
      groupBalances: [{ ...groupBalances[0], currency: 'EUR' }],
      friend,
      currentUser,
      queryClient: new QueryClient(),
    })).rejects.toThrow(/currenc/i);

    expect(rpc).not.toHaveBeenCalled();
  });

  it('commits cancellation when direct and group balances point in opposite directions', async () => {
    rpc.mockResolvedValueOnce({ data: {
      paymentIntentId: 'intent-opposite', reused: false, committedAt: '2026-08-18T03:00:00.000Z',
      totalAmount: 2, currency: 'USD', direction: 'friend_paid_you', settlements: [],
    }, error: null });
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await settlementModule.commit({
      currentUserId: currentUser.id,
      friendId: 'friend-a',
      paymentIntentId: 'intent-opposite',
      amount: 2,
      currency: 'USD',
      date: Date.parse('2026-08-18T03:00:00.000Z'),
      expectedBalance: 2,
      directBalance: 10,
      groupBalances: [{
        groupId: 'group-1',
        groupName: 'Test Group',
        currency: 'USD',
        amount: -8,
        direction: 'you_owe',
      }],
      friend,
      currentUser,
      queryClient,
    });
    expect(rpc).toHaveBeenCalledWith('commit_settlement_operation', expect.objectContaining({
      p_cancellations: [{ groupId: 'group-1', amount: 8, currency: 'USD' }],
    }));
  });

  it('logs activity, updates group read model, and invalidates caches for a new receipt', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        paymentIntentId: 'intent-effects',
        reused: false,
        committedAt: '2026-08-18T03:00:00.000Z',
        totalAmount: 30,
        currency: 'USD',
        direction: 'you_paid_friend',
        settlements: [{
          id: 'settlement-1',
          groupId: 'group-1',
          fromUserId: 'current-user',
          toUserId: 'friend-a',
          amount: 30,
          currency: 'USD',
          date: '2026-08-18T03:00:00.000Z',
          createdAt: '2026-08-18T03:00:00.000Z',
        }],
        affectedGroupIds: ['group-1'],
        transfers: [],
      },
      error: null,
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const invalidateSpy = vi.spyOn(queryClient, 'invalidateQueries');
    const setDataSpy = vi.spyOn(queryClient, 'setQueryData');

    await settlementModule.commit({
      currentUserId: currentUser.id,
      friendId: 'friend-a',
      paymentIntentId: 'intent-effects',
      amount: 30,
      currency: 'USD',
      date: Date.parse('2026-08-18T03:00:00.000Z'),
      expectedBalance: -30,
      directBalance: -30,
      groupBalances: [],
      friend,
      currentUser,
      queryClient,
    });

    expect(logSettlementCreated).toHaveBeenCalledTimes(1);
    expect(setDataSpy).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData(queryKeys.groups.detail(currentUser.id, 'group-1'))).toBeUndefined();
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.friends.home(currentUser.id) });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.friends.detail(currentUser.id, 'friend-a') });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.groups.list(currentUser.id) });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: queryKeys.activity.list(currentUser.id) });

    invalidateSpy.mockRestore();
    setDataSpy.mockRestore();
  });

  it('does not log activity for a reused receipt', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        paymentIntentId: 'intent-reused',
        reused: true,
        committedAt: '2026-08-18T03:00:00.000Z',
        totalAmount: 30,
        currency: 'USD',
        direction: 'you_paid_friend',
        settlements: [{
          id: 'settlement-1',
          groupId: 'group-1',
          fromUserId: 'current-user',
          toUserId: 'friend-a',
          amount: 30,
          currency: 'USD',
          date: '2026-08-18T03:00:00.000Z',
          createdAt: '2026-08-18T03:00:00.000Z',
        }],
        affectedGroupIds: ['group-1'],
        transfers: [],
      },
      error: null,
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await settlementModule.commit({
      currentUserId: currentUser.id,
      friendId: 'friend-a',
      paymentIntentId: 'intent-reused',
      amount: 30,
      currency: 'USD',
      date: Date.parse('2026-08-18T03:00:00.000Z'),
      expectedBalance: -30,
      directBalance: -30,
      groupBalances: [],
      friend,
      currentUser,
      queryClient,
    });

    expect(logSettlementCreated).not.toHaveBeenCalled();
  });

  it('maps a stale balance RPC error to a typed CombinedSettlementError', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'SETTLEMENT_STALE_BALANCE' },
    });

    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await expect(settlementModule.commit({
      currentUserId: currentUser.id,
      friendId: 'friend-a',
      paymentIntentId: 'intent-stale',
      amount: 10,
      currency: 'USD',
      date: Date.parse('2026-08-18T03:00:00.000Z'),
      expectedBalance: -10,
      directBalance: -10,
      groupBalances: [],
      friend,
      currentUser,
      queryClient,
    })).rejects.toMatchObject({ code: 'stale_balance' });

    expect(logSettlementCreated).not.toHaveBeenCalled();
  });

  it('rejects a zero-net settlement instead of committing an operation', async () => {
    const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false } } });

    await expect(settlementModule.commit({
      currentUserId: currentUser.id,
      friendId: 'friend-a',
      paymentIntentId: 'intent-zero-net',
      amount: 0,
      currency: 'USD',
      date: Date.parse('2026-08-18T03:00:00.000Z'),
      expectedBalance: 0,
      directBalance: 8,
      groupBalances: [{
        groupId: 'group-1',
        groupName: 'Test Group',
        currency: 'USD',
        amount: -8,
        direction: 'you_owe',
      }],
      friend,
      currentUser,
      queryClient,
    })).rejects.toMatchObject({ code: 'invalid_input' });

    expect(rpc).not.toHaveBeenCalled();
  });

});

describe('settlementService.commit adapter', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('maps unknown RPC failures to a retryable transient outcome', async () => {
    rpc.mockResolvedValueOnce({ data: null, error: new Error('network unavailable') });

    await expect(settlementService.commit({
      paymentIntentId: 'intent-2',
      friendId: 'friend-a',
      amount: 30,
      currency: 'USD',
      date: Date.parse('2026-08-18T03:00:00.000Z'),
      expectedBalance: 30,
      allocations: [],
    })).rejects.toMatchObject({ code: 'transient' });
  });

  it('rejects a zero amount before calling the database', async () => {
    await expect(settlementService.commit({
      paymentIntentId: 'intent-zero',
      friendId: 'friend-a',
      amount: 0,
      currency: 'USD',
      date: Date.parse('2026-08-18T03:00:00.000Z'),
      expectedBalance: 0,
      allocations: [],
    })).rejects.toMatchObject({ code: 'invalid_input' });

    expect(rpc).not.toHaveBeenCalled();
  });
});

describe('settlementService.reverse adapter', () => {
  beforeEach(() => {
    rpc.mockReset();
  });

  it('maps an unauthorized reversal to the shared settlement error', async () => {
    rpc.mockResolvedValueOnce({
      data: null,
      error: { message: 'SETTLEMENT_REVERSAL_UNAUTHORIZED' },
    });

    await expect(settlementService.reverse('operation-2', 0)).rejects.toMatchObject({
      code: 'unauthorized',
    });
  });

  it('rejects a reversal receipt with an invalid timestamp', async () => {
    rpc.mockResolvedValueOnce({
      data: {
        operationId: 'operation-3',
        status: 'reversed',
        reversedAt: 'not-a-date',
        reused: false,
      },
      error: null,
    });

    await expect(settlementService.reverse('operation-3', 0)).rejects.toThrow(/invalid receipt/i);
  });
});

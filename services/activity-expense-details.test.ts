import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  rpc: vi.fn(),
  insert: vi.fn(),
}));

vi.mock('@/lib/supabase', () => ({
  supabase: {
    rpc: mocks.rpc,
    from: () => ({
      insert: (row: unknown) => {
        mocks.insert(row);
        return {
          select: () => ({
            single: async () => ({
              data: { id: 'a1', created_at: '2026-12-10T00:00:00Z', ...(row as object) },
              error: null,
            }),
          }),
        };
      },
    }),
  },
}));

// The mocked Supabase boundary must be registered before importing the service.
// eslint-disable-next-line import/first
import { activityService } from '@/services/activity-service';

const feedRow = (overrides: Record<string, unknown>) => ({
  id: 'a1',
  type: 'expense_created',
  user_id: 'me',
  user_name: 'Me',
  target_id: 'e1',
  group_id: null,
  group_name: null,
  description: 'Dosa',
  amount: 20,
  metadata: null,
  created_at: '2026-12-10T10:00:00Z',
  ...overrides,
});

const detailsRow = {
  expense_id: 'e1',
  paid_by: 'me',
  payer_name: 'Me',
  total_amount: '20.00',
  currency: 'USD',
  category: null,
  has_receipt: true,
  has_notes: false,
  split_count: 2,
  other_participant_names: ['Priya'],
  other_participant_ids: ['priya'],
  other_participant_count: 1,
  viewer_net: '10.00',
  viewer_involved: true,
  is_deleted: false,
};

describe('activityService.getUserActivities expense details', () => {
  beforeEach(() => {
    mocks.rpc.mockReset();
    mocks.insert.mockReset();
  });

  it('asks once per page for the expense ids and attaches the viewer details', async () => {
    mocks.rpc
      .mockResolvedValueOnce({
        data: [
          feedRow({}),
          feedRow({ id: 'a2', type: 'expense_updated', description: 'Updated: Dosa' }),
          feedRow({ id: 'a3', type: 'settlement_created', target_id: 's1', description: 'You paid Priya' }),
        ],
        error: null,
      })
      .mockResolvedValueOnce({ data: [detailsRow], error: null });

    const activities = await activityService.getUserActivities(20, 0, '');

    expect(mocks.rpc).toHaveBeenNthCalledWith(2, 'get_activity_expense_details', { p_expense_ids: ['e1'] });
    expect(activities[0].expenseDetails).toEqual({
      paidBy: 'me',
      payerName: 'Me',
      totalAmount: 20,
      currency: 'USD',
      category: undefined,
      hasReceipt: true,
      hasNotes: false,
      splitCount: 2,
      otherParticipantNames: ['Priya'],
      otherParticipantIds: ['priya'],
      otherParticipantCount: 1,
      viewerNet: 10,
      viewerInvolved: true,
      isDeleted: false,
    });
    expect(activities[1].expenseDetails).toBe(activities[0].expenseDetails);
    expect(activities[2].expenseDetails).toBeUndefined();
  });

  it('reads participant ids as empty from a server without the column', async () => {
    const { other_participant_ids: _omitted, ...olderRow } = detailsRow;
    mocks.rpc
      .mockResolvedValueOnce({ data: [feedRow({})], error: null })
      .mockResolvedValueOnce({ data: [olderRow], error: null });

    const activities = await activityService.getUserActivities(20, 0, '');

    expect(activities[0].expenseDetails?.otherParticipantIds).toEqual([]);
  });

  it('keeps the feed when the details lookup fails', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    mocks.rpc
      .mockResolvedValueOnce({ data: [feedRow({})], error: null })
      .mockResolvedValueOnce({ data: null, error: { message: 'boom' } });

    const activities = await activityService.getUserActivities(20, 0, '');

    expect(activities).toHaveLength(1);
    expect(activities[0].expenseDetails).toBeUndefined();
    warn.mockRestore();
  });

  it('skips the lookup when a page has no expense activity', async () => {
    mocks.rpc.mockResolvedValueOnce({ data: [feedRow({ type: 'member_added', target_id: 'g1' })], error: null });

    await activityService.getUserActivities(20, 0, '');

    expect(mocks.rpc).toHaveBeenCalledTimes(1);
  });
});

describe('activityService.logExpenseUpdated', () => {
  it('stores participants and changes as a jsonb object', async () => {
    await activityService.logExpenseUpdated({
      expenseId: 'e1',
      userId: 'me',
      userName: 'Me',
      description: 'Groceries',
      amount: 48,
      participantIds: ['me', 'priya'],
      changes: [{ field: 'amount', from: 42, to: 48 }],
    });

    expect(mocks.insert).toHaveBeenCalledWith(expect.objectContaining({
      type: 'expense_updated',
      description: 'Updated: Groceries',
      metadata: { participantIds: ['me', 'priya'], changes: [{ field: 'amount', from: 42, to: 48 }] },
    }));
  });
});

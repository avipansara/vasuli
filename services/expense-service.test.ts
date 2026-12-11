import { beforeEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => {
  const getSession = vi.fn()
  const rpc = vi.fn()
  const from = vi.fn()
  const expenseSingle = vi.fn()
  const expenseFetchSingle = vi.fn()
  const expenseInsert = vi.fn()
  const expenseUpdate = vi.fn()
  const expenseUpdateEq = vi.fn()
  const occurrenceFirstEq = vi.fn()
  const occurrenceSecondEq = vi.fn()
  const occurrenceMaybeSingle = vi.fn()
  const splitSelect = vi.fn()
  const splitsInsert = vi.fn()
  const linkAuthUserToProfile = vi.fn()
  const logExpenseDeleted = vi.fn()

  return {
    getSession,
    rpc,
    from,
    expenseSingle,
    expenseFetchSingle,
    expenseInsert,
    expenseUpdate,
    expenseUpdateEq,
    occurrenceFirstEq,
    occurrenceSecondEq,
    occurrenceMaybeSingle,
    splitSelect,
    splitsInsert,
    linkAuthUserToProfile,
    logExpenseDeleted,
  }
})

vi.mock('@/lib/supabase', () => ({
  supabase: {
    auth: {
      getSession: mocks.getSession,
    },
    rpc: mocks.rpc,
    from: mocks.from,
  },
}))

vi.mock('@/services/auth-profile-service', () => ({
  linkAuthUserToProfile: mocks.linkAuthUserToProfile,
}))

vi.mock('@/services/activity-service', () => ({
  activityService: {
    logExpenseDeleted: mocks.logExpenseDeleted,
  },
}))

import { expenseService } from '@/services/expense-service'

describe('expenseService.create auth bridge', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.getSession.mockResolvedValue({
      data: {
        session: {
          user: {
            id: 'auth-user-id',
            email: 'current@example.com',
            user_metadata: { name: 'Current User' },
          },
        },
      },
    })
    mocks.linkAuthUserToProfile.mockResolvedValue({
      user: {
        id: 'current-user-id',
        name: 'Current User',
        email: 'current@example.com',
        isActive: true,
        createdAt: 1,
      },
      created: false,
    })
    mocks.expenseSingle.mockResolvedValue({
      data: {
        id: 'expense-id',
        group_id: null,
        description: 'Lunch',
        amount: 12,
        currency: 'USD',
        paid_by: 'current-user-id',
        category: null,
        date: '2026-01-01T00:00:00.000Z',
        image_url: null,
        notes: null,
        created_at: '2026-01-01T00:00:00.000Z',
        updated_at: '2026-01-01T00:00:00.000Z',
      },
      error: null,
    })
    mocks.splitsInsert.mockResolvedValue({ error: null })
    mocks.from.mockImplementation((table: string) => {
      if (table === 'expenses') {
        return {
          select: () => ({
            eq: mocks.occurrenceFirstEq.mockImplementation(() => ({
              eq: mocks.occurrenceSecondEq.mockImplementation(() => ({ maybeSingle: mocks.occurrenceMaybeSingle })),
            })),
          }),
          insert: mocks.expenseInsert.mockImplementation(() => ({
            select: () => ({
              single: mocks.expenseSingle,
            }),
          })),
        }
      }

      if (table === 'expense_splits') {
        return {
          insert: mocks.splitsInsert,
        }
      }

      return {}
    })
  })

  it('links the Supabase Auth session before inserting an expense', async () => {
    mocks.getSession.mockResolvedValueOnce({
      data: {
        session: {
          user: {
            id: 'auth-user-id',
            email: 'current@example.com',
            user_metadata: { name: 'Current User' },
          },
        },
      },
    })

    await expenseService.create({
      description: 'Lunch',
      amount: 12,
      currency: 'USD',
      paidBy: 'current-user-id',
      date: Date.parse('2026-01-01T00:00:00.000Z'),
    }, [])

    expect(mocks.linkAuthUserToProfile).toHaveBeenCalledWith({
      authUserId: 'auth-user-id',
      email: 'current@example.com',
      name: 'Current User',
    })
    expect(mocks.expenseSingle).toHaveBeenCalled()
    expect(mocks.expenseInsert).toHaveBeenCalledWith(expect.objectContaining({
      date: '2026-01-01T00:00:00.000Z',
    }))
  })

  it('rejects a mismatched Supabase Auth session before inserting', async () => {
    mocks.getSession.mockResolvedValueOnce({
      data: {
        session: {
          user: {
            id: 'other-auth-user-id',
            email: 'other@example.com',
            user_metadata: {},
          },
        },
      },
    })
    mocks.linkAuthUserToProfile.mockResolvedValueOnce({
      user: {
        id: 'other-public-user-id',
        name: 'Other User',
        email: 'other@example.com',
        isActive: true,
        createdAt: 1,
      },
      created: false,
    })

    await expect(expenseService.create({
      description: 'Lunch',
      amount: 12,
      currency: 'USD',
      paidBy: 'current-user-id',
      date: Date.parse('2026-01-01T00:00:00.000Z'),
    }, [])).rejects.toThrow('Supabase Auth session does not match the current app user.')

    expect(mocks.expenseSingle).not.toHaveBeenCalled()
  })

  it('confirms a recurring occurrence only when the server returns its rule and due date', async () => {
    mocks.occurrenceMaybeSingle.mockResolvedValueOnce({ data: { id: 'posted-expense-id' }, error: null })

    await expect(expenseService.hasRecurringOccurrence('rule-id', '2026-09-29')).resolves.toBe(true)

    expect(mocks.from).toHaveBeenCalledWith('expenses')
    expect(mocks.occurrenceFirstEq).toHaveBeenCalledWith('recurring_rule_id', 'rule-id')
    expect(mocks.occurrenceSecondEq).toHaveBeenCalledWith('scheduled_for', '2026-09-29')
  })

  it('keeps a due-today rule waiting while no occurrence exists on the server', async () => {
    mocks.occurrenceMaybeSingle.mockResolvedValueOnce({ data: null, error: null })

    await expect(expenseService.hasRecurringOccurrence('rule-id', '2026-09-29')).resolves.toBe(false)
  })

  it('requires a Supabase Auth session before inserting', async () => {
    mocks.getSession.mockResolvedValueOnce({ data: { session: null } })

    await expect(expenseService.create({
      description: 'Lunch',
      amount: 12,
      currency: 'USD',
      paidBy: 'current-user-id',
      date: Date.parse('2026-01-01T00:00:00.000Z'),
    }, [])).rejects.toThrow('A Supabase Auth session is required to create expenses.')

    expect(mocks.linkAuthUserToProfile).not.toHaveBeenCalled()
    expect(mocks.expenseSingle).not.toHaveBeenCalled()
  })

  it('soft-deletes an expense and records only positive-share participants', async () => {
    mocks.expenseFetchSingle.mockResolvedValue({
      data: {
        id: 'expense-id',
        group_id: 'group-id',
        description: 'Dinner',
        amount: 60,
        paid_by: 'payer-id',
        created_by: 'creator-id',
        groups: { name: 'Alaska 2026' },
      },
      error: null,
    })
    mocks.splitSelect.mockResolvedValue({
      data: [
        { user_id: 'positive-share-user', amount: 30 },
        { user_id: 'zero-share-user', amount: 0 },
      ],
      error: null,
    })
    mocks.rpc.mockResolvedValue({ data: { id: 'expense-id' }, error: null })
    mocks.logExpenseDeleted.mockResolvedValue({ id: 'activity-id' })
    mocks.from.mockImplementation((table: string) => {
      if (table === 'expenses') {
        return {
          select: () => ({
            eq: () => ({ single: mocks.expenseFetchSingle }),
          }),
          update: mocks.expenseUpdate.mockImplementation(() => ({
            eq: () => ({ is: mocks.expenseUpdateEq }),
          })),
        }
      }

      if (table === 'expense_splits') {
        return {
          select: () => ({
            eq: mocks.splitSelect,
          }),
        }
      }

      return {}
    })

    await expenseService.delete('expense-id', 'Payer')

    expect(mocks.rpc).toHaveBeenCalledWith('soft_delete_expense', {
      p_expense_id: 'expense-id',
      p_user_name: 'Payer',
    })
  })
})

describe('expenseService.getRecentSplitSource', () => {
  it('reads recent expenses by or paid by the user, then splits for direct ones only', async () => {
    const calls: Record<string, unknown[]> = {}
    const record = (name: string) => (...args: unknown[]) => { calls[name] = args }
    mocks.from.mockImplementation((table: string) => {
      if (table === 'expenses') {
        const chain = {
          select: (...args: unknown[]) => { record('select')(...args); return chain },
          or: (...args: unknown[]) => { record('or')(...args); return chain },
          is: (...args: unknown[]) => { record('is')(...args); return chain },
          order: (...args: unknown[]) => { record('order')(...args); return chain },
          limit: async (...args: unknown[]) => {
            record('limit')(...args)
            return { data: [{ id: 'e1', group_id: 'g1' }, { id: 'e2', group_id: null }], error: null }
          },
        }
        return chain
      }
      if (table === 'expense_splits') {
        return {
          select: () => ({
            in: async (...args: unknown[]) => {
              record('splitsIn')(...args)
              return { data: [{ expense_id: 'e2', user_id: 'friend-1' }], error: null }
            },
          }),
        }
      }
      return {}
    })

    const source = await expenseService.getRecentSplitSource('user-1', 10)

    expect(calls.or).toEqual(['created_by.eq.user-1,paid_by.eq.user-1'])
    expect(calls.is).toEqual(['deleted_at', null])
    expect(calls.order).toEqual(['created_at', { ascending: false }])
    expect(calls.limit).toEqual([10])
    expect(calls.splitsIn).toEqual(['expense_id', ['e2']])
    expect(source).toEqual({
      expenses: [{ id: 'e1', groupId: 'g1' }, { id: 'e2', groupId: null }],
      splits: [{ expenseId: 'e2', userId: 'friend-1' }],
    })
  })

  it('skips the splits query when every recent expense is in a group', async () => {
    const chain = {
      select: () => chain,
      or: () => chain,
      is: () => chain,
      order: () => chain,
      limit: async () => ({ data: [{ id: 'e1', group_id: 'g1' }], error: null }),
    }
    mocks.from.mockReset()
    mocks.from.mockImplementation((table: string) => (table === 'expenses' ? chain : {}))

    const source = await expenseService.getRecentSplitSource('user-1')

    expect(mocks.from).not.toHaveBeenCalledWith('expense_splits')
    expect(source.splits).toEqual([])
  })
})

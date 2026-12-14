import { beforeEach, describe, expect, it, vi } from 'vitest'
import { userService } from '@/services/user-service'

const mocks = vi.hoisted(() => {
  const single = vi.fn()
  const maybeSingle = vi.fn()
  const from = vi.fn()
  const invoke = vi.fn()
  const rpc = vi.fn()
  return { single, maybeSingle, from, invoke, rpc }
})

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: mocks.from,
    rpc: mocks.rpc,
    functions: { invoke: mocks.invoke },
  },
}))

describe('userService.getById', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.from.mockImplementation((table: string) => {
      if (table !== 'users') {
        return {}
      }
      const query = {
        single: mocks.single,
        maybeSingle: mocks.maybeSingle,
      }
      return {
        select: () => ({
          eq: () => query,
          ilike: () => query,
        }),
      }
    })
  })

  it('returns null when PostgREST reports no row (PGRST116)', async () => {
    mocks.single.mockResolvedValue({
      data: null,
      error: { code: 'PGRST116', message: 'No rows' },
    })

    await expect(userService.getById('missing-id')).resolves.toBeNull()
  })

  it('returns mapped user when found', async () => {
    mocks.single.mockResolvedValue({
      data: {
        id: 'u1',
        name: 'Test',
        email: 't@example.com',
        phone: null,
        avatar: null,
        push_token: null,
        is_active: true,
        created_at: '2025-01-01T00:00:00.000Z',
      },
      error: null,
    })

    const u = await userService.getById('u1')
    expect(u?.id).toBe('u1')
    expect(u?.name).toBe('Test')
    expect(u?.email).toBe('t@example.com')
  })
})

describe('userService.getByEmail', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('looks up the normalized email through the exact-match RPC', async () => {
    mocks.rpc.mockResolvedValue({
      data: [{ id: 'u2', name: 'Casey User', email: 'Casey@Example.com', avatar: null }],
      error: null,
    })

    const user = await userService.getByEmail(' CASEY@example.com ')

    expect(mocks.rpc).toHaveBeenCalledWith('find_user_by_email', { p_email: 'casey@example.com' })
    expect(user).toMatchObject({ id: 'u2', name: 'Casey User', email: 'Casey@Example.com' })
    expect(user?.pushToken).toBeUndefined()
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('returns null when nobody uses the email', async () => {
    mocks.rpc.mockResolvedValue({ data: [], error: null })

    await expect(userService.getByEmail('nobody@example.com')).resolves.toBeNull()
  })

  it('does not query profiles for Apple private relay email addresses', async () => {
    const user = await userService.getByEmail('hidden-token@privaterelay.appleid.com')

    expect(user).toBeNull()
    expect(mocks.rpc).not.toHaveBeenCalled()
  })
})

describe('userService.deleteAccount', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('reads the safeguard from a React Native response-like error context', async () => {
    const json = vi.fn().mockResolvedValue({
      error: 'ACCOUNT_HAS_OUTSTANDING_BALANCES',
      message: 'Please settle all outstanding balances before deleting your account.',
    })
    mocks.invoke.mockResolvedValue({
      data: null,
      response: undefined,
      error: {
        message: 'Edge Function returned a non-2xx status code',
        context: { clone: () => ({ json }) },
      },
    })

    await expect(userService.deleteAccount()).rejects.toThrow(
      'Please settle all outstanding balances before deleting your account.'
    )
    expect(json).toHaveBeenCalledOnce()
  })

  it('does not expose technical Edge Function errors to the user', async () => {
    mocks.invoke.mockResolvedValue({
      data: null,
      error: { message: 'Edge Function returned a non-2xx status code' },
    })

    await expect(userService.deleteAccount()).rejects.toThrow(
      'We couldn\'t delete your account. Please try again or contact support.'
    )
  })

  it('completes successfully when the server confirms deletion', async () => {
    mocks.invoke.mockResolvedValue({ data: { success: true }, error: null })

    await expect(userService.deleteAccount()).resolves.toBeUndefined()
    expect(mocks.invoke).toHaveBeenCalledWith('delete-account', { body: {} })
  })
})

import { beforeEach, describe, expect, it, vi } from 'vitest'

vi.hoisted(() => {
  process.env.EXPO_PUBLIC_APP_REVIEWER_EMAIL = 'reviewer@example.test'
  process.env.EXPO_PUBLIC_APP_REVIEWER_OTP = '654321'
})

const reviewerUser = {
  id: 'apple-reviewer-user-id',
  name: 'Apple Reviewer',
  email: 'reviewer@example.test',
  phone: null,
  avatar: null,
  email_verified: true,
  phone_verified: false,
  push_token: null,
  is_active: true,
  created_at: '2026-01-01T00:00:00.000Z',
  updated_at: '2026-01-01T00:00:00.000Z',
}

const mocks = vi.hoisted(() => {
  const getItem = vi.fn()
  const setItem = vi.fn()
  const removeItem = vi.fn()
  const usersSingle = vi.fn()
  const usersInsertSingle = vi.fn()
  const from = vi.fn()
  const signInWithOtp = vi.fn()
  const signInWithOAuth = vi.fn()
  const signInWithPassword = vi.fn()
  const verifyOtp = vi.fn()
  const getSession = vi.fn()
  const setSession = vi.fn()
  const exchangeCodeForSession = vi.fn()
  const signOut = vi.fn()
  const openAuthSessionAsync = vi.fn()
  const addEventListener = vi.fn()
  const removeEventListener = vi.fn()
  const ensureAppReviewDemoData = vi.fn()
  const linkAuthUserToProfile = vi.fn()
  const invoke = vi.fn()

  return {
    getItem,
    setItem,
    removeItem,
    usersSingle,
    usersInsertSingle,
    from,
    signInWithOtp,
    signInWithOAuth,
    signInWithPassword,
    verifyOtp,
    getSession,
    setSession,
    exchangeCodeForSession,
    signOut,
    openAuthSessionAsync,
    addEventListener,
    removeEventListener,
    ensureAppReviewDemoData,
    linkAuthUserToProfile,
    invoke,
  }
})

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: mocks.getItem,
    setItem: mocks.setItem,
    removeItem: mocks.removeItem,
  },
}))

vi.mock('@/lib/supabase', () => ({
  supabase: {
    from: mocks.from,
    functions: {
      invoke: mocks.invoke,
    },
    auth: {
      signInWithOtp: mocks.signInWithOtp,
      signInWithOAuth: mocks.signInWithOAuth,
      signInWithPassword: mocks.signInWithPassword,
      verifyOtp: mocks.verifyOtp,
      getSession: mocks.getSession,
      setSession: mocks.setSession,
      exchangeCodeForSession: mocks.exchangeCodeForSession,
      signOut: mocks.signOut,
    },
  },
}))

vi.mock('expo-web-browser', () => ({
  openAuthSessionAsync: mocks.openAuthSessionAsync,
}))

vi.mock('expo-linking', () => ({
  addEventListener: mocks.addEventListener,
}))

vi.mock('@/services/app-review-demo-service', () => ({
  ensureAppReviewDemoData: mocks.ensureAppReviewDemoData,
}))

vi.mock('@/services/auth-profile-service', () => ({
  linkAuthUserToProfile: mocks.linkAuthUserToProfile,
}))

import { otpService } from '@/services/otp-service'

describe('otpService App Review account', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mocks.setItem.mockResolvedValue(undefined)
    mocks.removeItem.mockResolvedValue(undefined)
    mocks.ensureAppReviewDemoData.mockResolvedValue(undefined)
    mocks.signInWithOtp.mockResolvedValue({ data: {}, error: null })
    mocks.signInWithOAuth.mockResolvedValue({ data: { url: 'https://accounts.google.com/oauth' }, error: null })
    mocks.signInWithPassword.mockResolvedValue({
      data: {
        user: {
          id: 'apple-reviewer-auth-id',
          email: 'reviewer@example.test',
          user_metadata: { name: 'Apple Reviewer' },
        },
      },
      error: null,
    })
    mocks.getSession.mockResolvedValue({ data: { session: null } })
    mocks.verifyOtp.mockResolvedValue({
      data: {
        user: { id: 'auth-user-id', email: 'existing@example.com' },
        session: { access_token: 'supabase-access-token' },
      },
      error: null,
    })
    mocks.signOut.mockResolvedValue({ error: null })
    mocks.setSession.mockResolvedValue({ error: null })
    mocks.exchangeCodeForSession.mockResolvedValue({ error: null })
    mocks.invoke.mockResolvedValue({ data: { success: true, isTestAccount: false }, error: null })
    mocks.openAuthSessionAsync.mockResolvedValue({
      type: 'success',
      url: 'vasuli://auth/callback#access_token=access-token&refresh_token=refresh-token',
    })
    mocks.addEventListener.mockReturnValue({ remove: mocks.removeEventListener })
    mocks.linkAuthUserToProfile.mockResolvedValue({
      user: {
        id: 'existing-public-user-id',
        name: 'Existing User',
        email: 'existing@example.com',
        isActive: true,
        createdAt: 1,
      },
      created: false,
    })
    mocks.usersSingle.mockResolvedValue({ data: reviewerUser, error: null })
    mocks.usersInsertSingle.mockResolvedValue({ data: reviewerUser, error: null })
    mocks.from.mockImplementation((table: string) => {
      if (table === 'users') {
        return {
          select: () => ({
            eq: () => ({
              single: mocks.usersSingle,
            }),
          }),
          insert: () => ({
            select: () => ({
              single: mocks.usersInsertSingle,
            }),
          }),
        }
      }

      return {}
    })
  })

  it('sends the normal email code to test accounts without asking which emails are test accounts', async () => {
    const result = await otpService.sendSignInCode({
      email: ' Reviewer@Example.Test ',
    })

    expect(result).toEqual({ success: true })
    expect(mocks.invoke).not.toHaveBeenCalled()
    expect(mocks.signInWithOtp).toHaveBeenCalledWith(expect.objectContaining({ email: 'reviewer@example.test' }))
  })

  it('still moves to the code step when Supabase rate-limits the email', async () => {
    mocks.signInWithOtp.mockResolvedValueOnce({ error: { status: 429, code: 'over_email_send_rate_limit', message: 'Too many' } })

    const result = await otpService.sendSignInCode({ email: 'reviewer@example.test' })

    expect(result).toEqual({ success: true })
    expect(mocks.setItem).toHaveBeenCalledWith('pending_signin', JSON.stringify({ email: 'reviewer@example.test' }))
  })

  it('reports other email send failures', async () => {
    mocks.signInWithOtp.mockResolvedValueOnce({ error: { status: 500, message: 'SMTP down' } })

    const result = await otpService.sendSignInCode({ email: 'person@example.com' })

    expect(result).toEqual({ success: false, error: 'SMTP down' })
  })

  it('falls back to the email code when the server does not recognise the code', async () => {
    mocks.invoke.mockResolvedValueOnce({ data: { success: false, isTestAccount: false }, error: null })

    const result = await otpService.verifySignInCode({ email: 'existing@example.com', code: '123456' })

    expect(result.success).toBe(true)
    expect(mocks.verifyOtp).toHaveBeenCalledWith({ email: 'existing@example.com', token: '123456', type: 'email' })
    expect(mocks.setSession).not.toHaveBeenCalled()
  })

  it('requests the Google account chooser and syncs the returned session', async () => {
    mocks.getSession.mockResolvedValueOnce({
      data: {
        session: {
          user: {
            id: 'google-auth-id',
            email: 'google@example.com',
            user_metadata: { name: 'Google User' },
          },
        },
      },
    })

    const result = await otpService.signInWithGoogle()

    expect(result).toEqual({ success: true })
    expect(mocks.signInWithOAuth).toHaveBeenCalledWith({
      provider: 'google',
      options: {
        redirectTo: 'vasuli://auth/callback',
        skipBrowserRedirect: true,
        queryParams: { prompt: 'select_account' },
      },
    })
    expect(mocks.openAuthSessionAsync).toHaveBeenCalledWith(
      'https://accounts.google.com/oauth',
      'vasuli://auth/callback',
    )
    expect(mocks.setSession).toHaveBeenCalledWith({
      access_token: 'access-token',
      refresh_token: 'refresh-token',
    })
    expect(mocks.linkAuthUserToProfile).toHaveBeenCalledWith({
      authUserId: 'google-auth-id',
      email: 'google@example.com',
      name: 'Google User',
    })
  })

  it('accepts the Android deep-link event when the browser reports dismissal', async () => {
    mocks.openAuthSessionAsync.mockResolvedValueOnce({ type: 'dismiss' })
    mocks.addEventListener.mockImplementationOnce((_event, callback) => {
      callback({
        url: 'vasuli://auth/callback#access_token=android-access&refresh_token=android-refresh',
      })
      return { remove: mocks.removeEventListener }
    })
    mocks.getSession.mockResolvedValueOnce({
      data: {
        session: {
          user: {
            id: 'android-google-auth-id',
            email: 'android@example.com',
            user_metadata: { name: 'Android User' },
          },
        },
      },
    })

    const result = await otpService.signInWithGoogle()

    expect(result).toEqual({ success: true })
    expect(mocks.setSession).toHaveBeenCalledWith({
      access_token: 'android-access',
      refresh_token: 'android-refresh',
    })
  })

  it('verifies the built-in Apple reviewer OTP', async () => {
    mocks.invoke.mockResolvedValueOnce({
      data: {
        success: true,
        isTestAccount: true,
        session: {
          access_token: 'test-access-token',
          refresh_token: 'test-refresh-token',
          user: {
            id: 'apple-reviewer-auth-id',
            email: 'reviewer@example.test',
            user_metadata: { name: 'Apple Reviewer' },
          },
        },
      },
      error: null,
    })

    mocks.setSession.mockResolvedValueOnce({
      data: {
        user: {
          id: 'apple-reviewer-auth-id',
          email: 'reviewer@example.test',
          user_metadata: { name: 'Apple Reviewer' },
        },
      },
      error: null,
    })

    mocks.linkAuthUserToProfile.mockResolvedValueOnce({
      user: {
        id: 'apple-reviewer-user-id',
        name: 'Apple Reviewer',
        email: 'reviewer@example.test',
        isActive: true,
        createdAt: 1,
      },
      created: false,
    })

    const result = await otpService.verifySignInCode({
      email: 'reviewer@example.test',
      code: '654321',
    })

    expect(result.success).toBe(true)
    expect(mocks.invoke).toHaveBeenCalledWith('verify-test-otp', {
      body: { email: 'reviewer@example.test', code: '654321', action: 'verify' },
    })
    expect(mocks.setSession).toHaveBeenCalledWith({
      access_token: 'test-access-token',
      refresh_token: 'test-refresh-token',
    })
    expect(mocks.linkAuthUserToProfile).toHaveBeenCalledWith({
      authUserId: 'apple-reviewer-auth-id',
      email: 'reviewer@example.test',
      name: 'Apple Reviewer',
    })
    expect(result.user?.email).toBe('reviewer@example.test')
    expect(mocks.ensureAppReviewDemoData).toHaveBeenCalledWith(expect.objectContaining({
      id: 'apple-reviewer-user-id',
      email: 'reviewer@example.test',
    }))
  })

  it('rejects the Apple reviewer OTP when the Supabase Auth password user is missing', async () => {
    mocks.invoke.mockResolvedValueOnce({
      data: {
        success: false,
        isTestAccount: true,
        error: 'Test account is not configured in Supabase Auth',
      },
      error: null,
    })

    const result = await otpService.verifySignInCode({
      email: 'reviewer@example.test',
      code: '654321',
    })

    expect(result).toEqual({
      success: false,
      error: 'Test account is not configured in Supabase Auth',
    })
    expect(mocks.ensureAppReviewDemoData).not.toHaveBeenCalled()
  })

  it('still sends Supabase Auth OTP when the legacy public profile is not found first', async () => {
    mocks.usersSingle.mockResolvedValueOnce({
      data: null,
      error: { code: 'PGRST116', message: 'No rows' },
    })

    const result = await otpService.sendSignInCode({
      email: 'legacy@example.com',
    })

    expect(result).toEqual({ success: true })
    expect(mocks.signInWithOtp).toHaveBeenCalledWith({
      email: 'legacy@example.com',
      options: {
        emailRedirectTo: 'vasuli://auth/callback',
        shouldCreateUser: true,
      },
    })
    expect(mocks.from).not.toHaveBeenCalled()
  })

  it('rejects phone-only sign-in requests before touching Supabase', async () => {
    const result = await otpService.sendSignInCode({
      phone: '+15550000000',
    } as any)

    expect(result).toEqual({ success: false, error: 'Email is required' })
    expect(mocks.from).not.toHaveBeenCalled()
    expect(mocks.signInWithOtp).not.toHaveBeenCalled()
  })

  it('sends Supabase Auth OTP for a new email sign-up', async () => {
    mocks.usersSingle.mockResolvedValueOnce({
      data: null,
      error: { code: 'PGRST116', message: 'No rows' },
    })

    const result = await otpService.sendSignUpCode({
      name: 'New User',
      email: ' New@Example.com ',
    })

    expect(result).toEqual({ success: true })
    expect(mocks.signInWithOtp).toHaveBeenCalledWith({
      email: 'new@example.com',
      options: {
        emailRedirectTo: 'vasuli://auth/callback',
        shouldCreateUser: true,
        data: { name: 'New User' },
      },
    })
  })

  it('rejects phone-only sign-up requests before touching Supabase', async () => {
    const result = await otpService.sendSignUpCode({
      name: 'Phone User',
      phone: '+15550000000',
    } as any)

    expect(result).toEqual({ success: false, error: 'Email is required' })
    expect(mocks.from).not.toHaveBeenCalled()
    expect(mocks.signInWithOtp).not.toHaveBeenCalled()
  })

  it('verifies Supabase Auth sign-up OTP and creates or links a public profile', async () => {
    mocks.verifyOtp.mockResolvedValueOnce({
      data: {
        user: { id: 'new-auth-id', email: 'new@example.com' },
        session: { access_token: 'supabase-access-token' },
      },
      error: null,
    })
    mocks.linkAuthUserToProfile.mockResolvedValueOnce({
      user: {
        id: 'new-public-user-id',
        name: 'New User',
        email: 'new@example.com',
        isActive: true,
        createdAt: 1,
      },
      created: true,
    })

    const result = await otpService.verifySignUpCode({
      name: 'New User',
      email: 'new@example.com',
      code: '654321',
    })

    expect(result.success).toBe(true)
    expect(result.user?.id).toBe('new-public-user-id')
    expect(mocks.linkAuthUserToProfile).toHaveBeenCalledWith({
      authUserId: 'new-auth-id',
      email: 'new@example.com',
      name: 'New User',
    })
  })

  it('rejects phone-only sign-up verification before touching Supabase', async () => {
    const result = await otpService.verifySignUpCode({
      name: 'Phone User',
      phone: '+15550000000',
      code: '654321',
    } as any)

    expect(result).toEqual({ success: false, error: 'Email is required' })
    expect(mocks.verifyOtp).not.toHaveBeenCalled()
    expect(mocks.linkAuthUserToProfile).not.toHaveBeenCalled()
  })

  it('verifies Supabase Auth OTP and links to the existing public profile', async () => {
    const result = await otpService.verifySignInCode({
      email: 'existing@example.com',
      code: '654321',
    })

    expect(result.success).toBe(true)
    expect(result.user?.id).toBe('existing-public-user-id')
    expect(mocks.verifyOtp).toHaveBeenCalledWith({
      email: 'existing@example.com',
      token: '654321',
      type: 'email',
    })
    expect(mocks.linkAuthUserToProfile).toHaveBeenCalledWith({
      authUserId: 'auth-user-id',
      email: 'existing@example.com',
    })
  })

  it('syncs a persisted Supabase Auth session back to the app profile', async () => {
    mocks.getSession.mockResolvedValueOnce({
      data: {
        session: {
          user: {
            id: 'auth-user-id',
            email: 'Existing@Example.com',
            user_metadata: { name: 'Existing User' },
          },
        },
      },
    })

    const session = await otpService.syncSupabaseAuthSessionToAppProfile(' existing@example.com ')

    expect(session?.id).toBe('existing-public-user-id')
    expect(mocks.linkAuthUserToProfile).toHaveBeenCalledWith({
      authUserId: 'auth-user-id',
      email: 'existing@example.com',
      name: 'Existing User',
    })
    expect(mocks.setItem).not.toHaveBeenCalledWith('auth_session', expect.anything())
  })

  it('does not sync a Supabase Auth session for a different local email', async () => {
    mocks.getSession.mockResolvedValueOnce({
      data: {
        session: {
          user: {
            id: 'auth-user-id',
            email: 'other@example.com',
            user_metadata: {},
          },
        },
      },
    })

    const session = await otpService.syncSupabaseAuthSessionToAppProfile('existing@example.com')

    expect(session).toBeNull()
    expect(mocks.signOut).toHaveBeenCalled()
    expect(mocks.linkAuthUserToProfile).not.toHaveBeenCalled()
  })

  it('rejects phone-only sign-in verification before touching Supabase', async () => {
    const result = await otpService.verifySignInCode({
      phone: '+15550000000',
      code: '654321',
    } as any)

    expect(result).toEqual({ success: false, error: 'Email is required' })
    expect(mocks.verifyOtp).not.toHaveBeenCalled()
    expect(mocks.linkAuthUserToProfile).not.toHaveBeenCalled()
  })
})

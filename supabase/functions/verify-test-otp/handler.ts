import { constantTimeEqual } from '../_shared/constant-time.ts';
import { createMemoryRateLimiter, type MemoryRateLimiter } from '../_shared/memory-rate-limit.ts';
import { corsHeaders, jsonResponse } from '../_shared/supabase-rest.ts';

/** Wrong codes allowed per email + IP in one window, per isolate. */
export const MAX_FAILED_ATTEMPTS = 5;
export const ATTEMPT_WINDOW_MS = 15 * 60 * 1000;
const MAX_CODE_LENGTH = 64;

export type TestAccount = { emails: string[]; otp: string; password: string };

export type TestSession = { access_token: string; refresh_token: string; user: unknown };

export type VerifyTestOtpConfig = {
  accounts: TestAccount[];
  signInWithPassword(email: string, password: string): Promise<TestSession | null>;
  limiter?: MemoryRateLimiter;
};

/** Read from Supabase secrets. A password is required; it never falls back to the OTP. */
export function testAccountsFromEnv(get: (key: string) => string | undefined): TestAccount[] {
  const email = (key: string) => (get(key) ?? '').trim().toLowerCase();
  return [
    { emails: [email('APP_REVIEWER_EMAIL')], otp: get('APP_REVIEWER_OTP') ?? '', password: get('APP_REVIEWER_PASSWORD') ?? '' },
    { emails: [email('TEST_ACCOUNT_EMAIL'), email('TEST_ACCOUNT_2_EMAIL')], otp: get('TEST_ACCOUNT_OTP') ?? '', password: get('TEST_ACCOUNT_PASSWORD') ?? '' },
  ].map((account) => ({ ...account, emails: account.emails.filter(Boolean) }));
}

function clientIp(request: Request): string {
  return request.headers.get('x-forwarded-for')?.split(',')[0]?.trim()
    || request.headers.get('cf-connecting-ip')?.trim()
    || 'unknown';
}

// Compared against when the email is not a test account, so both paths do the same work.
const PLACEHOLDER_CODE = 'not-a-test-account';

/**
 * Store-review and E2E sign-in. Every request that does not carry a correct
 * code gets the same answer, so the response never reveals which emails are
 * test accounts. Only a correct code returns `isTestAccount: true`.
 */
export function createVerifyTestOtpHandler(config: VerifyTestOtpConfig) {
  const limiter = config.limiter ?? createMemoryRateLimiter({ limit: MAX_FAILED_ATTEMPTS, windowMs: ATTEMPT_WINDOW_MS });
  const notVerified = () => jsonResponse(200, { success: false, isTestAccount: false });

  return async function handleVerifyTestOtp(request: Request): Promise<Response> {
    if (request.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
    if (request.method !== 'POST') return jsonResponse(405, { error: 'Method not allowed' });

    let body: Record<string, unknown>;
    try {
      const parsed: unknown = await request.json();
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Invalid body');
      body = parsed as Record<string, unknown>;
    } catch {
      return jsonResponse(400, { error: 'Invalid JSON body' });
    }

    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    if (!email) return jsonResponse(400, { error: 'Email is required' });

    // Older app versions ask before sending a code. Everyone gets the same
    // answer, so they send the normal email code and verify afterwards.
    if (body.action === 'send') return jsonResponse(200, { success: true, isTestAccount: false });
    if (body.action !== undefined && body.action !== 'verify') return jsonResponse(400, { error: 'Invalid action parameter' });

    const code = typeof body.code === 'string' ? body.code.trim() : '';
    if (!code || code.length > MAX_CODE_LENGTH) return jsonResponse(400, { error: 'Code is required for verification' });

    const key = `${email}|${clientIp(request)}`;
    if (!limiter.allows(key)) return jsonResponse(429, { success: false, isTestAccount: false, error: 'Too many attempts. Try again later.' });

    const account = config.accounts.find((candidate) => candidate.otp && candidate.emails.includes(email));
    const codeMatches = await constantTimeEqual(code, account?.otp || PLACEHOLDER_CODE);
    if (!account || !codeMatches) {
      limiter.hit(key);
      return notVerified();
    }
    if (!account.password) {
      // Fail closed: never sign in with the OTP as the password.
      console.error('verify-test-otp: test account password secret is not set');
      limiter.hit(key);
      return notVerified();
    }

    try {
      const session = await config.signInWithPassword(email, account.password);
      if (!session) {
        console.error('verify-test-otp: Supabase sign-in failed for a configured test account');
        return jsonResponse(200, { success: false, isTestAccount: true, error: 'Test account sign-in failed' });
      }
      limiter.reset(key);
      return jsonResponse(200, { success: true, isTestAccount: true, session });
    } catch (error) {
      console.error('verify-test-otp failed:', error instanceof Error ? error.message : 'unknown error');
      return jsonResponse(500, { success: false, isTestAccount: false, error: 'Verification failed' });
    }
  };
}

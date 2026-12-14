import { beforeEach, describe, expect, it, vi } from 'vitest';

import { createVerifyTestOtpHandler, MAX_FAILED_ATTEMPTS, testAccountsFromEnv } from './handler';

const env: Record<string, string> = {
  APP_REVIEWER_EMAIL: 'Reviewer@Example.test',
  APP_REVIEWER_OTP: '482913',
  APP_REVIEWER_PASSWORD: 'reviewer-password',
  TEST_ACCOUNT_EMAIL: 'e2e@example.test',
  TEST_ACCOUNT_OTP: '771204',
};
const session = { access_token: 'access', refresh_token: 'refresh', user: { id: 'auth-id' } };

function setup(values: Record<string, string> = env) {
  const signInWithPassword = vi.fn(async () => session);
  const handler = createVerifyTestOtpHandler({ accounts: testAccountsFromEnv((key) => values[key]), signInWithPassword });
  return { handler, signInWithPassword };
}

function request(body: unknown, ip = '203.0.113.7') {
  return new Request('https://fn.example', { method: 'POST', headers: { 'x-forwarded-for': `${ip}, 10.0.0.1` }, body: JSON.stringify(body) });
}

async function answer(response: Response) {
  return { status: response.status, body: await response.json() };
}

describe('verify-test-otp', () => {
  beforeEach(() => vi.spyOn(console, 'error').mockImplementation(() => undefined));

  it('signs in a test account with its code and password', async () => {
    const { handler, signInWithPassword } = setup();
    const result = await answer(await handler(request({ email: ' reviewer@example.test ', code: '482913', action: 'verify' })));
    expect(result).toEqual({ status: 200, body: { success: true, isTestAccount: true, session } });
    expect(signInWithPassword).toHaveBeenCalledWith('reviewer@example.test', 'reviewer-password');
  });

  it('answers a wrong code and an ordinary email identically', async () => {
    const { handler, signInWithPassword } = setup();
    const wrongCode = await answer(await handler(request({ email: 'reviewer@example.test', code: '000000', action: 'verify' })));
    const ordinary = await answer(await handler(request({ email: 'person@example.com', code: '482913', action: 'verify' })));
    expect(wrongCode).toEqual({ status: 200, body: { success: false, isTestAccount: false } });
    expect(ordinary).toEqual(wrongCode);
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it('gives older apps the same send answer for every email', async () => {
    const { handler } = setup();
    const reviewer = await answer(await handler(request({ email: 'reviewer@example.test', action: 'send' })));
    const ordinary = await answer(await handler(request({ email: 'person@example.com', action: 'send' })));
    expect(reviewer).toEqual({ status: 200, body: { success: true, isTestAccount: false } });
    expect(ordinary).toEqual(reviewer);
  });

  it('fails closed when the password secret is missing instead of using the code', async () => {
    const { handler, signInWithPassword } = setup(env);
    const result = await answer(await handler(request({ email: 'e2e@example.test', code: '771204' })));
    expect(result).toEqual({ status: 200, body: { success: false, isTestAccount: false } });
    expect(signInWithPassword).not.toHaveBeenCalled();
  });

  it('locks an email and IP pair out after repeated wrong codes', async () => {
    const { handler, signInWithPassword } = setup();
    for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt += 1) {
      await handler(request({ email: 'reviewer@example.test', code: `00000${attempt}` }));
    }
    const locked = await handler(request({ email: 'reviewer@example.test', code: '482913' }));
    expect(locked.status).toBe(429);
    expect(signInWithPassword).not.toHaveBeenCalled();
    // A different client is not affected by someone else's guesses.
    expect((await handler(request({ email: 'reviewer@example.test', code: '482913' }, '198.51.100.2'))).status).toBe(200);
  });

  it('applies the same lockout to ordinary emails, so it reveals nothing', async () => {
    const { handler } = setup();
    for (let attempt = 0; attempt < MAX_FAILED_ATTEMPTS; attempt += 1) {
      await handler(request({ email: 'person@example.com', code: '123456' }));
    }
    expect((await handler(request({ email: 'person@example.com', code: '123456' }))).status).toBe(429);
  });

  it('reports a test account whose Supabase user is missing only after a correct code', async () => {
    const { handler, signInWithPassword } = setup();
    signInWithPassword.mockResolvedValueOnce(null as unknown as typeof session);
    const result = await answer(await handler(request({ email: 'reviewer@example.test', code: '482913' })));
    expect(result).toEqual({ status: 200, body: { success: false, isTestAccount: true, error: 'Test account sign-in failed' } });
  });

  it('rejects malformed requests', async () => {
    const { handler } = setup();
    expect((await handler(request({ code: '1' }))).status).toBe(400);
    expect((await handler(request({ email: 'a@b.com' }))).status).toBe(400);
    expect((await handler(request({ email: 'a@b.com', code: '1', action: 'other' }))).status).toBe(400);
  });
});

import { describe, expect, it } from 'vitest';

import { constantTimeEqual } from './constant-time';

describe('constantTimeEqual', () => {
  it('matches identical secrets', async () => {
    expect(await constantTimeEqual('482913', '482913')).toBe(true);
  });

  it('rejects different secrets, including prefixes and empty values', async () => {
    expect(await constantTimeEqual('482914', '482913')).toBe(false);
    expect(await constantTimeEqual('4829', '482913')).toBe(false);
    expect(await constantTimeEqual('', '482913')).toBe(false);
  });
});

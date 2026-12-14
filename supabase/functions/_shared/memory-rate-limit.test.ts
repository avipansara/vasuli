import { describe, expect, it } from 'vitest';

import { createMemoryRateLimiter } from './memory-rate-limit';

describe('createMemoryRateLimiter', () => {
  it('allows up to the limit within the window, then frees up', () => {
    let now = 0;
    const limiter = createMemoryRateLimiter({ limit: 2, windowMs: 1000, now: () => now });
    expect(limiter.hit('a')).toBe(true);
    expect(limiter.hit('a')).toBe(true);
    expect(limiter.allows('a')).toBe(false);
    expect(limiter.hit('a')).toBe(false);
    expect(limiter.allows('b')).toBe(true);
    now = 1001;
    expect(limiter.allows('a')).toBe(true);
  });

  it('forgets a key on reset', () => {
    const limiter = createMemoryRateLimiter({ limit: 1, windowMs: 1000 });
    limiter.hit('a');
    limiter.reset('a');
    expect(limiter.allows('a')).toBe(true);
  });

  it('stays bounded when many keys arrive', () => {
    const limiter = createMemoryRateLimiter({ limit: 1, windowMs: 60_000, maxKeys: 3 });
    for (const key of ['a', 'b', 'c', 'd', 'e']) expect(limiter.hit(key)).toBe(true);
    // The oldest keys were dropped to make room.
    expect(limiter.allows('a')).toBe(true);
    expect(limiter.allows('e')).toBe(false);
  });
});

/**
 * Best-effort sliding-window limiter held in one Edge Function isolate's
 * memory. Isolates are recycled and several can run at once, so this only
 * slows a single client down; it is not a substitute for a database-backed
 * limit.
 */
export type MemoryRateLimiter = {
  /** True while `key` still has room in the window. Does not record a hit. */
  allows(key: string): boolean;
  /** Records a hit and returns whether it fit within the limit. */
  hit(key: string): boolean;
  reset(key: string): void;
};

export function createMemoryRateLimiter(options: {
  limit: number;
  windowMs: number;
  maxKeys?: number;
  now?: () => number;
}): MemoryRateLimiter {
  const { limit, windowMs, maxKeys = 10_000, now = Date.now } = options;
  const hits = new Map<string, number[]>();

  function recent(key: string): number[] {
    const cutoff = now() - windowMs;
    const kept = (hits.get(key) ?? []).filter((time) => time > cutoff);
    if (kept.length) hits.set(key, kept);
    else hits.delete(key);
    return kept;
  }

  function prune(): void {
    if (hits.size < maxKeys) return;
    for (const key of [...hits.keys()]) recent(key);
    // Still full of live keys: drop the oldest entries rather than grow without bound.
    for (const key of hits.keys()) {
      if (hits.size < maxKeys) break;
      hits.delete(key);
    }
  }

  return {
    allows: (key) => recent(key).length < limit,
    hit(key) {
      const kept = recent(key);
      if (kept.length >= limit) return false;
      prune();
      hits.set(key, [...kept, now()]);
      return true;
    },
    reset: (key) => { hits.delete(key); },
  };
}

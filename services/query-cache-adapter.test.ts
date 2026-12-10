import { describe, expect, it, vi } from 'vitest';
import { createReactQueryCacheAdapter, safelyInvalidate } from './query-cache-adapter';
import { QueryClient } from '@tanstack/react-query';

describe('query cache adapter', () => {

  it('maps a React Query client to the shared cache adapter', async () => {
    const queryClient = new QueryClient();
    queryClient.setQueryData(['home'], { balance: 10 });
    const adapter = createReactQueryCacheAdapter(queryClient);

    const snapshot = await adapter.capture([['home']]);
    queryClient.setQueryData(['home'], { balance: 0 });
    await adapter.restore(snapshot);

    expect(queryClient.getQueryData(['home'])).toEqual({ balance: 10 });
  });

  describe('safelyInvalidate', () => {

    it('catches and logs error without throwing', async () => {
      const warnSpy = vi.spyOn(console, 'warn').mockImplementation(() => {});
      const error = new Error('network failure');
      const invalidate = vi.fn().mockRejectedValue(error);

      await expect(safelyInvalidate({ invalidate }, ['failing-key'])).resolves.toBeUndefined();
      expect(warnSpy).toHaveBeenCalledWith('Cache invalidation failed:', error);
      warnSpy.mockRestore();
    });
  });
});


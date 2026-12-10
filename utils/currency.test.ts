import { beforeEach, describe, expect, it, vi } from 'vitest';

const store = new Map<string, string>();

vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => (store.has(key) ? store.get(key)! : null)),
    setItem: vi.fn(async (key: string, value: string) => {
      store.set(key, value);
    }),
    removeItem: vi.fn(async (key: string) => {
      store.delete(key);
    }),
  },
}));

import {
  formatCurrency,
  getCurrencySymbol,
  getPreferredCurrency,
  normalizeBalance,
  setPreferredCurrency,
  subscribePreferredCurrency,
} from './currency';

describe('currency utilities', () => {
  beforeEach(async () => {
    store.clear();
    vi.clearAllMocks();
    await setPreferredCurrency('USD');
  });

  describe('getCurrencySymbol', () => {

    it('falls back to currency code when unknown', () => {
      expect(getCurrencySymbol('EUR')).toBe('EUR');
    });
  });

  describe('preferred currency subscriptions', () => {
    it('notifies subscribers when preferred currency changes and unrolls correctly', async () => {
      const updates: string[] = [];
      const unsubscribe = subscribePreferredCurrency((c) => updates.push(c));

      await setPreferredCurrency('INR');
      expect(getPreferredCurrency()).toBe('INR');
      expect(formatCurrency(20)).toBe('₹20.00');

      await setPreferredCurrency('GBP');
      expect(getPreferredCurrency()).toBe('GBP');
      expect(formatCurrency(20)).toBe('£20.00');

      unsubscribe();
      await setPreferredCurrency('USD');
      expect(getPreferredCurrency()).toBe('USD');
      expect(updates).toEqual(['INR', 'GBP']);
    });
  });

  describe('formatCurrency', () => {

    it('formats with currency code fallback for unsupported currency', () => {
      expect(formatCurrency(10, 'EUR')).toBe('EUR 10.00');
    });
  });

  describe('normalizeBalance', () => {
    it('normalizes sub-cent values to zero', () => {
      expect(normalizeBalance(0.004)).toBe(0);
      expect(normalizeBalance(-0.004)).toBe(0);
      expect(normalizeBalance(0.0000001)).toBe(0);
      expect(normalizeBalance(-0)).toBe(0);
      expect(normalizeBalance(0)).toBe(0);
    });

    it('preserves and rounds valid amounts to 2 decimal places', () => {
      expect(normalizeBalance(10.501)).toBe(10.5);
      expect(normalizeBalance(10.509)).toBe(10.51);
      expect(normalizeBalance(-42.126)).toBe(-42.13);
      expect(normalizeBalance(0.01)).toBe(0.01);
      expect(normalizeBalance(-0.01)).toBe(-0.01);
    });
  });
});

import type { CurrencyNetTotal } from '@/types/database';

export type CurrencyOwedTotals = { currency: string; owed: number; owe: number };

/**
 * What you are owed and owe across groups, one entry per currency and never
 * added across currencies. The preferred currency comes first, then the rest
 * in the order first seen.
 */
export function groupTotalsByCurrency(
  groups: { balances: CurrencyNetTotal[] }[],
  preferredCurrency: string,
): CurrencyOwedTotals[] {
  const totals = new Map<string, CurrencyOwedTotals>();
  for (const { currency, amount } of groups.flatMap(group => group.balances)) {
    const total = totals.get(currency) ?? { currency, owed: 0, owe: 0 };
    if (amount > 0) total.owed += amount;
    else total.owe -= amount;
    totals.set(currency, total);
  }
  return [...totals.values()].sort((a, b) =>
    Number(b.currency === preferredCurrency) - Number(a.currency === preferredCurrency));
}

import { formatCurrency } from '@/utils/currency';

/** A balance still owed in another currency; positive means the friend owes you. */
export type OtherCurrencyBalance = { currency: string; amount: number };

/**
 * The line under a settlement receipt. A currency settled in full is only
 * "all square" when nothing is owed in any other currency either.
 */
export function settlementReceiptStatus({
  currency,
  friendName,
  otherOutstanding = [],
  remainingAmount,
  reused = false,
  scopeName,
}: {
  currency: string;
  friendName: string;
  otherOutstanding?: OtherCurrencyBalance[];
  remainingAmount: number;
  reused?: boolean;
  scopeName?: string;
}): string {
  if (reused) return 'This settlement was already recorded.';
  const scope = scopeName ? ` in ${scopeName}` : '';
  if (remainingAmount > 0.005) return `${formatCurrency(remainingAmount, currency)} remaining with ${friendName}${scope}.`;

  const stillOpen = otherOutstanding.filter(balance => balance.currency !== currency && Math.abs(balance.amount) >= 0.01);
  if (stillOpen.length === 0) return `You're all square with ${friendName}${scope}.`;
  const amounts = stillOpen.map(balance => formatCurrency(Math.abs(balance.amount), balance.currency)).join(' and ');
  return `All square in ${currency}. ${amounts} still open with ${friendName}.`;
}

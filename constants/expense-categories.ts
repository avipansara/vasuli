import type { IconSymbolName } from '@/components/ui/icon-symbol';

export type ExpenseCategoryStyle = {
  icon: IconSymbolName;
  lightBg: string;
  darkBg: string;
  lightColor: string;
  darkColor: string;
};

/** Icon and tint for each saved expense category. */
const EXPENSE_CATEGORY_STYLES: Record<string, ExpenseCategoryStyle> = {
  Food: { icon: 'fork.knife', lightBg: '#FCE7F3', darkBg: 'rgba(236, 72, 153, 0.15)', lightColor: '#BE185D', darkColor: '#F472B6' },
  Transport: { icon: 'car.fill', lightBg: '#DCFCE7', darkBg: 'rgba(34, 197, 94, 0.15)', lightColor: '#15803D', darkColor: '#4ADE80' },
  Travel: { icon: 'airplane', lightBg: '#E0E7FF', darkBg: 'rgba(99, 102, 241, 0.15)', lightColor: '#4338CA', darkColor: '#818CF8' },
  Groceries: { icon: 'cart.fill', lightBg: '#FEF3C7', darkBg: 'rgba(245, 158, 11, 0.15)', lightColor: '#B45309', darkColor: '#FCD34D' },
  Utilities: { icon: 'bolt.fill', lightBg: '#DBEAFE', darkBg: 'rgba(59, 130, 246, 0.15)', lightColor: '#1D4ED8', darkColor: '#60A5FA' },
};

export function getExpenseCategoryStyle(category: string | undefined | null): ExpenseCategoryStyle | undefined {
  return category ? EXPENSE_CATEGORY_STYLES[category] : undefined;
}

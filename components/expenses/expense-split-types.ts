import type { IconSymbolName } from '@/components/ui/icon-symbol';

export enum SplitType {
  GROUP = 'group',
  FRIENDS = 'friends',
}

export enum SplitMethod {
  EQUAL = 'equal',
  UNEQUAL = 'unequal',
  PERCENTAGE = 'percentage',
  SHARES = 'shares',
}

export interface SplitMethodOption {
  id: SplitMethod;
  label: string;
  icon: IconSymbolName;
}

export const SPLIT_METHODS: SplitMethodOption[] = [
  { id: SplitMethod.EQUAL, label: 'Equal', icon: 'divide.circle' },
  { id: SplitMethod.UNEQUAL, label: 'Unequal', icon: 'plusminus' },
  { id: SplitMethod.PERCENTAGE, label: 'Percentage', icon: 'percent' },
  { id: SplitMethod.SHARES, label: 'Shares', icon: 'chart.pie' },
];

export interface ExpenseParticipant {
  id: string;
  name: string;
  isCurrentUser?: boolean;
}

export interface ExpenseSplitDraft {
  payerId: string;
  participantIds: string[];
  method: SplitMethod;
  values: Record<string, string>;
}

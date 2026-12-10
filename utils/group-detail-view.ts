import type { MemberBalanceTone } from '@/utils/group-member-row';
import type { MemberGroupBalance } from '@/utils/group-member-balance';

export type GroupSectionTab = 'all' | 'expenses' | 'balances';

/** An alert to show instead of starting an action. */
export type ActionBlock = { title: string; message: string };

const BALANCES_LOADING: ActionBlock = {
  title: 'Checking Balances',
  message: 'Balances are still loading. Try again in a moment.',
};

export const GROUP_NOT_SETTLED: ActionBlock = {
  title: 'Settle Group First',
  message: 'This group still has outstanding balances. Settle all expenses before deleting it.',
};

/** The badge beside "Member Balances": how many members still have a balance. */
export function getSettledBadgeText(
  balancesLoaded: boolean,
  memberBalances: ReadonlyMap<string, Pick<MemberGroupBalance, 'settled'>>,
): string {
  if (!balancesLoaded) return 'Checking balances';
  const unsettled = [...memberBalances.values()].filter(balance => !balance.settled).length;
  if (unsettled === 0) return 'All settled';
  return `All settled except ${unsettled}`;
}

/** The summary card at the top of the group: the viewer's own group balance. */
export function getGroupBalanceSummary(balance: number): {
  tone: MemberBalanceTone;
  heading: string;
  /** Sentence case, for screen readers. */
  copy: string;
  sign: '+' | '-' | '';
} {
  if (balance > 0) return { tone: 'positive', heading: 'YOU ARE OWED', copy: 'You are owed', sign: '+' };
  if (balance < 0) return { tone: 'negative', heading: 'YOU OWE', copy: 'You owe', sign: '-' };
  return { tone: 'neutral', heading: 'SETTLED UP IN THIS GROUP', copy: 'Settled up in this group', sign: '' };
}

/** Expenses whose description or payer name contains the search text. */
export function filterGroupExpenses<T extends { description: string; paidByUser?: { name: string } }>(
  expenses: T[],
  search: string,
): T[] {
  const query = search.trim().toLocaleLowerCase();
  if (!query) return expenses;
  return expenses.filter(expense => (
    expense.description.toLocaleLowerCase().includes(query)
    || !!expense.paidByUser?.name.toLocaleLowerCase().includes(query)
  ));
}

type ActivityCounts = {
  tab: GroupSectionTab;
  timelineCount: number;
  expenseCount: number;
  filteredCount: number;
  searching: boolean;
};

/** The count beside the Activity or Expenses heading. */
export function getGroupActivityCountLabel({ tab, timelineCount, expenseCount, filteredCount, searching }: ActivityCounts): string {
  if (tab === 'all') return `${timelineCount} ${timelineCount === 1 ? 'item' : 'items'}`;
  if (searching) return `${filteredCount} of ${expenseCount}`;
  return `${expenseCount} ${expenseCount === 1 ? 'expense' : 'expenses'}`;
}

/** Which empty state, if any, replaces the activity list. */
export function getGroupActivityEmptyState({ tab, timelineCount, expenseCount, filteredCount }: Omit<ActivityCounts, 'searching'>):
  'no-expenses' | 'no-matches' | null {
  if (tab === 'all' ? timelineCount === 0 : expenseCount === 0) return 'no-expenses';
  if (tab === 'expenses' && filteredCount === 0) return 'no-matches';
  return null;
}

/** Why the viewer cannot remove this member yet, or null when they can. */
export function getRemoveMemberBlock(input: {
  memberName: string | undefined;
  isSelf: boolean;
  viewerIsAdmin: boolean;
  balancesLoaded: boolean;
  /** Any pair with this member is still outstanding (the server's rule). */
  hasOpenPairs: boolean;
}): ActionBlock | null {
  if (input.isSelf) return { title: 'Cannot Remove', message: 'You cannot remove yourself from the group.' };
  if (!input.viewerIsAdmin) return { title: 'Permission Denied', message: 'Only admins can remove members.' };
  if (!input.balancesLoaded) return BALANCES_LOADING;
  if (input.hasOpenPairs) {
    return {
      title: 'Settle Balance First',
      message: `${input.memberName || 'This member'} has an outstanding group balance. Record the settlement before removing them.`,
    };
  }
  return null;
}

/** Why the group cannot be deleted yet, or null when it can. */
export function getDeleteGroupBlock(input: { balancesLoaded: boolean; canDelete: boolean }): ActionBlock | null {
  if (!input.balancesLoaded) return BALANCES_LOADING;
  if (!input.canDelete) return GROUP_NOT_SETTLED;
  return null;
}

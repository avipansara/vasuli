import { ActivityRowCard } from '@/components/activity/activity-row-card';
import { ExpenseSwipeable } from '@/components/expenses/expense-swipeable';
import { useCurrency } from '@/contexts/currency-context';
import type { FriendActivityItem } from '@/services/friend-detail-service';
import { buildFriendExpenseActivityView } from '@/utils/activity-row-view';
import { formatExpenseShortDate } from '@/utils/expense-date';
import type { MutableRefObject } from 'react';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

const SPACING = 10;

type ExpenseItem = Extract<FriendActivityItem, { type: 'expense' | 'group_expense' }>;

type FriendExpenseActivityProps = {
  item: ExpenseItem;
  currentUserId: string;
  swipeableRefs: MutableRefObject<Map<string, SwipeableMethods>>;
  deletingExpenseId: string | null;
  onEditExpense: (expenseId: string) => void;
  onDeleteExpense: (expenseId: string) => void;
  onOpenExpense: (expenseId: string) => void;
  friendName: string;
  /** Group expenses are edited from the group, not here. */
  readOnly?: boolean;
};

/** An expense on a friend page: what it means between you and this friend. */
export function FriendExpenseActivity({
  item,
  currentUserId,
  swipeableRefs,
  deletingExpenseId,
  onEditExpense,
  onDeleteExpense,
  onOpenExpense,
  friendName,
  readOnly = false,
}: FriendExpenseActivityProps) {
  const { formatCurrency } = useCurrency();
  const expense = item.expense;
  const canEdit = !readOnly && (expense.createdBy === currentUserId || expense.paidBy === currentUserId);
  const dateLabel = formatExpenseShortDate(expense);
  const view = buildFriendExpenseActivityView(expense, { currentUserId, friendName, formatCurrency, dateLabel });

  return (
    <ExpenseSwipeable
      expenseId={expense.id}
      description={expense.description}
      edit={canEdit ? {
        onEdit: () => onEditExpense(expense.id),
        onDelete: () => onDeleteExpense(expense.id),
        deleting: deletingExpenseId === expense.id,
      } : undefined}
      swipeableRefs={swipeableRefs}
      spacing={SPACING}>
      <ActivityRowCard
        icon={{ kind: 'category', category: expense.category, automatic: view.isAutomatic }}
        title={expense.description}
        badges={view.isAutomatic ? ['auto'] : []}
        meta={{ kind: 'text', text: view.meta }}
        context={view.context}
        timeLabel={dateLabel}
        hasReceipt={view.hasReceipt}
        hasNotes={view.hasNotes}
        money={view.money}
        onPress={() => onOpenExpense(expense.id)}
        accessibilityLabel={view.accessibilityLabel}
        accessibilityHint={canEdit
          ? 'Opens the expense details. Swipe right to edit or left to delete'
          : 'Opens the expense details'}
        marginBottom={SPACING}
      />
    </ExpenseSwipeable>
  );
}

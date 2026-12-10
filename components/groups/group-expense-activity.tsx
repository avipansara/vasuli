import { ActivityRowCard } from '@/components/activity/activity-row-card';
import { ExpenseSwipeable } from '@/components/expenses/expense-swipeable';
import { useCurrency } from '@/contexts/currency-context';
import type { GroupExpenseView } from '@/services/group-detail-read-model';
import { formatExpenseShortDate } from '@/utils/expense-date';
import { buildGroupExpenseActivityView } from '@/utils/activity-row-view';
import type { MutableRefObject } from 'react';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

const SPACING = 10;

type GroupExpenseActivityProps = {
  expense: GroupExpenseView;
  currentUserId: string;
  /** Edit and Delete swipe actions; omit when the viewer cannot edit. */
  edit?: { onEdit: () => void; onDelete: () => void; deleting?: boolean };
  onOpen: () => void;
  swipeableRefs: MutableRefObject<Map<string, SwipeableMethods>>;
};

/** A group expense card: who paid, how it was split, and what it means for you. */
export function GroupExpenseActivity({ expense, currentUserId, edit, onOpen, swipeableRefs }: GroupExpenseActivityProps) {
  const { formatCurrency } = useCurrency();
  const dateLabel = formatExpenseShortDate(expense);
  const view = buildGroupExpenseActivityView(expense, { currentUserId, formatCurrency, dateLabel });

  return (
    <ExpenseSwipeable
      expenseId={expense.id}
      description={expense.description}
      edit={edit}
      swipeableRefs={swipeableRefs}
      spacing={SPACING}>
      <ActivityRowCard
        icon={{ kind: 'category', category: expense.category, automatic: view.isAutomatic }}
        title={expense.description}
        badges={view.isAutomatic ? ['auto'] : []}
        meta={{ kind: 'text', text: view.meta }}
        timeLabel={dateLabel}
        hasReceipt={view.hasReceipt}
        hasNotes={view.hasNotes}
        money={view.money}
        onPress={onOpen}
        accessibilityLabel={view.accessibilityLabel}
        accessibilityHint={edit
          ? 'Opens the expense details. Swipe right to edit or left to delete'
          : 'Opens the expense details'}
        marginBottom={SPACING}
      />
    </ExpenseSwipeable>
  );
}

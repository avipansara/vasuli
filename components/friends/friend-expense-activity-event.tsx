import { ActivityRowCard } from '@/components/activity/activity-row-card';
import { useCurrency } from '@/contexts/currency-context';
import type { FriendActivityItem } from '@/services/friend-detail-service';
import { buildExpenseEventActivityView } from '@/utils/activity-row-view';

type ExpenseActivityEvent = Extract<FriendActivityItem, { type: 'expense_activity' }>;

type FriendExpenseActivityEventProps = {
  item: ExpenseActivityEvent;
  currentUserId: string;
  friendName: string;
  /** Formats the card date ("Dec 2"). */
  formatDate: (timestamp: number) => string;
  onOpenExpense: (expenseId: string) => void;
};

/** "Priya edited Dinner": an edit or deletion of an expense with this friend. */
export function FriendExpenseActivityEvent({
  item,
  currentUserId,
  friendName,
  formatDate,
  onOpenExpense,
}: FriendExpenseActivityEventProps) {
  const { formatCurrency } = useCurrency();
  const dateLabel = formatDate(item.date);
  const view = buildExpenseEventActivityView({
    description: item.description,
    isDeleted: item.isDeleted,
    actorIsYou: item.userId === currentUserId,
    actorName: item.userName || friendName,
    amount: item.amount,
    groupId: item.groupId,
    groupName: item.groupName,
    changes: item.changes,
    dateLabel,
    formatCurrency,
  });

  return (
    <ActivityRowCard
      icon={item.isDeleted ? { kind: 'deleted' } : { kind: 'category' }}
      title={view.title}
      headline={view.headline}
      meta={view.meta}
      context={view.context}
      timeLabel={dateLabel}
      money={view.money}
      dimmed={item.isDeleted}
      onPress={() => onOpenExpense(item.targetId)}
      accessibilityLabel={view.accessibilityLabel}
      accessibilityHint="Opens expense details"
    />
  );
}

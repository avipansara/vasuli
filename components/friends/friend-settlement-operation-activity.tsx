import { SettlementActivityCard, type SettlementDetailRow } from '@/components/settlements/settlement-activity-card';
import type { FriendSettlementOperationItem } from '@/services/friend-detail-service';
import {
  getFriendOperationCashAmount,
  getFriendOperationDisplayKind,
} from '@/services/friend-settlement-operation-view';
import { buildFriendSettlementActivityView } from '@/utils/activity-row-view';
import { formatCurrency } from '@/utils/currency';
import type { MutableRefObject } from 'react';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

type FriendSettlementOperationActivityProps = {
  item: FriendSettlementOperationItem;
  friendName: string;
  /** Formats the card date ("Aug 20") and the deletion date. */
  formatDate: (timestamp: number) => string;
  canDelete: boolean;
  isDeleting?: boolean;
  /**
   * Local post-success mark from the shared Delete flow. The server deleted
   * the operation but activity has not refreshed yet (or refresh failed), so
   * the row renders its Deleted state instead of looking settled.
   */
  isDeletedOverride?: boolean;
  onDelete: () => void;
  onOpenGroup?: (groupId: string) => void;
  swipeableRefs: MutableRefObject<Map<string, SwipeableMethods>>;
};

/**
 * One payment or balance clearing with this friend (ADR-0001: one activity
 * per operation). A payment leads with the actual cash; a clearing never
 * invents a cash amount from cancellations.
 */
export function FriendSettlementOperationActivity({
  item,
  friendName,
  formatDate,
  canDelete,
  isDeleting = false,
  isDeletedOverride = false,
  onDelete,
  onOpenGroup,
  swipeableRefs,
}: FriendSettlementOperationActivityProps) {
  const projection = item.projection;
  const operationId = item.operationId;
  const isDeleted = projection.isDeleted || isDeletedOverride;
  const isPayment = getFriendOperationDisplayKind(projection) === 'payment';
  const cash = getFriendOperationCashAmount(projection);
  const currency = projection.currency ?? 'USD';
  const formattedCash = formatCurrency(cash, currency);
  const cancellations = projection.cancellations;
  const dateLabel = formatDate(item.date);

  const view = buildFriendSettlementActivityView({
    isPayment,
    isDeleted,
    direction: item.direction,
    cash,
    currency,
    friendName,
    clearedCount: cancellations.length,
    dateLabel,
    formatCurrency,
  });

  const notes: string[] = [];
  if (isDeleted && projection.reversedAt) notes.push(`Deleted on ${formatDate(projection.reversedAt)}`);
  const rows: SettlementDetailRow[] = cancellations.map(cancellation => {
    const groupName = item.groupNames?.[cancellation.groupId] ?? 'Shared group';
    return {
      id: cancellation.id,
      title: groupName,
      label: 'Balance cleared',
      note: 'No additional payment',
      amount: formatCurrency(cancellation.amount, cancellation.currency),
      onPressTitle: onOpenGroup ? () => onOpenGroup(cancellation.groupId) : undefined,
      accessibilityTitleLabel: `Open ${groupName} group`,
    };
  });

  return (
    <SettlementActivityCard
      itemId={item.id}
      title={view.title}
      meta={view.meta}
      dateLabel={dateLabel}
      money={view.money}
      accessibilityLabel={view.accessibilityLabel}
      isDeleted={isDeleted}
      isDeleting={isDeleting}
      hasDetails={cancellations.length > 0 || isDeleted}
      detailNotes={notes}
      detailRows={rows}
      detailsAccessibilityHint="Shows the balance adjustments included in this settlement"
      canDelete={canDelete}
      onDelete={onDelete}
      deleteAccessibilityLabel={isPayment
        ? `Delete settlement, ${formattedCash}, ${friendName}`
        : `Delete balance clearing with ${friendName}`}
      deleteAccessibilityHint={isPayment
        ? 'Deletes this settlement and undoes linked balance adjustments after confirmation'
        : 'Undoes this balance clearing and linked balance adjustments after confirmation'}
      swipeableRefs={swipeableRefs}
      testID={`friend-settlement-operation-${operationId}`}
      deleteTestID={`delete-settlement-operation-${operationId}`}
      detailsToggleTestID={`friend-balance-details-toggle-${operationId}`}
    />
  );
}

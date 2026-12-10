import { SettlementActivityCard, type SettlementDetailRow } from '@/components/settlements/settlement-activity-card';
import {
  getGroupOperationDisplayKind,
  getGroupOperationParticipants,
} from '@/services/group-settlement-operation-view';
import {
  getGroupLocalCashAmount,
  getGroupLocalCancellations,
  type SettlementOperationProjection,
} from '@/services/settlement-operation-projection';
import { buildGroupSettlementActivityView } from '@/utils/activity-row-view';
import { formatCurrency } from '@/utils/currency';
import type { MutableRefObject } from 'react';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

type GroupSettlementOperationActivityProps = {
  projection: SettlementOperationProjection;
  groupId: string;
  currentUserId: string;
  payerName: string;
  payeeName: string;
  /** Formats the card date ("Nov 28") and the deletion date. */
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
  swipeableRefs: MutableRefObject<Map<string, SwipeableMethods>>;
};

/**
 * One group payment or balance clearing (ADR-0001: one activity per
 * operation). Only this group's history renders here; Balance details lists
 * the cash and clearings recorded in this group.
 */
export function GroupSettlementOperationActivity({
  projection,
  groupId,
  currentUserId,
  payerName,
  payeeName,
  formatDate,
  canDelete,
  isDeleting = false,
  isDeletedOverride = false,
  onDelete,
  swipeableRefs,
}: GroupSettlementOperationActivityProps) {
  const operationId = projection.operationId;
  const isDeleted = projection.isDeleted || isDeletedOverride;
  const isPayment = getGroupOperationDisplayKind(projection, groupId) === 'payment';
  const cash = getGroupLocalCashAmount(projection, groupId);
  const localCancellations = getGroupLocalCancellations(projection, groupId);
  const currency = projection.currency ?? 'USD';
  const formattedCash = formatCurrency(cash, currency);
  const participants = getGroupOperationParticipants(projection, groupId);
  const isPayerYou = participants?.fromUserId === currentUserId;
  const isPayeeYou = participants?.toUserId === currentUserId;
  const dateLabel = formatDate(projection.originalDate);

  const view = buildGroupSettlementActivityView({
    isPayment,
    isDeleted,
    cash,
    currency,
    payerName,
    payeeName,
    isPayerYou,
    isPayeeYou,
    clearedCount: localCancellations.length,
    dateLabel,
    formatCurrency,
  });

  const notes: string[] = [];
  if (isDeleted && projection.reversedAt) notes.push(`Deleted on ${formatDate(projection.reversedAt)}`);
  if (!isPayment) notes.push('No payment was made in this group');
  const rows: SettlementDetailRow[] = [];
  if (cash > 0) {
    rows.push({ id: `cash-${operationId}`, title: 'Payment in this group', note: 'Cash recorded in this group', amount: formattedCash });
  }
  for (const cancellation of localCancellations) {
    rows.push({
      id: cancellation.id,
      title: 'Balance cleared',
      note: 'No additional payment',
      amount: formatCurrency(cancellation.amount, cancellation.currency),
    });
  }

  return (
    <SettlementActivityCard
      itemId={`group-operation:${operationId}`}
      title={view.title}
      meta={view.meta}
      dateLabel={dateLabel}
      money={view.money}
      accessibilityLabel={view.accessibilityLabel}
      isDeleted={isDeleted}
      isDeleting={isDeleting}
      hasDetails={localCancellations.length > 0 || isDeleted || !isPayment}
      detailNotes={notes}
      detailRows={rows}
      detailsAccessibilityHint="Shows this group's payment and balance adjustment history for this settlement"
      canDelete={canDelete}
      onDelete={onDelete}
      deleteAccessibilityLabel={isPayment
        ? `Delete settlement, ${formattedCash}, ${isPayerYou ? payeeName : payerName}`
        : 'Delete balance clearing in this group'}
      deleteAccessibilityHint={isPayment
        ? 'Deletes this settlement and undoes linked balance adjustments, including in other groups, after confirmation'
        : 'Undoes this balance clearing and linked balance adjustments, including in other groups, after confirmation'}
      swipeableRefs={swipeableRefs}
      testID={`group-settlement-operation-${operationId}`}
      deleteTestID={`delete-group-settlement-operation-${operationId}`}
      detailsToggleTestID={`group-balance-details-toggle-${operationId}`}
    />
  );
}

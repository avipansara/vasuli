import { ActivityRowCard } from '@/components/activity/activity-row-card';
import { ThemedText } from '@/components/themed-text';
import { SettlementOperationDeleteSwipeAction } from '@/components/settlements/settlement-operation-activity-shell';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { ActivityCardMoney } from '@/utils/activity-card-view';
import { useState, type MutableRefObject } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

const SPACING = 10;

export type SettlementDetailRow = {
  id: string;
  title: string;
  label?: string;
  note?: string;
  amount: string;
  /** Makes the title a link, such as to the group the balance was in. */
  onPressTitle?: () => void;
  accessibilityTitleLabel?: string;
};

type SettlementActivityCardProps = {
  /** Key for the swipeable ref map. */
  itemId: string;
  title: string;
  meta: string;
  dateLabel: string;
  money?: ActivityCardMoney;
  accessibilityLabel: string;
  isDeleted: boolean;
  isDeleting: boolean;
  /** Shows the Details link; the notes and rows appear when it is opened. */
  hasDetails: boolean;
  detailNotes: string[];
  detailRows: SettlementDetailRow[];
  detailsAccessibilityHint: string;
  canDelete: boolean;
  onDelete: () => void;
  deleteAccessibilityLabel: string;
  deleteAccessibilityHint: string;
  swipeableRefs: MutableRefObject<Map<string, SwipeableMethods>>;
  testID: string;
  deleteTestID: string;
  detailsToggleTestID: string;
};

/**
 * One payment or balance clearing in a friend or group activity list: the
 * activity card with swipe to delete and Balance details opened in place.
 */
export function SettlementActivityCard({
  itemId,
  title,
  meta,
  dateLabel,
  money,
  accessibilityLabel,
  isDeleted,
  isDeleting,
  hasDetails,
  detailNotes,
  detailRows,
  detailsAccessibilityHint,
  canDelete,
  onDelete,
  deleteAccessibilityLabel,
  deleteAccessibilityHint,
  swipeableRefs,
  testID,
  deleteTestID,
  detailsToggleTestID,
}: SettlementActivityCardProps) {
  const { friendDetail, activityCard: palette } = useThemeColors();
  const [expanded, setExpanded] = useState(false);
  const showDelete = canDelete && !isDeleted;

  const handleDelete = () => {
    if (isDeleting) return;
    swipeableRefs.current.get(itemId)?.close();
    onDelete();
  };
  const toggleDetails = () => setExpanded(value => !value);
  const accessibilityActions = [
    ...(hasDetails ? [{ name: 'toggleDetails', label: expanded ? 'Hide balance details' : 'Show balance details' }] : []),
    ...(showDelete && !isDeleting ? [{ name: 'delete', label: deleteAccessibilityLabel }] : []),
  ];

  return (
    <ReanimatedSwipeable
      ref={(ref) => {
        if (ref) swipeableRefs.current.set(itemId, ref);
        else swipeableRefs.current.delete(itemId);
      }}
      renderRightActions={showDelete ? (_progress, translation) => (
        <SettlementOperationDeleteSwipeAction
          translation={translation}
          backgroundColor={friendDetail.dangerSurface}
          iconColor={friendDetail.danger}
          onPress={handleDelete}
          accessibilityLabel={deleteAccessibilityLabel}
          accessibilityHint={deleteAccessibilityHint}
          disabled={isDeleting}
          testID={deleteTestID}
        />
      ) : undefined}
      overshootRight={false}
      friction={2}
      overshootFriction={8}
      enableTrackpadTwoFingerGesture
      containerStyle={{ overflow: 'visible' }}>
      <ActivityRowCard
        testID={testID}
        icon={{ kind: isDeleted ? 'deleted' : 'settlement' }}
        title={title}
        badges={isDeleted ? ['deleted'] : isDeleting ? ['deleting'] : []}
        meta={{ kind: 'text', text: meta }}
        timeLabel={dateLabel}
        money={money}
        dimmed={isDeleted}
        contextAction={hasDetails ? {
          label: 'Details',
          expanded,
          onPress: toggleDetails,
          testID: detailsToggleTestID,
          accessibilityLabel: `Balance details for ${title}`,
          accessibilityHint: detailsAccessibilityHint,
        } : undefined}
        accessibilityLabel={`${accessibilityLabel}${isDeleting ? ', Deleting' : ''}${expanded ? ', Balance details expanded' : ''}`}
        accessibilityActions={accessibilityActions.length ? accessibilityActions : undefined}
        onAccessibilityAction={(event) => {
          if (event.nativeEvent.actionName === 'delete') handleDelete();
          if (event.nativeEvent.actionName === 'toggleDetails') toggleDetails();
        }}
        marginBottom={SPACING}>
        {hasDetails && expanded ? (
          <View>
            {detailNotes.map(note => (
              <ThemedText key={note} style={[styles.note, { color: palette.secondary }]}>{note}</ThemedText>
            ))}
            {detailRows.map(row => (
              <View key={row.id} style={styles.row}>
                <View style={styles.rowInfo}>
                  {row.onPressTitle ? (
                    <TouchableOpacity
                      accessibilityRole="button"
                      accessibilityLabel={row.accessibilityTitleLabel ?? row.title}
                      hitSlop={12}
                      activeOpacity={0.7}
                      onPress={row.onPressTitle}>
                      <ThemedText type="defaultSemiBold" style={[styles.rowTitle, { color: palette.tonePositive }]}>
                        {row.title}
                      </ThemedText>
                    </TouchableOpacity>
                  ) : (
                    <ThemedText type="defaultSemiBold" style={[styles.rowTitle, { color: palette.title }]}>
                      {row.title}
                    </ThemedText>
                  )}
                  {row.label ? (
                    <ThemedText style={[styles.note, { color: palette.secondary }]}>{row.label}</ThemedText>
                  ) : null}
                  {row.note ? (
                    <ThemedText style={[styles.note, { color: palette.secondary }]}>{row.note}</ThemedText>
                  ) : null}
                </View>
                <ThemedText type="defaultSemiBold" style={[styles.amount, { color: palette.title }]}>
                  {row.amount}
                </ThemedText>
              </View>
            ))}
          </View>
        ) : null}
      </ActivityRowCard>
    </ReanimatedSwipeable>
  );
}

const styles = StyleSheet.create({
  note: {
    fontSize: 12,
    lineHeight: 16,
    marginTop: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingTop: 10,
  },
  rowInfo: {
    flex: 1,
    minWidth: 0,
  },
  rowTitle: {
    fontSize: 14,
    lineHeight: 20,
  },
  amount: {
    fontSize: 14,
    marginLeft: 8,
  },
});

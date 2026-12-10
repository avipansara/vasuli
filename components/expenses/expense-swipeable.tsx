import { SwipeAction } from '@/components/ui/swipe-action';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { MutableRefObject, ReactNode } from 'react';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

type ExpenseSwipeableProps = {
  expenseId: string;
  description: string;
  /** Edit and Delete swipe actions; omit when the viewer cannot edit. */
  edit?: { onEdit: () => void; onDelete: () => void; deleting?: boolean };
  swipeableRefs: MutableRefObject<Map<string, SwipeableMethods>>;
  /** Gap below the card, matched by the swipe actions. */
  spacing: number;
  children: ReactNode;
};

/** Swipe right to edit and left to delete an expense card. */
export function ExpenseSwipeable({ expenseId, description, edit, swipeableRefs, spacing, children }: ExpenseSwipeableProps) {
  const { friendDetail } = useThemeColors();
  return (
    <ReanimatedSwipeable
      ref={(ref) => {
        if (ref) swipeableRefs.current.set(expenseId, ref);
        else swipeableRefs.current.delete(expenseId);
      }}
      renderLeftActions={edit ? (_progress, translation) => (
        <SwipeAction
          translation={translation}
          side="left"
          backgroundColor={friendDetail.actionSurface}
          iconColor={friendDetail.actionIcon}
          label="Edit"
          icon="pencil"
          onPress={edit.onEdit}
          accessibilityLabel={`Edit ${description}`}
          accessibilityHint="Opens the edit expense screen"
          marginBottom={spacing}
        />
      ) : undefined}
      renderRightActions={edit ? (_progress, translation) => (
        <SwipeAction
          translation={translation}
          side="right"
          backgroundColor={friendDetail.dangerSurface}
          iconColor={friendDetail.danger}
          label="Delete"
          icon="trash"
          onPress={edit.onDelete}
          accessibilityLabel={`Delete ${description}`}
          accessibilityHint="Deletes this expense after confirmation"
          accessibilityState={{ busy: Boolean(edit.deleting) }}
          marginBottom={spacing}
        />
      ) : undefined}
      overshootLeft={false}
      overshootRight={false}
      friction={2}
      overshootFriction={8}
      enableTrackpadTwoFingerGesture
      containerStyle={{ overflow: 'visible' }}>
      {children}
    </ReanimatedSwipeable>
  );
}

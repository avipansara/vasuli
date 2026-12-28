import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import Reanimated, { type SharedValue, useAnimatedStyle } from 'react-native-reanimated';
import { StyleSheet, TouchableOpacity } from 'react-native';

type SwipeActionProps = {
  translation: SharedValue<number>;
  side: 'left' | 'right';
  backgroundColor: string;
  iconColor: string;
  icon: 'pencil' | 'trash' | 'trash.fill';
  label: string;
  onPress: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  accessibilityState?: { busy?: boolean };
  /** Matches the gap below the row it sits behind. */
  marginBottom?: number;
  /** Matches the corners of the row it sits behind. */
  borderRadius?: number;
};

/** Edit or delete button revealed by swiping a list row; fades in as the row moves. */
export function SwipeAction({
  translation,
  side,
  backgroundColor,
  iconColor,
  icon,
  label,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  accessibilityState,
  marginBottom = 8,
  borderRadius = 12,
}: SwipeActionProps) {
  const actionStyle = useAnimatedStyle(() => ({
    opacity: Math.min(1, Math.max(0, (side === 'left' ? translation.get() : -translation.get()) / 80)),
  }));

  return (
    <Reanimated.View
      style={[side === 'left' ? styles.left : styles.right, { backgroundColor, marginBottom, borderRadius }, actionStyle]}>
      <TouchableOpacity
        onPress={onPress}
        accessibilityRole="button"
        accessibilityLabel={accessibilityLabel}
        accessibilityHint={accessibilityHint}
        accessibilityState={accessibilityState}
        style={styles.button}>
        <IconSymbol name={icon} size={20} color={iconColor} />
        <ThemedText style={[styles.label, { color: iconColor }]}>{label}</ThemedText>
      </TouchableOpacity>
    </Reanimated.View>
  );
}

const styles = StyleSheet.create({
  left: {
    justifyContent: 'center',
    alignItems: 'flex-start',
    width: 80,
  },
  right: {
    justifyContent: 'center',
    alignItems: 'flex-end',
    width: 80,
  },
  button: {
    justifyContent: 'center',
    alignItems: 'center',
    width: 80,
    height: '100%',
    gap: 4,
  },
  label: {
    fontSize: 12,
    fontWeight: '600',
  },
});

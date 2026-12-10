import { ThemedText } from '@/components/themed-text';
import { useThemeColors } from '@/hooks/use-theme-colors';
import React from 'react';
import { Platform, Pressable, StyleSheet, View, type StyleProp, type ViewStyle } from 'react-native';

interface SegmentedControlProps<T extends string> {
  options: readonly { value: T; label: string }[];
  value: T;
  onChange: (value: T) => void;
  accessibilityLabel: string;
  disabled?: boolean;
  /** Prefix for each segment's `testID`, followed by `-<value>`. */
  testID?: string;
  style?: StyleProp<ViewStyle>;
}

export function SegmentedControl<T extends string>({ options, value, onChange, accessibilityLabel, disabled, testID, style }: SegmentedControlProps<T>) {
  const { settings: theme } = useThemeColors();
  return (
    <View accessibilityRole="radiogroup" accessibilityLabel={accessibilityLabel} style={[styles.track, { backgroundColor: theme.segmentTrack }, style]}>
      {options.map(option => {
        const checked = option.value === value;
        return (
          <Pressable
            key={option.value}
            testID={testID ? `${testID}-${option.value}` : undefined}
            accessibilityRole="radio"
            accessibilityLabel={option.label}
            accessibilityState={{ checked, disabled }}
            disabled={disabled}
            onPress={() => { if (!checked) onChange(option.value); }}
            style={[styles.segment, checked && [styles.selected, { backgroundColor: theme.segmentSelected, shadowColor: theme.segmentShadow }]]}>
            <ThemedText
              numberOfLines={1}
              adjustsFontSizeToFit
              style={[styles.label, { color: checked ? theme.segmentSelectedText : theme.segmentText }, checked && styles.labelSelected]}>
              {option.label}
            </ThemedText>
          </Pressable>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  track: { flexDirection: 'row', borderRadius: 12, padding: 3 },
  segment: { flex: 1, minHeight: 40, alignItems: 'center', justifyContent: 'center', borderRadius: 10, paddingHorizontal: 4 },
  selected: Platform.select({
    ios: { shadowOpacity: 0.12, shadowRadius: 4, shadowOffset: { width: 0, height: 1 } },
    default: { elevation: 1 },
  }),
  label: { fontSize: 15, fontFamily: 'Manrope_500Medium' },
  labelSelected: { fontFamily: 'Manrope_700Bold' },
});

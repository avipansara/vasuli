import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Skeleton } from '@/components/ui/skeleton';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { sameSplitTarget, splitTargetKey, type SplitTarget, type SplitTargetLabel } from '@/utils/split-target';
import { ScrollView, StyleSheet, TouchableOpacity, View } from 'react-native';

type SplitWithCardProps = {
  target: SplitTarget | null;
  label: SplitTargetLabel | null;
  loading: boolean;
  /** Opened from a group or friend: shown, but not changeable here. */
  locked: boolean;
  onPress: () => void;
  recents: { target: SplitTarget; label: SplitTargetLabel }[];
  onSelectRecent: (target: SplitTarget) => void;
};

/**
 * Who the expense is shared with, at the top of Add Expense. Tapping the card
 * opens the "Split with" sheet; the recent chips switch in one tap.
 */
export function SplitWithCard({ target, label, loading, locked, onPress, recents, onSelectRecent }: SplitWithCardProps) {
  const { colors, settle } = useThemeColors();
  const empty = !target || !label;
  const icon = target?.kind === 'friends' ? 'person.2.fill' : 'person.3.fill';
  const showRecents = !locked && recents.length > 0;

  return (
    <View style={styles.wrapper}>
      <TouchableOpacity
        testID="split-with-button"
        accessibilityRole="button"
        accessibilityLabel={empty ? 'Choose who to split with' : `Splitting with ${label.title}`}
        accessibilityHint={locked ? undefined : 'Opens a list of your groups and friends'}
        accessibilityState={{ disabled: locked || loading, busy: loading }}
        disabled={locked || loading}
        onPress={onPress}
        style={[
          styles.card,
          { backgroundColor: colors.card, borderColor: empty && !loading ? settle.selectedCardBorder : colors.border },
        ]}>
        <View style={[styles.icon, { backgroundColor: settle.selectedCardBackground }]}>
          <IconSymbol name={empty ? 'plus' : icon} size={18} color={settle.accentText} />
        </View>
        <View style={styles.copy}>
          <ThemedText style={[styles.caption, { color: colors.textSecondary }]}>Splitting with</ThemedText>
          {loading ? (
            <Skeleton width={140} height={18} borderRadius={6} />
          ) : (
            <ThemedText style={[styles.title, { color: empty ? settle.accentText : colors.text }]} numberOfLines={2}>
              {empty ? 'Choose a group or friends' : label.title}
            </ThemedText>
          )}
        </View>
        {!locked && <IconSymbol name="chevron.down" size={20} color={colors.textSecondary} />}
      </TouchableOpacity>

      {showRecents && (
        <ScrollView
          horizontal
          showsHorizontalScrollIndicator={false}
          keyboardShouldPersistTaps="handled"
          contentContainerStyle={styles.chips}
          accessibilityLabel="Recent">
          <ThemedText style={[styles.chipsLabel, { color: colors.textSecondary }]}>Recent</ThemedText>
          {recents.map(recent => {
            const selected = sameSplitTarget(recent.target, target);
            return (
              <TouchableOpacity
                key={splitTargetKey(recent.target)}
                accessibilityRole="button"
                accessibilityLabel={`Split with ${recent.label.title}`}
                accessibilityState={{ selected }}
                onPress={() => onSelectRecent(recent.target)}
                style={[
                  styles.chip,
                  selected
                    ? { backgroundColor: settle.selectedCardBackground, borderColor: settle.selectedCardBorder }
                    : { backgroundColor: colors.card, borderColor: colors.border },
                ]}>
                <ThemedText
                  numberOfLines={1}
                  style={[styles.chipText, { color: selected ? settle.accentText : colors.text }]}>
                  {recent.label.title}
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </ScrollView>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: 22,
    gap: 10,
  },
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    minHeight: 64,
    borderRadius: 14,
    borderWidth: 1,
  },
  icon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  copy: {
    flex: 1,
    gap: 2,
  },
  caption: {
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  title: {
    fontSize: 16,
    fontFamily: 'Manrope_700Bold',
  },
  chips: {
    alignItems: 'center',
    gap: 8,
    paddingRight: 8,
  },
  chipsLabel: {
    fontSize: 13,
    fontFamily: 'Manrope_600SemiBold',
    marginRight: 2,
  },
  chip: {
    minHeight: 44,
    maxWidth: 200,
    paddingHorizontal: 14,
    borderRadius: 22,
    borderWidth: 1,
    justifyContent: 'center',
  },
  chipText: {
    fontSize: 13,
    fontFamily: 'Manrope_700Bold',
  },
});

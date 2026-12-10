import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { describeSavedSchedule, type RecurringSaveResult } from '@/utils/recurring-save-summary';
import { StyleSheet, TouchableOpacity, View } from 'react-native';

type RecurringSavedCardProps = {
  result: RecurringSaveResult;
  postingCheckMessage: string;
  onViewAll: () => void;
};

export function RecurringSavedCard({ result, postingCheckMessage, onViewAll }: RecurringSavedCardProps) {
  const { colors } = useThemeColors();
  return (
    <View style={[styles.card, { backgroundColor: colors.card, borderColor: colors.border }]} accessibilityRole="summary">
      <ThemedText style={[styles.title, { color: colors.text }]}>{result.state}</ThemedText>
      <ThemedText style={{ color: colors.textSecondary }}>{describeSavedSchedule(result)}</ThemedText>
      {!!postingCheckMessage && <ThemedText accessibilityRole="alert" style={{ color: colors.textSecondary }}>{postingCheckMessage}</ThemedText>}
      <TouchableOpacity accessibilityRole="link" accessibilityLabel="View recurring expenses" onPress={onViewAll} style={styles.link}>
        <ThemedText style={{ color: colors.tint, fontWeight: '700' }}>View recurring expenses</ThemedText>
        <IconSymbol name="chevron.right" size={14} color={colors.tint} />
      </TouchableOpacity>
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderRadius: 16,
    gap: 6,
  },
  title: {
    fontSize: 17,
    fontWeight: '700',
  },
  link: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    gap: 4,
    marginTop: 2,
  },
});

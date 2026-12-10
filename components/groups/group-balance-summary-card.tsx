import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { useCurrency } from '@/contexts/currency-context';
import { useSurfacePalette } from '@/hooks/use-surface-palette';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { getGroupBalanceSummary } from '@/utils/group-detail-view';
import { LinearGradient } from 'expo-linear-gradient';
import { StyleSheet, TouchableOpacity, View } from 'react-native';

type GroupBalanceSummaryCardProps = {
  groupName: string;
  memberCount: number;
  /** The viewer's net group balance: positive means they are owed. */
  balance: number;
  currency: string;
  /** Show Settle Up: the viewer has a balance and the group is not settled. */
  canSettle: boolean;
  onSettleUp: () => void;
};

/** The viewer's balance in this group, with Settle Up when they have one. */
export function GroupBalanceSummaryCard({
  groupName,
  memberCount,
  balance,
  currency,
  canSettle,
  onSettleUp,
}: GroupBalanceSummaryCardProps) {
  const { groupSummary: theme } = useThemeColors();
  const palette = useSurfacePalette();
  const { formatCurrency } = useCurrency();
  const summary = getGroupBalanceSummary(balance);
  const amountText = formatCurrency(Math.abs(balance), currency);
  const tone = {
    positive: { gradient: theme.gradientPositive, heading: theme.headingPositive, amount: theme.amountPositive },
    negative: { gradient: theme.gradientNegative, heading: theme.headingNegative, amount: theme.amountNegative },
    neutral: { gradient: theme.gradientNeutral, heading: theme.headingNeutral, amount: theme.amountNeutral },
  }[summary.tone];

  return (
    <View style={styles.section}>
      <LinearGradient
        colors={tone.gradient}
        start={{ x: 1, y: 0 }}
        end={{ x: 0, y: 1 }}
        style={[styles.card, {
          shadowColor: theme.shadow,
          shadowOffset: { width: 0, height: theme.shadowOffsetY },
          shadowOpacity: theme.shadowOpacity,
          shadowRadius: theme.shadowRadius,
          elevation: theme.elevation,
        }]}>
        <View
          accessible
          accessibilityRole="summary"
          accessibilityLabel={`${groupName}, ${memberCount} members, ${summary.copy}, ${amountText}`}
          accessibilityLiveRegion="polite"
          style={styles.centered}>
          <ThemedText type="defaultSemiBold" style={[styles.heading, { color: tone.heading }]}>
            {summary.heading}
          </ThemedText>
          <ThemedText type="subtitle" style={[styles.amount, { color: tone.amount }]}>
            {summary.sign}{amountText}
          </ThemedText>
          <ThemedText style={[styles.subtitle, { color: palette.secondary }]}>
            Across {memberCount} members
          </ThemedText>
        </View>

        {canSettle && (
          <View style={styles.actions}>
            <TouchableOpacity
              style={[styles.settleButton, { backgroundColor: theme.settleButton }]}
              accessibilityRole="button"
              accessibilityLabel={`Settle up in ${groupName}`}
              accessibilityHint="Opens the settlement form"
              onPress={onSettleUp}>
              <IconSymbol size={18} name="banknote" color={theme.onSettleButton} />
              <ThemedText style={[styles.settleText, { color: theme.onSettleButton }]}>Settle Up</ThemedText>
            </TouchableOpacity>
          </View>
        )}
      </LinearGradient>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 8,
  },
  card: {
    alignItems: 'center',
    paddingVertical: 24,
    paddingHorizontal: 16,
    borderRadius: 24,
  },
  centered: {
    alignItems: 'center',
  },
  heading: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  amount: {
    fontSize: 40,
    lineHeight: 50,
    marginBottom: 4,
  },
  subtitle: {
    fontSize: 14,
    marginBottom: 20,
  },
  actions: {
    width: '100%',
    paddingHorizontal: 8,
  },
  settleButton: {
    width: '100%',
    height: 48,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  settleText: {
    fontSize: 15,
    fontWeight: '600',
  },
});

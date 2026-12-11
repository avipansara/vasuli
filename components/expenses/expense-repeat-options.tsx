import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { RecurringExpenseCadence } from '@/types/database';
import { getRecurringScheduleIssueMessage, type RecurringScheduleIssue } from '@/utils/expense-form';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import { RecurringEndDateField, RecurringIssueBanner } from './expense-form-fields';

export type RepeatCadence = 'none' | RecurringExpenseCadence;

const REPEAT_OPTIONS = [
  { value: 'none', label: 'Does not repeat' },
  { value: 'weekly', label: 'Every week' },
  { value: 'monthly', label: 'Every month' },
] as const;

type ExpenseRepeatOptionsProps = {
  expanded: boolean;
  onToggleExpanded: () => void;
  cadence: RepeatCadence;
  onCadenceChange: (cadence: RepeatCadence) => void;
  firstExpenseLabel: string;
  timeZone: string;
  lastDueDate: Date | null;
  onLastDueDateChange: (date: Date | null) => void;
  firstExpenseDate: Date;
  issues: RecurringScheduleIssue[];
  error: string;
};

/** "More options" disclosure with the repeat choice and, when repeating, the schedule card. */
export function ExpenseRepeatOptions({
  expanded,
  onToggleExpanded,
  cadence,
  onCadenceChange,
  firstExpenseLabel,
  timeZone,
  lastDueDate,
  onLastDueDateChange,
  firstExpenseDate,
  issues,
  error,
}: ExpenseRepeatOptionsProps) {
  const { colors, recurring, settle, isDark } = useThemeColors();
  const isRecurring = cadence !== 'none';

  return (
    <>
      <TouchableOpacity
        testID="expense-more-options"
        accessibilityRole="button"
        accessibilityState={{ expanded }}
        onPress={onToggleExpanded}
        style={[styles.disclosure, { borderColor: colors.border, backgroundColor: colors.card }]}>
        <ThemedText style={styles.disclosureText}>
          {isRecurring && !expanded ? (cadence === 'weekly' ? 'Repeats weekly' : 'Repeats monthly') : 'More options'}
        </ThemedText>
        <IconSymbol name={expanded ? 'chevron.down' : 'chevron.right'} size={14} color={colors.textSecondary} />
      </TouchableOpacity>
      {expanded && (
        <View style={styles.section}>
          <ThemedText style={[styles.label, { color: colors.textSecondary }]}>Repeat</ThemedText>
          <View
            style={[styles.repeatOptions, { backgroundColor: colors.card, borderColor: colors.border }]}
            accessibilityRole="radiogroup"
            accessibilityLabel="Repeat schedule">
            {REPEAT_OPTIONS.map(option => {
              const selected = cadence === option.value;
              return (
                <TouchableOpacity
                  key={option.value}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: selected }}
                  accessibilityLabel={option.label}
                  testID={`expense-repeat-${option.value}`}
                  onPress={() => onCadenceChange(option.value)}
                  style={[styles.repeatOption, { backgroundColor: selected ? settle.buttonBackground : 'transparent' }]}>
                  <ThemedText style={{ color: selected ? settle.buttonText : colors.text, fontWeight: selected ? '700' : '500' }}>
                    {option.label}
                  </ThemedText>
                </TouchableOpacity>
              );
            })}
          </View>
          {isRecurring && (
            <View style={[styles.configCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
              <View style={[styles.infoBanner, { backgroundColor: recurring.noticeBackground, borderColor: colors.border }]}>
                <View style={[styles.iconBadge, { backgroundColor: isDark ? 'rgba(0,0,0,0.4)' : '#FFFFFF' }]}>
                  <IconSymbol name="arrow.trianglehead.2.clockwise" size={16} color={colors.tint} />
                </View>
                <View style={styles.infoContent}>
                  <ThemedText style={[styles.infoTitle, { color: colors.text }]}>
                    {cadence === 'weekly' ? 'Weekly schedule' : 'Monthly schedule'}
                  </ThemedText>
                  <ThemedText style={[styles.infoSubtext, { color: colors.textSecondary }]}>
                    First expense on {firstExpenseLabel} · Auto-added around 9:00 a.m. ({timeZone})
                  </ThemedText>
                </View>
              </View>

              <RecurringEndDateField
                value={lastDueDate}
                onChange={onLastDueDateChange}
                minimumDate={firstExpenseDate}
                pickerTestID="expense-last-due-picker"
              />

              {issues.map(issue => issue === 'payer-must-be-you' ? (
                <View key={issue} style={[styles.alertBanner, { backgroundColor: recurring.pausedBannerBackground, borderColor: recurring.pausedBannerBorder }]}>
                  <IconSymbol name="exclamationmark.triangle" size={16} color={recurring.paused} />
                  <ThemedText style={[styles.alertBannerText, { color: recurring.pausedText }]}>
                    {getRecurringScheduleIssueMessage(issue)}
                  </ThemedText>
                </View>
              ) : (
                <RecurringIssueBanner key={issue} message={getRecurringScheduleIssueMessage(issue)} />
              ))}
              {!!error && <RecurringIssueBanner message={error} />}
            </View>
          )}
        </View>
      )}
    </>
  );
}

const styles = StyleSheet.create({
  disclosure: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    gap: 12,
  },
  disclosureText: {
    flex: 1,
    fontSize: 16,
  },
  section: {
    marginTop: 20,
    marginBottom: 24,
  },
  label: {
    fontSize: 13,
    lineHeight: 18,
    fontFamily: 'Manrope_700Bold',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  repeatOptions: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  repeatOption: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  configCard: {
    marginTop: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    gap: 14,
  },
  infoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  iconBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  infoContent: {
    flex: 1,
    gap: 2,
  },
  infoTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
  },
  infoSubtext: {
    fontSize: 12,
    lineHeight: 16,
  },
  alertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  alertBannerText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
});

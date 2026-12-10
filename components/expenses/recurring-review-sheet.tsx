import { ThemedText } from '@/components/themed-text';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { RecurringExpenseCadence } from '@/types/database';
import { webSafeAreaProps } from '@/utils/web-safe-area';
import type { ReactNode } from 'react';
import {
  ActivityIndicator,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  TouchableOpacity,
  View,
  type StyleProp,
  type ViewStyle,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export type RecurringReviewShare = {
  id: string;
  name: string;
  shareAmount: number;
  percentage?: number;
};

type RecurringReviewSheetProps = {
  visible: boolean;
  onClose: () => void;
  onSave: () => void;
  canSave: boolean;
  saving: boolean;
  description: string;
  amount: number;
  currencySymbol: string;
  scopeLabel: string;
  splitLabel: string;
  cadence: RecurringExpenseCadence;
  startLabel: string;
  /** Formatted end date, or null when the schedule has no end. */
  endLabel: string | null;
  timeZone: string;
  shares: RecurringReviewShare[];
  /** True when the first expense is due today and will wait for the server to post it. */
  firstDueNow: boolean;
  error: string;
};

export function RecurringReviewSheet({
  visible,
  onClose,
  onSave,
  canSave,
  saving,
  description,
  amount,
  currencySymbol,
  scopeLabel,
  splitLabel,
  cadence,
  startLabel,
  endLabel,
  timeZone,
  shares,
  firstDueNow,
  error,
}: RecurringReviewSheetProps) {
  const { colors, settle } = useThemeColors();

  return (
    <Modal visible={visible} animationType="slide" presentationStyle="overFullScreen" transparent onRequestClose={onClose}>
      <View style={styles.backdrop}>
        <SheetContainer style={[styles.sheet, { backgroundColor: colors.modalBackground, borderColor: colors.border }]}>
          <ScrollView
            testID="recurring-review-scroll"
            style={styles.body}
            contentContainerStyle={styles.bodyContent}
            showsVerticalScrollIndicator
            keyboardShouldPersistTaps="handled"
            keyboardDismissMode="on-drag">
            <View style={styles.handle} />
            <ThemedText style={[styles.title, { color: colors.text }]}>Review recurring expense</ThemedText>
            <ThemedText style={[styles.description, { color: colors.text }]}>{description} · {currencySymbol}{amount.toFixed(2)}</ThemedText>
            <ThemedText style={[styles.meta, { color: colors.textSecondary }]}>{scopeLabel} · {splitLabel}</ThemedText>
            <ThemedText style={[styles.meta, { color: colors.textSecondary }]}>{cadence === 'weekly' ? 'Every week' : 'Every month'} · Start date {startLabel}</ThemedText>
            <ThemedText style={[styles.meta, { color: colors.textSecondary }]}>{endLabel ? `End date ${endLabel}` : 'End date: No end date'} · Paid by You</ThemedText>
            <ThemedText style={[styles.meta, { color: colors.textSecondary }]}>Around 9:00 a.m. in {timeZone}</ThemedText>
            <ThemedText style={[styles.sectionLabel, { color: colors.textSecondary }]}>Participants and shares</ThemedText>
            <View style={styles.participants}>
              {shares.map(share => (
                <View key={share.id} style={styles.participantRow}>
                  <ThemedText style={{ color: colors.text, flex: 1 }}>{share.name}</ThemedText>
                  <ThemedText style={[styles.shareAmount, { color: colors.text }]}>
                    {currencySymbol}{share.shareAmount.toFixed(2)}{share.percentage !== undefined ? ` · ${share.percentage}%` : ''}
                  </ThemedText>
                </View>
              ))}
            </View>
            <View testID="recurring-payment-warning" style={[styles.automaticWarning, { backgroundColor: colors.infoSurface, borderColor: colors.border }]}>
              <ThemedText style={{ color: colors.text }}>Vasuli will add this expense automatically on each due date. It cannot verify that you paid the bill.</ThemedText>
            </View>
            {firstDueNow && <ThemedText style={[styles.notice, { color: colors.textSecondary }]}>This expense is due today and will show Waiting to post until the server confirms it.</ThemedText>}
            {!!error && <ThemedText accessibilityRole="alert" style={[styles.notice, { color: colors.error }]}>{error}</ThemedText>}
          </ScrollView>
          <View style={[styles.actions, { backgroundColor: colors.modalBackground, borderTopColor: colors.border }]}>
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSave, busy: saving }}
              testID="save-recurring-expense-button"
              disabled={!canSave || saving}
              onPress={onSave}
              style={[styles.primaryButton, { backgroundColor: canSave ? settle.buttonBackground : colors.border }]}>
              {saving
                ? <ActivityIndicator color={settle.buttonText} />
                : <ThemedText style={{ color: canSave ? settle.buttonText : colors.textSecondary, fontWeight: '700' }}>Save recurring expense</ThemedText>}
            </TouchableOpacity>
            <TouchableOpacity testID="recurring-review-cancel" accessibilityRole="button" onPress={onClose} style={styles.cancelButton}>
              <ThemedText style={{ color: colors.textSecondary, fontWeight: '600' }}>Back to expense</ThemedText>
            </TouchableOpacity>
          </View>
        </SheetContainer>
      </View>
    </Modal>
  );
}

function SheetContainer({ children, style }: { children: ReactNode; style: StyleProp<ViewStyle> }) {
  if (Platform.OS === 'web') {
    return (
      <View testID="recurring-expense-review-sheet" {...webSafeAreaProps('review-sheet')} style={style}>
        {children}
      </View>
    );
  }

  return (
    <SafeAreaView testID="recurring-expense-review-sheet" edges={['bottom']} style={style}>
      {children}
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.48)',
  },
  sheet: {
    width: '100%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    flexShrink: 1,
    maxHeight: '94%',
  },
  body: {
    flexGrow: 1,
    flexShrink: 1,
  },
  bodyContent: {
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 16,
  },
  actions: {
    flexShrink: 0,
    borderTopWidth: 1,
    paddingHorizontal: 22,
    paddingTop: 8,
    paddingBottom: 8,
    gap: 4,
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(128,128,128,0.5)',
    marginBottom: 14,
  },
  title: {
    fontSize: 21,
    lineHeight: 28,
    fontWeight: '700',
    marginBottom: 12,
  },
  description: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
  },
  meta: {
    fontSize: 14,
    lineHeight: 19,
    marginTop: 4,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginTop: 18,
    marginBottom: 4,
  },
  participants: {
    gap: 2,
  },
  participantRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 8,
  },
  shareAmount: {
    fontVariant: ['tabular-nums'],
    textAlign: 'right',
    flexShrink: 1,
  },
  automaticWarning: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginTop: 14,
  },
  notice: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 8,
  },
  primaryButton: {
    minHeight: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  cancelButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
});

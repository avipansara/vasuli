import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { CURRENCY_OPTIONS, CURRENCY_SYMBOLS, type CurrencyCode } from '@/utils/currency';
import { formatDate } from '@/utils/date';
import DateTimePicker from '@react-native-community/datetimepicker';
import { useState, type Ref } from 'react';
import {
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  View,
  type TextInputInstance,
} from 'react-native';

type AmountFieldProps = {
  value: string;
  onChangeText: (value: string) => void;
  currencySymbol: string;
  testID: string;
  onSubmitEditing?: () => void;
  /** With both, a pill under the amount changes this expense's currency. */
  currency?: string;
  onCurrencyChange?: (currency: CurrencyCode) => void;
  /** False shows the amount read-only. Defaults to true. */
  editable?: boolean;
};

export function ExpenseAmountField({
  value,
  onChangeText,
  currencySymbol,
  testID,
  onSubmitEditing,
  currency,
  onCurrencyChange,
  editable = true,
}: AmountFieldProps) {
  const { colors, settle } = useThemeColors();
  const [choosingCurrency, setChoosingCurrency] = useState(false);
  const canChooseCurrency = editable && !!currency && !!onCurrencyChange;
  return (
    <View style={styles.amountSection}>
      <View style={[styles.amountCard, { backgroundColor: settle.heroBackground, borderColor: settle.heroBorder }]}>
        <ThemedText style={[styles.label, styles.amountLabel, { color: colors.textSecondary }]}>Amount</ThemedText>
        <View style={styles.amountInputRow}>
          <Text style={[styles.currencySymbol, { color: settle.accentText }]}>{currencySymbol}</Text>
          <TextInput
            style={[styles.amountInput, Platform.OS === 'android' && !value && styles.amountInputAndroidEmpty, { color: settle.accentText }]}
            value={value}
            onChangeText={onChangeText}
            placeholder="0.00"
            placeholderTextColor={colors.textSecondary}
            keyboardType="decimal-pad"
            returnKeyType="next"
            maxFontSizeMultiplier={1.4}
            onSubmitEditing={onSubmitEditing}
            blurOnSubmit={!onSubmitEditing}
            editable={editable}
            accessibilityLabel="Amount"
            accessibilityState={{ disabled: !editable }}
            testID={testID}
          />
        </View>
        {canChooseCurrency && (choosingCurrency ? (
          <View accessibilityRole="radiogroup" accessibilityLabel="Currency" style={styles.currencyOptions}>
            {CURRENCY_OPTIONS.map(option => {
              const selected = option.code === currency;
              return (
                <TouchableOpacity
                  key={option.code}
                  testID={`expense-currency-${option.code}`}
                  accessibilityRole="radio"
                  accessibilityLabel={`${option.name}, ${option.code}`}
                  accessibilityState={{ checked: selected }}
                  onPress={() => {
                    onCurrencyChange(option.code);
                    setChoosingCurrency(false);
                  }}
                  style={[
                    styles.currencyOption,
                    selected
                      ? { backgroundColor: settle.selectedCardBackground, borderColor: settle.selectedCardBorder }
                      : { borderColor: colors.border },
                  ]}>
                  <Text style={[styles.currencyOptionText, { color: selected ? settle.accentText : colors.text }]}>
                    {CURRENCY_SYMBOLS[option.code]} {option.code}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </View>
        ) : (
          <TouchableOpacity
            testID="expense-currency-button"
            accessibilityRole="button"
            accessibilityLabel={`Currency, ${currency}`}
            accessibilityHint="Changes the currency of this expense"
            onPress={() => setChoosingCurrency(true)}
            style={[styles.currencyPill, { backgroundColor: settle.selectedCardBackground }]}>
            <Text style={[styles.currencyPillText, { color: settle.accentText }]}>{currency}</Text>
            <IconSymbol name="chevron.down" size={14} color={settle.accentText} />
          </TouchableOpacity>
        ))}
      </View>
    </View>
  );
}

type DescriptionFieldProps = {
  value: string;
  onChangeText: (value: string) => void;
  placeholder: string;
  testID: string;
  inputRef?: Ref<TextInputInstance>;
};

export function ExpenseDescriptionField({ value, onChangeText, placeholder, testID, inputRef }: DescriptionFieldProps) {
  const { colors } = useThemeColors();
  return (
    <View style={styles.section}>
      <ThemedText style={[styles.label, { color: colors.textSecondary }]}>Description</ThemedText>
      <View style={[styles.inputContainer, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <IconSymbol name="doc.text" size={20} color={colors.textSecondary} />
        <TextInput
          ref={inputRef}
          style={[styles.textInput, { color: colors.text }]}
          value={value}
          onChangeText={onChangeText}
          placeholder={placeholder}
          placeholderTextColor={colors.textSecondary}
          returnKeyType="done"
          onSubmitEditing={() => Keyboard.dismiss()}
          accessibilityLabel="Description"
          testID={testID}
        />
      </View>
    </View>
  );
}

function usePicker() {
  const [open, setOpen] = useState(false);
  return {
    open,
    toggle: () => setOpen(current => !current),
    // Android shows a dialog that closes itself; the iOS spinner stays inline until toggled.
    afterPick: () => { if (Platform.OS !== 'ios') setOpen(false); },
    close: () => setOpen(false),
  };
}

type DateFieldProps = {
  label: string;
  value: Date;
  onChange: (date: Date) => void;
  accessibilityLabel: string;
  pickerTestID: string;
  /** Text shown instead of the formatted date, such as "Today". */
  displayText?: string;
};

export function ExpenseDateField({ label, value, onChange, accessibilityLabel, pickerTestID, displayText }: DateFieldProps) {
  const { colors } = useThemeColors();
  const picker = usePicker();
  const formatted = formatDate(value);
  return (
    <View style={styles.section}>
      <ThemedText style={[styles.label, { color: colors.textSecondary }]}>{label}</ThemedText>
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityLabel={`${accessibilityLabel}, ${formatted}`}
        accessibilityState={{ expanded: picker.open }}
        onPress={picker.toggle}
        style={[styles.inputContainer, { backgroundColor: colors.card, borderColor: colors.border }]}>
        <IconSymbol name="calendar" size={20} color={colors.textSecondary} />
        <ThemedText style={[styles.textInput, { color: colors.text }]}>{displayText ?? formatted}</ThemedText>
      </TouchableOpacity>
      {picker.open && (
        <DateTimePicker
          testID={pickerTestID}
          value={value}
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onValueChange={(_, date) => {
            picker.afterPick();
            if (date) onChange(date);
          }}
          onDismiss={picker.close}
        />
      )}
    </View>
  );
}

type EndDateFieldProps = {
  value: Date | null;
  onChange: (date: Date | null) => void;
  /** The earliest date the picker offers, and where it opens when no end date is set. */
  minimumDate: Date;
  pickerTestID: string;
  buttonTestID?: string;
};

export function RecurringEndDateField({ value, onChange, minimumDate, pickerTestID, buttonTestID }: EndDateFieldProps) {
  const { colors, isDark } = useThemeColors();
  const picker = usePicker();
  const formatted = value ? formatDate(value) : '';
  return (
    <View style={styles.endDateGroup}>
      <View style={styles.endDateHeader}>
        <ThemedText style={[styles.endDateLabel, { color: colors.text }]}>End date</ThemedText>
        <ThemedText style={[styles.hint, { color: colors.textSecondary }]}>Optional</ThemedText>
      </View>
      <View style={[styles.endDateRow, {
        backgroundColor: isDark ? 'rgba(255,255,255,0.04)' : 'rgba(0,0,0,0.03)',
        borderColor: colors.border,
      }]}>
        <IconSymbol name="calendar" size={18} color={colors.textSecondary} />
        <TouchableOpacity
          testID={buttonTestID}
          accessibilityRole="button"
          accessibilityLabel={value ? `End date, last eligible date ${formatted}` : 'End date optional, no end date selected'}
          accessibilityState={{ expanded: picker.open }}
          onPress={picker.toggle}
          style={styles.endDateButton}>
          <ThemedText style={[styles.endDateText, { color: value ? colors.text : colors.textSecondary }]}>
            {value ? formatted : 'No end date (repeats indefinitely)'}
          </ThemedText>
        </TouchableOpacity>
        {value && (
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Remove end date"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onPress={() => onChange(null)}
            style={styles.clearEndDate}>
            <IconSymbol name="xmark.circle.fill" size={18} color={colors.textSecondary} />
          </TouchableOpacity>
        )}
      </View>
      <ThemedText style={[styles.hint, styles.endDateHint, { color: colors.textSecondary }]}>
        {value
          ? 'Schedule cutoff. No expenses will be added after this date.'
          : 'Expenses will post automatically until you pause or stop them.'}
      </ThemedText>
      {picker.open && (
        <DateTimePicker
          testID={pickerTestID}
          value={value ?? minimumDate}
          minimumDate={minimumDate}
          mode="date"
          display={Platform.OS === 'ios' ? 'spinner' : 'default'}
          onValueChange={(_, date) => {
            picker.afterPick();
            if (date) onChange(date);
          }}
          onDismiss={picker.close}
        />
      )}
    </View>
  );
}

type IssueBannerProps = { message: string };

/** An inline validation or save error inside a recurring schedule card. */
export function RecurringIssueBanner({ message }: IssueBannerProps) {
  const { colors, isDark } = useThemeColors();
  return (
    <View style={[styles.issueBanner, {
      backgroundColor: isDark ? 'rgba(239, 68, 68, 0.15)' : 'rgba(239, 68, 68, 0.1)',
      borderColor: isDark ? 'rgba(239, 68, 68, 0.3)' : 'rgba(239, 68, 68, 0.2)',
    }]}>
      <IconSymbol name="exclamationmark.circle" size={16} color={colors.error} />
      <ThemedText accessibilityRole="alert" style={[styles.issueText, { color: colors.error }]}>{message}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  section: { marginBottom: 24 },
  label: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  amountSection: { marginBottom: 22 },
  amountCard: { borderRadius: 18, borderWidth: 1, padding: 18 },
  amountLabel: { marginBottom: 10 },
  amountInputRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  currencySymbol: { fontSize: 44, fontWeight: '700', marginRight: 4 },
  amountInput: { flexShrink: 1, fontSize: 44, fontWeight: '700', minWidth: 120, textAlign: 'center' },
  // Android centers an empty cursor inside the box, over the middle of the placeholder. While empty, size the
  // input to the placeholder so the cursor sits before it; the row keeps it centered.
  amountInputAndroidEmpty: { minWidth: 0, textAlign: 'left' },
  currencyPill: {
    alignSelf: 'center',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    minHeight: 44,
    paddingHorizontal: 14,
    marginTop: 6,
    borderRadius: 22,
  },
  currencyPillText: { fontSize: 13, fontFamily: 'Manrope_700Bold', letterSpacing: 0.4 },
  currencyOptions: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginTop: 6 },
  currencyOption: {
    minHeight: 44,
    minWidth: 80,
    paddingHorizontal: 12,
    borderRadius: 22,
    borderWidth: 1,
    alignItems: 'center',
    justifyContent: 'center',
  },
  currencyOptionText: { fontSize: 14, fontFamily: 'Manrope_700Bold' },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    gap: 12,
  },
  textInput: { flex: 1, fontSize: 16 },
  endDateGroup: { gap: 6 },
  endDateHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' },
  endDateLabel: { fontSize: 13, lineHeight: 18, fontWeight: '600' },
  endDateRow: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 48,
    paddingHorizontal: 12,
    borderRadius: 12,
    borderWidth: 1,
    gap: 10,
  },
  endDateButton: { flex: 1, minHeight: 44, justifyContent: 'center' },
  endDateText: { fontSize: 15, lineHeight: 20 },
  clearEndDate: { width: 36, height: 36, alignItems: 'center', justifyContent: 'center' },
  hint: { fontSize: 12, lineHeight: 16 },
  endDateHint: { marginTop: 2 },
  issueBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  issueText: { flex: 1, fontSize: 12, lineHeight: 16, fontWeight: '500' },
});

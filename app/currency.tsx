import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { useCurrency } from '@/contexts/currency-context';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { CURRENCY_OPTIONS, CURRENCY_SYMBOLS, type CurrencyCode } from '@/utils/currency';
import { router } from 'expo-router';
import React, { Fragment, useState } from 'react';
import { Pressable, StyleSheet, View } from 'react-native';

export default function CurrencyScreen() {
  const { settings: theme } = useThemeColors();
  const { currency, changeCurrency } = useCurrency();
  const [error, setError] = useState(false);

  const select = async (code: CurrencyCode) => {
    setError(false);
    try {
      if (code !== currency) await changeCurrency(code);
      router.back();
    } catch (changeError) {
      console.error('Failed to change currency:', changeError);
      setError(true);
    }
  };

  return (
    <View style={[styles.container, { backgroundColor: theme.screenBackground }]}>
      <ThemedText accessibilityRole="header" style={[styles.title, { color: theme.rowTitle }]}>Currency</ThemedText>
      <ThemedText style={[styles.subtitle, { color: theme.rowValue }]}>Used to show your balances and amounts.</ThemedText>
      <View accessibilityRole="radiogroup" style={[styles.group, { backgroundColor: theme.groupSurface, borderColor: theme.divider }]}>
        {CURRENCY_OPTIONS.map((option, index) => {
          const checked = option.code === currency;
          return (
            <Fragment key={option.code}>
              {index > 0 && <View style={[styles.divider, { backgroundColor: theme.divider }]} />}
              <Pressable
                testID={`currency-${option.code}`}
                accessibilityRole="radio"
                accessibilityLabel={`${option.name}, ${option.code}`}
                accessibilityState={{ checked }}
                onPress={() => void select(option.code)}
                style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
                <View style={[styles.symbol, { backgroundColor: theme.rowIconSurface }]}>
                  <ThemedText style={[styles.symbolText, { color: theme.rowIcon }]}>{CURRENCY_SYMBOLS[option.code]}</ThemedText>
                </View>
                <View style={styles.names}>
                  <ThemedText style={[styles.name, { color: theme.rowTitle }]}>{option.name}</ThemedText>
                  <ThemedText style={[styles.code, { color: theme.rowValue }]}>{option.code}</ThemedText>
                </View>
                {checked && <IconSymbol name="checkmark" size={20} color={theme.check} />}
              </Pressable>
            </Fragment>
          );
        })}
      </View>
      {error && (
        <ThemedText accessibilityLiveRegion="polite" style={[styles.subtitle, { color: theme.destructive }]}>
          Couldn’t change the currency. Please try again.
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, paddingHorizontal: 20, paddingTop: 28, gap: 8 },
  title: { fontSize: 22, lineHeight: 28, fontFamily: 'Manrope_700Bold' },
  subtitle: { fontSize: 14, lineHeight: 20, marginBottom: 8 },
  group: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 66 },
  row: { flexDirection: 'row', alignItems: 'center', gap: 14, minHeight: 60, paddingHorizontal: 14 },
  pressed: { opacity: 0.72 },
  symbol: { width: 38, height: 38, borderRadius: 19, alignItems: 'center', justifyContent: 'center' },
  symbolText: { fontSize: 18, fontFamily: 'Manrope_700Bold' },
  names: { flex: 1 },
  name: { fontSize: 16, fontFamily: 'Manrope_600SemiBold' },
  code: { fontSize: 13 },
});

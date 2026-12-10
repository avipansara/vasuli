import { ThemedText } from '@/components/themed-text';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { useThemeColors } from '@/hooks/use-theme-colors';
import React, { Children, Fragment, isValidElement, type ReactNode } from 'react';
import { ActivityIndicator, Pressable, StyleSheet, Switch, View } from 'react-native';

export function SettingsSection({ title, children }: { title?: string; children: ReactNode }) {
  const { settings: theme } = useThemeColors();
  const rows = Children.toArray(children).filter(isValidElement);
  return (
    <View style={styles.section}>
      {title && (
        <ThemedText accessibilityRole="header" style={[styles.sectionTitle, { color: theme.sectionLabel }]}>{title}</ThemedText>
      )}
      <View style={[styles.group, { backgroundColor: theme.groupSurface, borderColor: theme.divider }]}>
        {rows.map((row, index) => (
          <Fragment key={row.key ?? index}>
            {index > 0 && <View style={[styles.divider, { backgroundColor: theme.divider }]} />}
            {row}
          </Fragment>
        ))}
      </View>
    </View>
  );
}

interface BaseRowProps {
  icon: IconSymbolName;
  title: string;
  testID?: string;
}

interface NavigationRowProps extends BaseRowProps {
  onPress: () => void;
  /** Current value shown before the chevron, e.g. the selected currency. */
  value?: string;
  badge?: number;
  accessibilityHint?: string;
}

interface SwitchRowProps extends BaseRowProps {
  value: boolean;
  onValueChange: (value: boolean) => void;
  disabled?: boolean;
  loading?: boolean;
  /** Secondary line under the title, e.g. why the switch is off. */
  detail?: string;
}

function RowLead({ icon, title, detail }: { icon: IconSymbolName; title: string; detail?: string }) {
  const { settings: theme } = useThemeColors();
  return (
    <View style={styles.lead}>
      <View style={[styles.icon, { backgroundColor: theme.rowIconSurface }]}>
        <IconSymbol name={icon} size={19} color={theme.rowIcon} />
      </View>
      <View style={styles.titles}>
        <ThemedText style={[styles.title, { color: theme.rowTitle }]}>{title}</ThemedText>
        {detail && <ThemedText style={[styles.detail, { color: theme.rowValue }]}>{detail}</ThemedText>}
      </View>
    </View>
  );
}

export function SettingsRow({ icon, title, onPress, value, badge, accessibilityHint, testID }: NavigationRowProps) {
  const { settings: theme } = useThemeColors();
  const badgeLabel = badge ? `, ${badge} pending` : '';
  return (
    <Pressable
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${title}${value ? `, ${value}` : ''}${badgeLabel}`}
      accessibilityHint={accessibilityHint}
      onPress={onPress}
      style={({ pressed }) => [styles.row, pressed && styles.pressed]}>
      <RowLead icon={icon} title={title} />
      <View style={styles.trail}>
        {value && <ThemedText numberOfLines={1} style={[styles.value, { color: theme.rowValue }]}>{value}</ThemedText>}
        {badge ? (
          <View style={[styles.badge, { backgroundColor: theme.badge }]}>
            <ThemedText style={[styles.badgeText, { color: theme.badgeText }]}>{badge > 9 ? '9+' : badge}</ThemedText>
          </View>
        ) : null}
        <IconSymbol name="chevron.right" size={16} color={theme.chevron} />
      </View>
    </Pressable>
  );
}

/** A row whose control sits under the title, e.g. a segmented control. */
export function SettingsControlRow({ icon, title, children }: BaseRowProps & { children: ReactNode }) {
  return (
    <View style={[styles.row, styles.controlRow]}>
      <RowLead icon={icon} title={title} />
      {children}
    </View>
  );
}

/** The whole row toggles, not just the switch. */
export function SettingsSwitchRow({ icon, title, value, onValueChange, disabled, loading, detail, testID }: SwitchRowProps) {
  const { settings: theme } = useThemeColors();
  const inactive = disabled || loading;
  return (
    <Pressable
      testID={testID}
      accessibilityRole="switch"
      accessibilityLabel={title}
      accessibilityHint={detail}
      accessibilityState={{ checked: value, disabled: inactive, busy: loading }}
      disabled={inactive}
      onPress={() => onValueChange(!value)}
      style={styles.row}>
      <RowLead icon={icon} title={title} detail={detail} />
      <View accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.trail}>
        {loading && <ActivityIndicator size="small" color={theme.rowIcon} />}
        <Switch
          value={value}
          onValueChange={onValueChange}
          disabled={inactive}
          trackColor={{ false: theme.switchTrackOff, true: theme.switchTrackOn }}
          thumbColor={value ? theme.switchThumbOn : theme.switchThumbOff}
        />
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  section: { gap: 10 },
  sectionTitle: { fontSize: 13, fontFamily: 'Manrope_700Bold', letterSpacing: 0.4, marginLeft: 4, textTransform: 'uppercase' },
  group: { borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  divider: { height: StyleSheet.hairlineWidth, marginLeft: 64 },
  row: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 56, paddingHorizontal: 14, paddingVertical: 10 },
  controlRow: { flexDirection: 'column', alignItems: 'stretch', paddingBottom: 14 },
  pressed: { opacity: 0.72 },
  lead: { flexDirection: 'row', alignItems: 'center', gap: 14, flex: 1, minWidth: 0 },
  icon: { width: 36, height: 36, borderRadius: 10, alignItems: 'center', justifyContent: 'center' },
  titles: { flex: 1, minWidth: 0, gap: 2 },
  title: { fontSize: 16, fontFamily: 'Manrope_600SemiBold' },
  detail: { fontSize: 13, lineHeight: 18 },
  trail: { flexDirection: 'row', alignItems: 'center', gap: 8, flexShrink: 0 },
  value: { fontSize: 15, maxWidth: 140 },
  badge: { minWidth: 22, height: 22, borderRadius: 11, paddingHorizontal: 6, alignItems: 'center', justifyContent: 'center' },
  badgeText: { fontSize: 12, fontFamily: 'Manrope_700Bold' },
});

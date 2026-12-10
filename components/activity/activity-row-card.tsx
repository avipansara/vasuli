import { ThemedText } from '@/components/themed-text';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { getExpenseCategoryStyle } from '@/constants/expense-categories';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { ActivityCardMeta, ActivityCardMoney, ActivityMoneyTone } from '@/utils/activity-card-view';
import type { ReactNode } from 'react';
import {
  StyleSheet,
  TouchableOpacity,
  View,
  type AccessibilityActionEvent,
  type AccessibilityActionInfo,
} from 'react-native';

export type ActivityRowIcon =
  | { kind: 'category'; category?: string; automatic?: boolean }
  | { kind: 'settlement' | 'group' | 'deleted' };

export type ActivityRowBadge = 'updated' | 'deleted' | 'deleting' | 'auto';

type ActivityRowCardProps = {
  icon: ActivityRowIcon;
  title: string;
  badges?: ActivityRowBadge[];
  meta: ActivityCardMeta;
  context?: { label: string; isGroup: boolean };
  timeLabel?: string;
  hasReceipt?: boolean;
  hasNotes?: boolean;
  money?: ActivityCardMoney;
  /** Dims the card for deleted items. */
  dimmed?: boolean;
  /** A small text button after the date, such as "Balance details". */
  contextAction?: {
    label: string;
    expanded: boolean;
    onPress: () => void;
    testID?: string;
    accessibilityLabel: string;
    accessibilityHint: string;
  };
  onPress?: () => void;
  accessibilityLabel: string;
  accessibilityHint?: string;
  accessibilityActions?: AccessibilityActionInfo[];
  onAccessibilityAction?: (event: AccessibilityActionEvent) => void;
  testID?: string;
  marginBottom?: number;
  /** Shown inside the card under the main row, such as expanded details. */
  children?: ReactNode;
};

type Palette = ReturnType<typeof useThemeColors>['activityCard'];

function getIcon(icon: ActivityRowIcon, palette: Palette, isDark: boolean): { name: IconSymbolName; color: string; background: string } {
  switch (icon.kind) {
    case 'deleted':
      return { name: 'trash.fill', color: palette.deletedIcon, background: palette.deletedIconBackground };
    case 'settlement':
      return { name: 'checkmark.circle.fill', color: palette.settlementIcon, background: palette.settlementIconBackground };
    case 'group':
      return { name: 'person.badge.plus', color: palette.groupIcon, background: palette.groupIconBackground };
    case 'category': {
      const category = getExpenseCategoryStyle(icon.category);
      if (category) {
        return {
          name: category.icon,
          color: isDark ? category.darkColor : category.lightColor,
          background: isDark ? category.darkBg : category.lightBg,
        };
      }
      return {
        name: icon.automatic ? 'arrow.trianglehead.2.clockwise' : 'dollarsign.circle.fill',
        color: palette.expenseIcon,
        background: palette.expenseIconBackground,
      };
    }
  }
}

function Badge({ kind, palette }: { kind: ActivityRowBadge; palette: Palette }) {
  const style = {
    updated: { label: 'Updated', text: palette.updatedText, background: palette.updatedBackground, icon: undefined },
    deleted: { label: 'Deleted', text: palette.deletedText, background: palette.deletedBackground, icon: undefined },
    deleting: { label: 'Deleting…', text: palette.secondary, background: palette.chipBackground, icon: undefined },
    auto: {
      label: 'Auto',
      text: palette.automaticText,
      background: palette.automaticBackground,
      icon: 'arrow.trianglehead.2.clockwise' as IconSymbolName,
    },
  }[kind];
  return (
    <View style={[styles.badge, { backgroundColor: style.background }]}>
      {style.icon && <IconSymbol name={style.icon} size={10} color={style.text} />}
      <ThemedText style={[styles.badgeText, { color: style.text }]}>{style.label}</ThemedText>
    </View>
  );
}

/**
 * One activity card: icon, title with badges, a meta line, date and context,
 * and what the item means for the viewer on the right. Used by the Activity
 * tab and the group page so both lists read the same way.
 */
export function ActivityRowCard({
  icon,
  title,
  badges = [],
  meta,
  context,
  timeLabel,
  hasReceipt,
  hasNotes,
  money,
  dimmed,
  contextAction,
  onPress,
  accessibilityLabel,
  accessibilityHint,
  accessibilityActions,
  onAccessibilityAction,
  testID,
  marginBottom = 10,
  children,
}: ActivityRowCardProps) {
  const { activityCard: palette, isDark } = useThemeColors();
  const iconStyle = getIcon(icon, palette, isDark);
  const tone: Record<ActivityMoneyTone, string> = {
    positive: palette.tonePositive,
    negative: palette.toneNegative,
    neutral: palette.title,
    muted: palette.secondary,
  };

  const row = (
    <>
      <View style={[styles.icon, { backgroundColor: iconStyle.background }]}>
        <IconSymbol size={18} name={iconStyle.name} color={iconStyle.color} />
      </View>

      <View style={styles.info}>
        <View style={styles.titleRow}>
          <ThemedText
            type="defaultSemiBold"
            numberOfLines={1}
            style={[styles.title, { color: dimmed ? palette.secondary : palette.title }]}>
            {title}
          </ThemedText>
          {badges.map(badge => <Badge key={badge} kind={badge} palette={palette} />)}
        </View>

        <ThemedText numberOfLines={1} style={[styles.meta, { color: palette.secondary }]}>
          {meta.kind === 'text' ? meta.text : (
            <>
              {`${meta.actor} · `}
              <ThemedText style={[styles.meta, styles.strike, { color: palette.secondary }]}>{meta.from}</ThemedText>
              {' → '}
              <ThemedText style={[styles.meta, { color: palette.title }]}>{meta.to}</ThemedText>
            </>
          )}
        </ThemedText>

        <View style={styles.contextRow}>
          {context && (
            <View style={[styles.chip, { backgroundColor: palette.chipBackground }]}>
              {context.isGroup && <IconSymbol name="person.2.fill" size={11} color={palette.chipText} />}
              <ThemedText numberOfLines={1} style={[styles.chipText, { color: palette.chipText }]}>
                {context.label}
              </ThemedText>
            </View>
          )}
          {timeLabel ? (
            <ThemedText numberOfLines={1} style={[styles.time, { color: palette.secondary }]}>{timeLabel}</ThemedText>
          ) : null}
          {hasReceipt && <IconSymbol name="paperclip" size={12} color={palette.secondary} />}
          {hasNotes && <IconSymbol name="note.text" size={12} color={palette.secondary} />}
          {contextAction && (
            <TouchableOpacity
              testID={contextAction.testID}
              accessibilityRole="button"
              accessibilityLabel={contextAction.accessibilityLabel}
              accessibilityHint={contextAction.accessibilityHint}
              accessibilityState={{ expanded: contextAction.expanded }}
              hitSlop={{ top: 14, bottom: 14, left: 8, right: 8 }}
              activeOpacity={0.7}
              onPress={contextAction.onPress}
              style={styles.contextAction}>
              <ThemedText style={[styles.contextActionText, { color: palette.tonePositive }]}>
                {contextAction.label}
              </ThemedText>
              <IconSymbol
                name={contextAction.expanded ? 'chevron.up' : 'chevron.down'}
                size={11}
                color={palette.tonePositive}
              />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {money && (
        <View style={styles.trailing}>
          {money.label && (
            <ThemedText numberOfLines={1} style={[styles.moneyLabel, { color: tone[money.tone] }]}>
              {money.label}
            </ThemedText>
          )}
          <ThemedText
            type="subtitle"
            numberOfLines={1}
            adjustsFontSizeToFit
            minimumFontScale={0.8}
            style={[styles.amount, money.strikethrough && styles.strike, { color: tone[money.tone] }]}>
            {money.amount}
          </ThemedText>
          {money.total && (
            <ThemedText numberOfLines={1} style={[styles.total, { color: palette.secondary }]}>{money.total}</ThemedText>
          )}
        </View>
      )}
    </>
  );

  const cardStyle = [
    styles.card,
    {
      marginBottom,
      backgroundColor: palette.cardBackground,
      borderColor: palette.cardBorder,
      borderWidth: palette.cardBorderWidth ? StyleSheet.hairlineWidth : 0,
      shadowColor: palette.cardShadow,
      shadowOpacity: palette.cardShadowOpacity,
      elevation: palette.cardElevation,
    },
    dimmed && styles.dimmed,
  ];
  const rowAccessibility = {
    accessibilityLabel,
    accessibilityHint,
    accessibilityActions,
    onAccessibilityAction,
  };

  return (
    <View style={cardStyle} testID={testID}>
      {onPress ? (
        <TouchableOpacity
          activeOpacity={0.72}
          accessibilityRole="button"
          onPress={onPress}
          style={styles.row}
          {...rowAccessibility}>
          {row}
        </TouchableOpacity>
      ) : (
        <View accessible style={styles.row} {...rowAccessibility}>
          {row}
        </View>
      )}
      {children ? <View style={[styles.children, { borderTopColor: palette.divider }]}>{children}</View> : null}
    </View>
  );
}

const styles = StyleSheet.create({
  card: {
    minHeight: 84,
    justifyContent: 'center',
    paddingHorizontal: 14,
    paddingVertical: 14,
    borderRadius: 14,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 0,
  },
  dimmed: {
    opacity: 0.72,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  children: {
    marginTop: 12,
    paddingTop: 4,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  icon: {
    width: 40,
    height: 40,
    borderRadius: 20,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  info: {
    flex: 1,
    minWidth: 0,
    gap: 3,
  },
  titleRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  title: {
    flexShrink: 1,
    fontSize: 15,
    lineHeight: 21,
    fontWeight: '700',
  },
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
    borderRadius: 999,
    paddingHorizontal: 7,
    paddingVertical: 2,
  },
  badgeText: {
    fontSize: 11,
    lineHeight: 14,
    fontWeight: '700',
  },
  meta: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '500',
  },
  strike: {
    textDecorationLine: 'line-through',
  },
  contextRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 2,
  },
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 4,
    flexShrink: 1,
    borderRadius: 999,
    paddingHorizontal: 8,
    paddingVertical: 2,
  },
  chipText: {
    flexShrink: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  time: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  contextAction: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 3,
  },
  contextActionText: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  trailing: {
    alignItems: 'flex-end',
    marginLeft: 12,
    maxWidth: 120,
    flexShrink: 0,
  },
  moneyLabel: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '600',
  },
  amount: {
    fontSize: 17,
    lineHeight: 22,
    fontWeight: '700',
  },
  total: {
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
});

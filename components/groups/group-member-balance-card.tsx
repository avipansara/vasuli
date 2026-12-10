import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { useCurrency } from '@/contexts/currency-context';
import { useSurfacePalette } from '@/hooks/use-surface-palette';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { GroupMember, User } from '@/types/database';
import { getMemberRoleBadge, getMemberTotalBalance } from '@/utils/group-member-row';
import { StyleSheet, TouchableOpacity, View } from 'react-native';

type GroupMemberBalanceCardProps = {
  member: GroupMember & { user?: User };
  isCurrentUser: boolean;
  /** The member's net group balance: positive means they get money back. */
  balance: number;
  currency: string;
  expanded: boolean;
  onToggle: () => void;
};

/** A member on the Balances tab; expands to show who they owe or are owed by. */
export function GroupMemberBalanceCard({
  member,
  isCurrentUser,
  balance,
  currency,
  expanded,
  onToggle,
}: GroupMemberBalanceCardProps) {
  const palette = useSurfacePalette();
  const { colors, groupMember: theme } = useThemeColors();
  const { formatCurrency } = useCurrency();
  const name = member.user?.name || 'Unknown';
  const roleBadge = getMemberRoleBadge(isCurrentUser, member.role === 'admin');
  const total = getMemberTotalBalance(balance);
  const totalText = `${total.sign}${formatCurrency(total.amount, currency)}`;
  const totalColor = {
    positive: theme.totalPositive,
    negative: theme.totalNegative,
    neutral: theme.totalNeutral,
  }[total.tone];

  return (
    <TouchableOpacity
      activeOpacity={0.75}
      onPress={onToggle}
      accessibilityRole="button"
      accessibilityLabel={`${name}, ${totalText} ${total.label}`}
      accessibilityHint={expanded ? 'Hides who they owe and who owes them' : 'Shows who they owe and who owes them'}
      accessibilityState={{ expanded }}
      style={[
        styles.card,
        {
          backgroundColor: colors.card,
          borderColor: theme.balanceCardBorder,
          shadowColor: theme.balanceCardShadow,
          shadowOpacity: theme.balanceCardShadowOpacity,
        },
      ]}>
      <View style={[styles.avatar, { backgroundColor: theme.balanceAvatarSurface }]}>
        <ThemedText style={[styles.avatarText, { color: theme.balanceAvatarText }]}>
          {name.charAt(0).toUpperCase() || '?'}
        </ThemedText>
      </View>

      <View style={styles.info}>
        <View style={styles.nameRow}>
          <ThemedText type="defaultSemiBold" style={[styles.name, { color: palette.title }]} numberOfLines={1}>
            {name}
          </ThemedText>
          {roleBadge && (
            <View style={[styles.roleBadge, { backgroundColor: theme.roleBadgeSurface }]}>
              <ThemedText style={[styles.roleBadgeText, { color: theme.roleBadgeText }]}>{roleBadge}</ThemedText>
            </View>
          )}
        </View>
        <ThemedText style={[styles.subtitle, { color: palette.secondary }]}>
          {isCurrentUser ? 'Personal breakdown' : 'Member breakdown'}
        </ThemedText>
      </View>

      <View style={styles.totalColumn}>
        <ThemedText style={[styles.totalAmount, { color: totalColor }]}>{totalText}</ThemedText>
        <ThemedText style={[styles.totalLabel, { color: palette.secondary }]}>{total.label}</ThemedText>
      </View>

      {/* Decorative: the whole card toggles, and carries the expanded state. */}
      <View
        importantForAccessibility="no-hide-descendants"
        accessibilityElementsHidden
        style={[
          styles.chevron,
          {
            backgroundColor: theme.chevronSurface,
            borderColor: theme.chevronBorder,
          },
        ]}>
        <IconSymbol size={16} name={expanded ? 'chevron.up' : 'chevron.down'} color={theme.chevronIcon} />
      </View>
    </TouchableOpacity>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 14,
    paddingHorizontal: 16,
    borderRadius: 20,
    borderWidth: 1,
    shadowOffset: { width: 0, height: 2 },
    shadowRadius: 6,
    elevation: 1,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  avatarText: {
    fontSize: 18,
    fontWeight: '700',
  },
  info: {
    flex: 1,
    minWidth: 0,
    justifyContent: 'center',
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
  },
  name: {
    flexShrink: 1,
    fontSize: 16,
    fontWeight: '700',
  },
  roleBadge: {
    paddingHorizontal: 8,
    paddingVertical: 2,
    borderRadius: 6,
  },
  roleBadgeText: {
    fontSize: 11,
    fontWeight: '600',
  },
  subtitle: {
    fontSize: 13,
    marginTop: 2,
  },
  totalColumn: {
    alignItems: 'flex-end',
    justifyContent: 'center',
    marginRight: 10,
  },
  totalAmount: {
    fontSize: 16,
    fontWeight: '700',
  },
  totalLabel: {
    fontSize: 12,
    marginTop: 2,
  },
  chevron: {
    width: 34,
    height: 34,
    borderRadius: 17,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

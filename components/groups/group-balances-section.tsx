import { ThemedText } from '@/components/themed-text';
import { useSurfacePalette } from '@/hooks/use-surface-palette';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { GroupMember, User } from '@/types/database';
import type { MemberGroupBalance } from '@/utils/group-member-balance';
import { useState, type ComponentProps } from 'react';
import { LayoutAnimation, Platform, StyleSheet, UIManager, View } from 'react-native';
import { GroupMemberBalanceCard } from './group-member-balance-card';
import { groupSectionStyles } from './group-section-styles';
import { MemberBilateralLines } from './member-bilateral-lines';

if (Platform.OS === 'android' && UIManager.setLayoutAnimationEnabledExperimental) {
  UIManager.setLayoutAnimationEnabledExperimental(true);
}

type BilateralLinesProps = ComponentProps<typeof MemberBilateralLines>;

type GroupBalancesSectionProps = {
  members: (GroupMember & { user?: User })[];
  currentUserId: string;
  preferredCurrency: string;
  memberBalances: ReadonlyMap<string, MemberGroupBalance>;
  settledBadgeText: string;
  linesForMember: (memberUserId: string) => BilateralLinesProps['lines'];
  namesById: BilateralLinesProps['namesById'];
  onSettleLine: BilateralLinesProps['onSettle'];
};

/** The Balances tab: each member's group total, expandable to who owes whom. */
export function GroupBalancesSection({
  members,
  currentUserId,
  preferredCurrency,
  memberBalances,
  settledBadgeText,
  linesForMember,
  namesById,
  onSettleLine,
}: GroupBalancesSectionProps) {
  const { groupMember: theme } = useThemeColors();
  const palette = useSurfacePalette();
  const [expandedMemberId, setExpandedMemberId] = useState<string | null>(null);

  function toggle(memberUserId: string) {
    LayoutAnimation.configureNext(LayoutAnimation.Presets.easeInEaseOut);
    setExpandedMemberId(current => (current === memberUserId ? null : memberUserId));
  }

  return (
    <View style={groupSectionStyles.section}>
      <View style={groupSectionStyles.header}>
        <ThemedText type="subtitle" style={[groupSectionStyles.title, { color: palette.title }]}>
          Member Balances
        </ThemedText>
        <View
          accessible
          accessibilityLabel={settledBadgeText}
          style={[styles.badge, { backgroundColor: theme.settledBadgeSurface, borderColor: theme.settledBadgeBorder }]}>
          <ThemedText style={[styles.badgeText, { color: theme.settledBadgeText }]}>{settledBadgeText}</ThemedText>
        </View>
      </View>
      {members.map(member => {
        const expanded = expandedMemberId === member.userId;
        const balance = memberBalances.get(member.userId);
        return (
          <View key={member.id} style={styles.memberContainer}>
            <GroupMemberBalanceCard
              member={member}
              isCurrentUser={member.userId === currentUserId}
              balance={balance?.amount ?? 0}
              currency={balance?.currency ?? preferredCurrency}
              expanded={expanded}
              onToggle={() => toggle(member.userId)}
            />
            {expanded && (
              <View style={styles.lines}>
                <MemberBilateralLines
                  lines={linesForMember(member.userId)}
                  namesById={namesById}
                  currentUserId={currentUserId}
                  memberUserId={member.userId}
                  members={members}
                  onSettle={onSettleLine}
                />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  badge: {
    paddingHorizontal: 12,
    paddingVertical: 4,
    borderRadius: 14,
    borderWidth: 1,
  },
  badgeText: {
    fontSize: 12,
    fontWeight: '600',
    lineHeight: 16,
  },
  memberContainer: {
    marginBottom: 8,
  },
  lines: {
    marginBottom: 8,
  },
});

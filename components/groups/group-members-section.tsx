import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { useSurfacePalette } from '@/hooks/use-surface-palette';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { FriendshipStatus } from '@/services/group-detail-read-model';
import type { GroupPairTotal } from '@/services/group-pair-totals-service';
import type { GroupMember, User } from '@/types/database';
import { getViewerPairBalance } from '@/utils/group-member-balance';
import { getMemberRowBalance } from '@/utils/group-member-row';
import type { MutableRefObject } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';
import { GroupMemberRow } from './group-member-row';
import { groupSectionStyles } from './group-section-styles';

type Member = GroupMember & { user?: User };

type GroupMembersSectionProps = {
  groupName: string;
  members: Member[];
  currentUserId: string;
  viewerIsAdmin: boolean;
  preferredCurrency: string;
  pairTotals: GroupPairTotal[];
  pairTotalsLoading: boolean;
  friendshipStatus: ReadonlyMap<string, FriendshipStatus>;
  swipeableRefs: MutableRefObject<Map<string, SwipeableMethods>>;
  onAddMember: () => void;
  onRemoveMember: (member: Member) => void;
  onAddFriend: (memberUserId: string) => void;
  onOpenMember: (memberUserId: string) => void;
};

/** The All tab's member list: each member's balance with the viewer. */
export function GroupMembersSection({
  groupName,
  members,
  currentUserId,
  viewerIsAdmin,
  preferredCurrency,
  pairTotals,
  pairTotalsLoading,
  friendshipStatus,
  swipeableRefs,
  onAddMember,
  onRemoveMember,
  onAddFriend,
  onOpenMember,
}: GroupMembersSectionProps) {
  const { friendDetail } = useThemeColors();
  const palette = useSurfacePalette();

  return (
    <View style={groupSectionStyles.section}>
      <View style={groupSectionStyles.header}>
        <ThemedText type="subtitle" style={[groupSectionStyles.title, { color: palette.title }]}>
          Members
        </ThemedText>
        <TouchableOpacity
          style={[styles.addButton, { backgroundColor: friendDetail.actionSurface, borderColor: friendDetail.actionBorder }]}
          accessibilityRole="button"
          accessibilityLabel={`Add member to ${groupName}`}
          accessibilityHint="Opens the add member sheet"
          hitSlop={{ top: 8, right: 8, bottom: 8, left: 8 }}
          onPress={onAddMember}>
          <IconSymbol size={16} name="plus" color={friendDetail.actionIcon} />
        </TouchableOpacity>
      </View>
      {members.map(member => {
        const isCurrentUser = member.userId === currentUserId;
        const pairBalance = isCurrentUser ? null : getViewerPairBalance({
          pairTotals,
          memberUserId: member.userId,
          viewerUserId: currentUserId,
          preferredCurrency,
        });
        return (
          <GroupMemberRow
            key={member.id}
            member={member}
            isCurrentUser={isCurrentUser}
            friendshipStatus={friendshipStatus.get(member.userId) || 'none'}
            balance={getMemberRowBalance({ isCurrentUser, pairBalance, pairTotalsLoading })}
            canRemove={viewerIsAdmin && !isCurrentUser}
            onRemove={() => onRemoveMember(member)}
            onAddFriend={() => onAddFriend(member.userId)}
            onOpen={isCurrentUser ? undefined : () => onOpenMember(member.userId)}
            swipeableRefs={swipeableRefs}
          />
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  addButton: {
    width: 30,
    height: 30,
    borderRadius: 9,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
});

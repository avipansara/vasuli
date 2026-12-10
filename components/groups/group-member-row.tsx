import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SwipeAction } from '@/components/ui/swipe-action';
import { useCurrency } from '@/contexts/currency-context';
import { useSurfacePalette } from '@/hooks/use-surface-palette';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { FriendshipStatus } from '@/services/group-detail-read-model';
import type { GroupMember, User } from '@/types/database';
import { getMemberFriendBadge, type MemberRowBalance } from '@/utils/group-member-row';
import type { MutableRefObject } from 'react';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

const SPACING = 6;
const HIT_SLOP = { top: 8, right: 8, bottom: 8, left: 8 };

type GroupMemberRowProps = {
  member: GroupMember & { user?: User };
  isCurrentUser: boolean;
  friendshipStatus: FriendshipStatus;
  balance: MemberRowBalance;
  canRemove: boolean;
  onRemove: () => void;
  onAddFriend: () => void;
  /** Opens the member's friend page; omitted for the viewer's own row. */
  onOpen?: () => void;
  swipeableRefs: MutableRefObject<Map<string, SwipeableMethods>>;
};

/** A member in the group's Members list: name, friend status, and balance with the viewer. */
export function GroupMemberRow({
  member,
  isCurrentUser,
  friendshipStatus,
  balance,
  canRemove,
  onRemove,
  onAddFriend,
  onOpen,
  swipeableRefs,
}: GroupMemberRowProps) {
  const palette = useSurfacePalette();
  const { friendDetail, friends, groupMember } = useThemeColors();
  const { formatCurrency } = useCurrency();
  const name = member.user?.name || 'Unknown';
  const friendBadge = isCurrentUser ? null : getMemberFriendBadge(friendshipStatus);
  const toneColor = {
    positive: friendDetail.positive,
    negative: friendDetail.negative,
    neutral: friendDetail.actionIcon,
  };
  const balanceText = balance.kind === 'amount'
    ? `${balance.label} ${formatCurrency(balance.amount, balance.currency)}`
    : balance.text;

  return (
    <ReanimatedSwipeable
      ref={(ref) => {
        if (ref) swipeableRefs.current.set(member.userId, ref);
        else swipeableRefs.current.delete(member.userId);
      }}
      renderRightActions={canRemove ? (_progress, translation) => (
        <SwipeAction
          translation={translation}
          side="right"
          backgroundColor={friendDetail.dangerSurface}
          iconColor={friendDetail.danger}
          icon="trash"
          label="Remove"
          onPress={onRemove}
          accessibilityLabel={`Remove ${name} from the group`}
          accessibilityHint="Removes this member after confirmation"
          marginBottom={SPACING}
        />
      ) : undefined}
      overshootLeft={false}
      overshootRight={false}
      friction={2}
      overshootFriction={8}
      enableTrackpadTwoFingerGesture
      containerStyle={{ overflow: 'visible' }}>
      <TouchableOpacity
        activeOpacity={onOpen ? 0.72 : 1}
        disabled={!onOpen}
        accessibilityRole={onOpen ? 'button' : undefined}
        accessibilityLabel={[name, member.role === 'admin' ? 'Admin' : null, balanceText].filter(Boolean).join(', ')}
        accessibilityHint={onOpen ? 'Opens your balance with this friend' : undefined}
        onPress={onOpen}
        style={[styles.card, palette.card]}>
        <View style={[styles.avatar, { backgroundColor: friends.avatarSurface }]}>
          <ThemedText type="title" style={[styles.avatarText, { color: groupMember.avatarText }]}>
            {name.charAt(0).toUpperCase() || '?'}
          </ThemedText>
        </View>
        <View style={styles.info}>
          <View style={styles.nameRow}>
            <ThemedText type="subtitle" style={[styles.name, { color: palette.title }]} numberOfLines={1}>
              {name}
            </ThemedText>
            {friendBadge && (
              <TouchableOpacity
                disabled={!friendBadge.canSend}
                onPress={onAddFriend}
                hitSlop={HIT_SLOP}
                accessibilityRole="button"
                accessibilityLabel={friendBadge.canSend ? `Add ${name} as a friend` : friendBadge.label}
                accessibilityState={{ disabled: !friendBadge.canSend }}
                style={[
                  styles.friendBadge,
                  { backgroundColor: friendDetail.actionSurface },
                  !friendBadge.canSend && styles.friendBadgePending,
                ]}>
                <IconSymbol
                  name={friendBadge.canSend ? 'person.badge.plus' : 'clock'}
                  size={12}
                  color={friendDetail.actionIcon}
                />
                <ThemedText style={[styles.friendBadgeText, { color: friendDetail.actionIcon }]}>
                  {friendBadge.label}
                </ThemedText>
              </TouchableOpacity>
            )}
          </View>
          {member.role === 'admin' && (
            <ThemedText type="defaultSemiBold" style={[styles.roleLabel, { color: groupMember.roleLabel }]}>
              Admin
            </ThemedText>
          )}
        </View>
        <View style={styles.balance}>
          {balance.kind === 'amount' ? (
            <>
              <ThemedText type="subtitle" style={[styles.balanceAmount, { color: toneColor[balance.tone] }]}>
                {formatCurrency(balance.amount, balance.currency)}
              </ThemedText>
              <ThemedText style={[styles.balanceLabel, { color: palette.secondary }]}>{balance.label}</ThemedText>
            </>
          ) : (
            <ThemedText style={[styles.balanceNote, { color: palette.secondary }]}>{balance.text}</ThemedText>
          )}
        </View>
      </TouchableOpacity>
    </ReanimatedSwipeable>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 9,
    paddingHorizontal: 10,
    marginBottom: SPACING,
    borderRadius: 12,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 12,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 10,
  },
  avatarText: {
    fontSize: 16,
    fontWeight: '600',
  },
  info: {
    flex: 1,
    minWidth: 0,
  },
  nameRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  name: {
    flexShrink: 1,
  },
  friendBadge: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 6,
    paddingVertical: 2,
    borderRadius: 12,
    gap: 4,
  },
  friendBadgePending: {
    opacity: 0.7,
  },
  friendBadgeText: {
    fontSize: 10,
    fontWeight: '600',
  },
  roleLabel: {
    fontSize: 11,
    opacity: 0.6,
  },
  balance: {
    alignItems: 'flex-end',
  },
  balanceAmount: {
    fontSize: 18,
    fontWeight: '700',
    lineHeight: 24,
  },
  balanceLabel: {
    fontSize: 13,
    fontWeight: '500',
  },
  balanceNote: {
    fontSize: 12,
    opacity: 0.6,
  },
});

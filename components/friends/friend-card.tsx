import { ThemedText } from '@/components/themed-text';
import { SwipeAction } from '@/components/ui/swipe-action';
import { UserAvatar } from '@/components/ui/user-avatar';
import { useSurfacePalette } from '@/hooks/use-surface-palette';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { FriendRelationshipProjection } from '@/services/friend-detail-service';
import { SETTLED_BALANCE_THRESHOLD } from '@/services/group-balance';
import type { FriendSummary } from '@/services/friend-summary-service';
import { useCurrency } from '@/contexts/currency-context';
import { formatCurrency } from '@/utils/currency';
import { getDisplayName, getVisibleEmail } from '@/utils/validation';
import { memo, useMemo } from 'react';
import { outstandingCurrencyTotals } from '@/utils/friend-currency-balances';
import { StyleSheet, TouchableOpacity, View } from 'react-native';
import ReanimatedSwipeable from 'react-native-gesture-handler/ReanimatedSwipeable';

type FriendCardFriend = FriendSummary & { relationship?: FriendRelationshipProjection };

interface FriendCardProps {
  friend: FriendCardFriend;
  onPress?: (friend: FriendCardFriend) => void;
  onDelete?: (friend: FriendCardFriend) => void;
}

function normalizeDisplayBalance(balance: number) {
  return Math.abs(balance) < SETTLED_BALANCE_THRESHOLD ? 0 : balance;
}

function areFriendCardPropsEqual(prev: FriendCardProps, next: FriendCardProps): boolean {
  if (prev.onPress !== next.onPress || prev.onDelete !== next.onDelete) {
    return false;
  }
  const a = prev.friend;
  const b = next.friend;
  if (a.id !== b.id || a.balance !== b.balance || a.name !== b.name || a.email !== b.email) {
    return false;
  }
  const ar = a.relationship;
  const br = b.relationship;
  if (Boolean(ar) !== Boolean(br)) return false;
  if (!ar || !br) return true;
  const aHasSeparateBalances = !ar.settleableTotal && ar.totalsByCurrency.filter(total => total.amount !== 0).length === 1;
  const bHasSeparateBalances = !br.settleableTotal && br.totalsByCurrency.filter(total => total.amount !== 0).length === 1;
  if (aHasSeparateBalances !== bHasSeparateBalances) return false;
  if (ar.directBalance !== br.directBalance || ar.directCurrency !== br.directCurrency) return false;
  if (JSON.stringify(ar.directBalances ?? null) !== JSON.stringify(br.directBalances ?? null)) return false;
  if (JSON.stringify(ar.totalsByCurrency) !== JSON.stringify(br.totalsByCurrency)) return false;
  if (ar.groupBalances.length !== br.groupBalances.length) return false;
  return ar.groupBalances.every((group, index) => {
    const nextGroup = br.groupBalances[index];
    return group.groupId === nextGroup.groupId
      && group.groupName === nextGroup.groupName
      && group.currency === nextGroup.currency
      && group.amount === nextGroup.amount
      && group.direction === nextGroup.direction;
  });
}

function FriendCardInner({ friend, onPress, onDelete }: FriendCardProps) {
  const { colors, friends: friendsTheme, isDark } = useThemeColors();
  const surface = useSurfacePalette();
  const { currency: preferredCurrency, formatCurrency: formatCurrencyContext } = useCurrency();
  // Balances in different currencies are never added together: one
  // outstanding currency shows its amount; several show a count, with each
  // currency in the breakdown below.
  const outstandingTotals = friend.relationship ? outstandingCurrencyTotals(friend.relationship) : [];
  const balance = outstandingTotals.length === 1
    ? normalizeDisplayBalance(outstandingTotals[0].amount)
    : normalizeDisplayBalance(friend.balance);
  const balanceCurrency = outstandingTotals.length === 1 ? outstandingTotals[0].currency : undefined;
  const hasMultipleCurrencies = outstandingTotals.length > 1;
  const hasSeparateBalances = Boolean(
    friend.relationship
    && !friend.relationship.settleableTotal
    && friend.relationship.totalsByCurrency.filter(total => total.amount !== 0).length === 1
  );
  const displayName = getDisplayName(friend.name, friend.email);
  const visibleEmail = getVisibleEmail(friend.email);

  const balanceBreakdown = useMemo(() => {
    if (!friend.relationship) return [];

    const items: {
      id: string;
      label: string;
      amount: number;
      direction: 'you_owe' | 'you_are_owed';
      currency: string;
    }[] = [];
    const nonZeroGroupBalances = friend.relationship.groupBalances.filter(group => group.amount !== 0);

    for (const group of nonZeroGroupBalances) {
      items.push({
        id: `group:${group.groupId}:${group.currency}`,
        label: `in “${group.groupName}”`,
        amount: Math.abs(group.amount),
        direction: group.amount > 0 ? 'you_are_owed' : 'you_owe',
        currency: group.currency,
      });
    }

    if (friend.relationship.directBalances) {
      for (const direct of friend.relationship.directBalances) {
        if (direct.amount === 0) continue;
        items.push({
          id: `direct:${direct.currency}`,
          label: 'in non-group expenses',
          amount: Math.abs(direct.amount),
          direction: direct.amount > 0 ? 'you_are_owed' : 'you_owe',
          currency: direct.currency,
        });
      }
    } else if (friend.relationship.directBalance !== 0) {
      items.push({
        id: `direct:${friend.relationship.directCurrency ?? 'unknown'}`,
        label: 'in non-group expenses',
        amount: Math.abs(friend.relationship.directBalance),
        direction: friend.relationship.directBalance > 0 ? 'you_are_owed' : 'you_owe',
        currency: friend.relationship.directCurrency ?? preferredCurrency,
      });
    }

    return items;
  }, [friend.relationship, preferredCurrency]);

  const emailColor = colors.textSecondary;
  const branchTextColor = colors.textSecondary;

  const balanceColor =
    balance > 0
      ? colors.success
      : balance < 0
        ? colors.error
        : colors.tint;

  return (
    <ReanimatedSwipeable
      renderRightActions={onDelete ? (_progress, translation) => (
        <SwipeAction
          translation={translation}
          side="right"
          backgroundColor="#ef4444"
          iconColor="#fff"
          icon="trash.fill"
          label="Delete"
          onPress={() => onDelete(friend)}
          accessibilityLabel="Delete"
          marginBottom={12}
          borderRadius={16}
        />
      ) : undefined}
      overshootRight={false}
      friction={2}
      overshootFriction={8}
      enableTrackpadTwoFingerGesture
      containerStyle={{ overflow: 'visible' }}>
      <TouchableOpacity
        style={[styles.card, surface.card]}
        onPress={() => onPress?.(friend)}
        activeOpacity={0.7}>
        <View style={styles.topSection}>
          <UserAvatar
            name={displayName}
            avatarUrl={friend.avatar}
            size={44}
            style={styles.avatar}
          />

          <View style={styles.headerInfoContainer}>
            <View style={styles.mainInfo}>
              <ThemedText
                type="defaultSemiBold"
                style={[styles.name, { color: isDark ? '#f8fafc' : colors.text }]}>
                {displayName}
              </ThemedText>
              {visibleEmail ? (
                <ThemedText numberOfLines={1} style={[styles.email, { color: isDark ? '#64748b' : emailColor }]}>
                  {visibleEmail}
                </ThemedText>
              ) : null}
            </View>

            <View style={styles.balanceContainer}>
              {hasMultipleCurrencies ? (
                <>
                  <ThemedText type='defaultSemiBold' style={{ color: colors.text }}>
                    {`${outstandingTotals.length} currencies`}
                  </ThemedText>
                  <ThemedText style={[styles.balanceLabel, { color: colors.textSecondary }]}>
                    outstanding
                  </ThemedText>
                </>
              ) : balance !== 0 ? (
                <>
                  <ThemedText type='title' style={[styles.balanceAmount, { color: isDark ? (balance > 0 ? '#10b981' : '#ffb4ab') : balanceColor }]}>
                    {formatCurrencyContext(Math.abs(balance), balanceCurrency)}
                  </ThemedText>
                  <ThemedText
                    style={[styles.balanceLabel, { color: isDark ? '#64748b' : colors.textSecondary }]}
                  >
                    {hasSeparateBalances ? 'net balance' : balance > 0 ? 'owes you' : 'you owe'}
                  </ThemedText>
                </>
              ) : (
                <ThemedText style={[styles.settledText, { color: isDark ? '#10b981' : colors.tint }]}>
                  settled up ✓
                </ThemedText>
              )}
            </View>
          </View>
        </View>

        <View style={styles.bottomSection}>
          <View style={styles.branchSpacer} />
          <View style={styles.branchContainer}>
            {balance !== 0 || hasMultipleCurrencies ? (
              <View style={styles.balanceBreakdown}>
                {balanceBreakdown.length > 0 ? (
                  balanceBreakdown.map((item, index) => (
                    <View key={item.id} style={styles.expenseBranchItem}>
                      <View style={styles.branchGraphics}>
                        <View
                          style={[
                            styles.vLine,
                            {
                              backgroundColor: friendsTheme.branch,
                              height: index === balanceBreakdown.length - 1 ? '50%' : '100%'
                            }
                          ]}
                        />
                        <View style={[styles.hLine, { backgroundColor: friendsTheme.branch }]} />
                      </View>
                      <ThemedText numberOfLines={1} style={[styles.balanceBreakdownText, { color: branchTextColor }]}>
                        {item.direction === 'you_are_owed' ? `${displayName} owes you` : `You owe ${displayName}`}{' '}
                        <ThemedText style={{ color: item.direction === 'you_are_owed' ? colors.success : colors.error }}>
                          {formatCurrency(item.amount, item.currency)}
                        </ThemedText>{' '}
                        {item.label}
                      </ThemedText>
                    </View>
                  ))
                ) : (
                  <View style={styles.expenseBranchItem}>
                    <View style={styles.branchGraphics}>
                      <View style={[styles.vLine, { backgroundColor: friendsTheme.branch, height: '50%' }]} />
                      <View style={[styles.hLine, { backgroundColor: friendsTheme.branch }]} />
                    </View>
                    <ThemedText style={[styles.noExpenses, { color: colors.textSecondary }]}>
                      Balance details unavailable
                    </ThemedText>
                  </View>
                )}
              </View>
            ) : (
              <ThemedText style={[styles.settledNote, { color: colors.textSecondary }]}>
                All settled up
              </ThemedText>
            )}
          </View>
        </View>
      </TouchableOpacity>
    </ReanimatedSwipeable>
  );
}

export const FriendCard = memo(FriendCardInner, areFriendCardPropsEqual);

const styles = StyleSheet.create({
  card: {
    flexDirection: 'column',
    paddingHorizontal: 16,
    paddingVertical: 14,
    marginBottom: 12,
    borderRadius: 16,
  },
  topSection: {
    flexDirection: 'row',
    alignItems: 'flex-start',
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  headerInfoContainer: {
    flex: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
  },
  mainInfo: {
    flex: 1,
    marginRight: 8,
  },
  name: {
    fontSize: 17,
    fontWeight: '700',
    lineHeight: 22,
  },
  email: {
    fontSize: 13,
    marginTop: 2,
  },
  bottomSection: {
    flexDirection: 'row',
    marginTop: 0,
  },
  branchSpacer: {
    width: 56, // avatar width (44) + avatar marginRight (12)
  },
  branchContainer: {
    flex: 1,
  },
  settledNote: {
    fontSize: 12,
    marginTop: 4,
    opacity: 0.8,
  },
  balanceBreakdown: {
    marginTop: 4,
  },
  expenseBranchItem: {
    flexDirection: 'row',
    alignItems: 'center',
    height: 22,
  },
  branchGraphics: {
    width: 20,
    height: '100%',
    marginRight: 4,
  },
  vLine: {
    position: 'absolute',
    width: 1.5,
    left: 8,
    top: 0,
  },
  hLine: {
    position: 'absolute',
    height: 1.5,
    width: 10,
    left: 8,
    top: 11,
  },
  balanceBreakdownText: {
    fontSize: 12,
    fontWeight: '500',
    lineHeight: 16,
    flex: 1,
  },
  noExpenses: {
    fontSize: 12,
    fontStyle: 'italic',
  },
  balanceContainer: {
    alignItems: 'flex-end',
  },
  balanceAmount: {
    fontSize: 18,
  },
  balanceLabel: {
    fontSize: 12,
    marginTop: 2,
  },
  settledText: {
    fontSize: 13,
    fontWeight: '500',
  },
});

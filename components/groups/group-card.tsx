import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SwipeAction } from '@/components/ui/swipe-action';
import { useAuth } from '@/contexts/auth-context-otp';
import { useSurfacePalette } from '@/hooks/use-surface-palette';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { logGroupDetailDiagnostic } from '@/lib/group-detail-diagnostics';
import { groupService } from '@/services/group-service';
import { useCurrency } from '@/contexts/currency-context';
import type { GroupWithMembers } from '@/types/database';
import { router } from 'expo-router';
import { memo, useRef } from 'react';
import { Alert, StyleSheet, TouchableOpacity, View } from 'react-native';
import ReanimatedSwipeable, { type SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

interface GroupCardProps {
  group: GroupWithMembers;
  onRefresh?: () => void;
}

function areGroupCardPropsEqual(prev: GroupCardProps, next: GroupCardProps): boolean {
  if (prev.onRefresh !== next.onRefresh) {
    return false;
  }
  const a = prev.group;
  const b = next.group;
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.description === b.description &&
    JSON.stringify(a.balances) === JSON.stringify(b.balances)
  );
}

function GroupCardInner({ group, onRefresh }: GroupCardProps) {
  const { colors, isDark } = useThemeColors();
  const palette = useSurfacePalette();
  const { formatCurrency } = useCurrency();
  const { user } = useAuth();
  const swipeableRef = useRef<SwipeableMethods>(null);
  const hasSeveralCurrencies = group.balances.length > 1;
  const owesBothWays = group.balances.some(({ amount }) => amount > 0) && group.balances.some(({ amount }) => amount < 0);
  const balanceText = group.balances
    .map(({ currency, amount }) => `${amount > 0 ? 'you are owed' : 'you owe'} ${formatCurrency(Math.abs(amount), currency)}`)
    .join(', ') || 'all settled up';

  function handleEditGroup() {
    swipeableRef.current?.close();
    router.push(`/edit-group/${group.id}`);
  }

  function handleOpenGroup() {
    logGroupDetailDiagnostic('navigate', { groupId: group.id, source: 'group-card' });
    router.push({ pathname: '/groups/[id]', params: { id: group.id } });
  }

  async function handleDeleteGroup() {
    Alert.alert(
      'Delete Group',
      'Are you sure you want to delete this group? Its history will be preserved and it can be restored later.',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            try {
              if (!user?.id) throw new Error('You must be signed in to delete a group.');
              await groupService.delete(group.id, user.id);
              onRefresh?.();
            } catch (error) {
              console.error('Error deleting group:', error);
              Alert.alert('Error', 'Failed to delete group');
            }
          },
        },
      ]
    );
  }

  return (
    <View style={styles.wrapper}>
      <ReanimatedSwipeable
        ref={swipeableRef}
        renderLeftActions={(_progress, translation) => (
          <SwipeAction
            translation={translation}
            side="left"
            backgroundColor="#3b82f6"
            iconColor="#fff"
            icon="pencil"
            label="Edit"
            onPress={handleEditGroup}
            accessibilityLabel={`Edit ${group.name}`}
            marginBottom={10}
          />
        )}
        renderRightActions={(_progress, translation) => (
          <SwipeAction
            translation={translation}
            side="right"
            backgroundColor="#ef4444"
            iconColor="#fff"
            icon="trash.fill"
            label="Delete"
            onPress={handleDeleteGroup}
            accessibilityLabel={`Delete ${group.name}`}
            marginBottom={10}
          />
        )}
        overshootLeft={false}
        overshootRight={false}
        friction={2}
        overshootFriction={8}
        enableTrackpadTwoFingerGesture
        containerStyle={{ overflow: 'visible' }}>
        <TouchableOpacity
          activeOpacity={0.7}
          style={[styles.card, palette.card]}
          onPress={handleOpenGroup}
          accessibilityRole="button"
          accessibilityLabel={`${group.name}, ${balanceText}`}
          accessibilityHint="Opens this group">
          <View style={styles.row}>
            <View
              style={[
                styles.iconContainer,
                {
                  backgroundColor: isDark
                    ? '#064e3b'
                    : 'rgba(34, 197, 94, 0.1)',
                },
              ]}>
              <IconSymbol
                size={28}
                name="person.3.fill"
                color={isDark ? '#10b981' : colors.tint}
              />
            </View>
            <View style={styles.info}>
              <ThemedText
                style={[styles.name, { color: isDark ? '#f8fafc' : colors.text }]}
                numberOfLines={hasSeveralCurrencies ? 2 : 1}>
                {group.name}
              </ThemedText>
              {group.description && (
                <ThemedText
                  style={[styles.description, { color: isDark ? '#9ba6b8' : colors.textSecondary }]}
                  numberOfLines={1}>
                  {group.description}
                </ThemedText>
              )}
            </View>
            <View style={styles.balanceContainer}>
              {group.balances.length === 0 ? (
                <ThemedText style={[styles.settledText, { color: isDark ? '#10b981' : colors.textSecondary }]}>
                  settled up
                </ThemedText>
              ) : group.balances.map(({ currency, amount }, index) => (
                <View key={currency} style={owesBothWays ? styles.currencyRow : styles.balanceContainer}>
                  {(owesBothWays || index === 0) && (
                    <ThemedText style={[styles.balanceLabel, { color: isDark ? '#64748b' : colors.textSecondary }]}>
                      {amount > 0 ? "you're owed" : 'you owe'}
                    </ThemedText>
                  )}
                  <ThemedText
                    type='title'
                    style={[
                      styles.balanceAmount,
                      {
                        color: isDark ? (amount > 0 ? '#10b981' : '#ffb4ab') : (amount > 0 ? colors.success : colors.error),
                      },
                    ]}>
                    {formatCurrency(Math.abs(amount), currency)}
                  </ThemedText>
                </View>
              ))}
            </View>
          </View>
        </TouchableOpacity>

      </ReanimatedSwipeable>
    </View>
  );
}

export const GroupCard = memo(GroupCardInner, areGroupCardPropsEqual);

const styles = StyleSheet.create({
  wrapper: {
    marginBottom: 10,
  },
  card: {
    borderRadius: 14,
    paddingHorizontal: 16,
    paddingVertical: 14,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  iconContainer: {
    width: 44,
    height: 44,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: 12,
  },
  info: {
    flex: 1,
    marginRight: 8,
  },
  name: {
    fontSize: 16,
    fontWeight: 'bold',
    color: '#fff',
  },
  description: {
    fontSize: 12,
    marginTop: 2,
  },
  balanceContainer: {
    alignItems: 'flex-end',
    justifyContent: 'center',
  },
  currencyRow: {
    flexDirection: 'row',
    alignItems: 'baseline',
    justifyContent: 'flex-end',
    gap: 6,
  },
  balanceLabel: {
    fontSize: 12,
    fontWeight: '500',
    marginBottom: 2,
  },
  balanceAmount: {
    fontSize: 18,
    fontWeight: 'bold',
  },
  settledText: {
    fontSize: 13,
    fontWeight: '500',
  },
});

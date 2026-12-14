import { FriendExpenseActivity } from '@/components/friends/friend-expense-activity';
import { FriendExpenseActivityEvent } from '@/components/friends/friend-expense-activity-event';
import { FriendSettlementOperationActivity } from '@/components/friends/friend-settlement-operation-activity';
import { SettlementDeleteDialogs } from '@/components/settlements/settlement-delete-dialogs';
import { ThemedText } from '@/components/themed-text';
import { AsyncErrorState } from '@/components/ui/async-error-state';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { FriendDetailSkeleton } from '@/components/ui/skeleton';
import { ThemedIconButton } from '@/components/ui/themed-icon-button';
import { Gradients } from '@/constants/theme';
import { useAuth } from '@/contexts/auth-context-otp';
import { useAnalytics } from '@/contexts/analytics-context';
import { useFriendDetailController } from '@/hooks/use-friend-detail-controller';
import { useSettlementDeleteFlow } from '@/hooks/use-settlement-delete-flow';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { usePlatformSafeAreaInsets } from '@/hooks/use-platform-safe-area-insets';
import { getFetchErrorMessage } from '@/lib/fetch-error-message';
import { getExpenseDeletionInvalidationKeys } from '@/services/expense-deletion-invalidation';
import { buildFriendSettlementOperationActivity } from '@/services/friend-settlement-operation-view';
import {
  filterFriendActivity,
  friendDetailModule,
  groupFriendActivityByMonth,
  type FriendActivityFilter,
  type FriendActivityMonth,
} from '@/services/friend-detail-module';
import { type FriendDetailData, type FriendTimelineItem } from '@/services/friend-detail-service';
import type { Expense, User } from '@/types/database';
import { useCurrency } from '@/contexts/currency-context';
import { normalizeBalance } from '@/utils/currency';
import { formatDate } from '@/utils/date';
import { outstandingCurrencyTotals, relationshipScopeForCurrency } from '@/utils/friend-currency-balances';
import { getFirstName, getVisibleEmail } from '@/utils/validation';
import { trackExpenseDeleted } from '@/lib/analytics/track';
import { webSafeAreaProps } from '@/utils/web-safe-area';
import { LinearGradient } from 'expo-linear-gradient';
import { useRouter, useLocalSearchParams, usePreventRemove, type Href } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Alert, Animated, Platform, StyleSheet, TouchableOpacity, View } from 'react-native';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

interface UserWithBalance extends User {
  balance: number;
  recentExpenses?: Expense[];
}

const SEGMENTED_CONTROL_PADDING = 2;
type ActivityFilter = FriendActivityFilter;

const ACTIVITY_FILTERS: { id: ActivityFilter; label: string; icon: IconSymbolName }[] = [
  { id: 'all', label: 'All', icon: 'list.bullet' },
  { id: 'expenses', label: 'Expenses', icon: 'dollarsign.circle' },
  { id: 'updates', label: 'Updates', icon: 'clock' },
];

const formatShortDate = (timestamp: number) => formatDate(timestamp, 'monthDay');

export default function FriendDetailScreen() {
  const { id, returnTo } = useLocalSearchParams<{ id: string; returnTo?: string }>();
  const { currency: preferredCurrency, formatCurrency } = useCurrency();
  const router = useRouter();
  const [isReturning, setIsReturning] = useState(false);
  const disablePrevention = usePreventRemove(Boolean(returnTo) && !isReturning, () => {
    setIsReturning(true);
  });

  const handleBack = useCallback(() => {
    if (returnTo) {
      setIsReturning(true);
    } else {
      router.back();
    }
  }, [returnTo, router]);

  useEffect(() => {
    if (!isReturning || !returnTo) return;
    disablePrevention();
    router.replace(returnTo as Href);
  }, [disablePrevention, isReturning, returnTo, router]);

  const { gradients, colors, settle, friendDetail: friendDetailTheme, isDark, activityCard } = useThemeColors();
  const [activityFilter, setActivityFilter] = useState<ActivityFilter>('all');
  const [isRemovingFriend, setIsRemovingFriend] = useState(false);
  const [deletingExpenseId, setDeletingExpenseId] = useState<string | null>(null);
  const { user } = useAuth();
  const { service: analytics } = useAnalytics();
  const currentUserId = user?.id || '';
  const swipeableRefs = useRef<Map<string, SwipeableMethods>>(new Map());

  // Animations
  const insets = usePlatformSafeAreaInsets();
  const [scrollY] = useState(() => new Animated.Value(0));

  const headerTitleOpacity = scrollY.interpolate({
    inputRange: [40, 80],
    outputRange: [0, 1],
    extrapolate: 'clamp',
  });
  const headerTitleTranslateY = scrollY.interpolate({
    inputRange: [40, 80],
    outputRange: [10, 0],
    extrapolate: 'clamp',
  });

  const {
    data: friendDetail,
    error,
    isLoading,
    refetch,
    friend,
    expenses,
    activity,
    groupBalances,
    cancellations,
    settlementOperations,
    relationship,
    friendDetailQueryKey,
    friendsHomeQueryKey,
    queryClient,
    isFetching,
  } = useFriendDetailController({ currentUserId, friendId: id });
  const loading = isLoading && !friendDetail;
  const loadError = error ? getFetchErrorMessage(error) : null;

  const settlementGroupNames = useMemo(
    () => Object.fromEntries(groupBalances.map(summary => [summary.groupId, summary.groupName] as const)),
    [groupBalances],
  );
  const operationActivity = useMemo(() => buildFriendSettlementOperationActivity({
    activity: relationship?.activity ?? activity,
    cancellations,
    operations: settlementOperations,
    currentUserId,
    friendId: id,
    groupNames: settlementGroupNames,
  }), [activity, cancellations, currentUserId, id, relationship?.activity, settlementGroupNames, settlementOperations]);
  const filteredActivity = useMemo(
    () => filterFriendActivity(operationActivity, activityFilter),
    [operationActivity, activityFilter],
  );
  const expenseActivityCount = filteredActivity.filter(item => item.type === 'expense' || item.type === 'group_expense').length;
  const updateActivityCount = filteredActivity.length - expenseActivityCount;
  const activityCountLabel = activityFilter === 'expenses'
    ? `${expenseActivityCount} ${expenseActivityCount === 1 ? 'expense' : 'expenses'}`
    : activityFilter === 'updates'
      ? `${updateActivityCount} ${updateActivityCount === 1 ? 'update' : 'updates'}`
      : `${filteredActivity.length} items`;
  const activitySections = useMemo(
    () => groupFriendActivityByMonth(filteredActivity).map(({ monthKey, monthYear, items }) => ({
      key: monthKey,
      monthYear,
      data: items,
    })),
    [filteredActivity],
  );
  const sharedExpensesCount = expenses.length;
  const outstandingGroupBalances = groupBalances.filter(summary => summary.direction !== 'settled');

  useEffect(() => {
    if (friendDetail === null && !isFetching && !error) {
      Alert.alert('Error', 'Friend not found');
      handleBack();
    }
  }, [error, friendDetail, handleBack, isFetching]);

  const loadFriendData = useCallback(async () => {
    await refetch();
  }, [refetch]);

  const settlementDeleteFlow = useSettlementDeleteFlow({ currentUserId, analytics, queryClient, refetch });

  const handleActivityFilterChange = useCallback((nextFilter: ActivityFilter) => {
    if (nextFilter === activityFilter) return;
    setActivityFilter(nextFilter);
  }, [activityFilter]);

  function handleEditExpense(expenseId: string) {
    swipeableRefs.current.get(expenseId)?.close();
    router.push(`/edit-expense/${expenseId}` as any);
  }

  function handleOpenExpense(expenseId: string) {
    swipeableRefs.current.get(expenseId)?.close();
    router.push(`/expense-detail/${expenseId}` as any);
  }

  async function handleDeleteExpense(expenseId: string) {
    if (deletingExpenseId) return;

    Alert.alert(
      'Delete Expense',
      'Are you sure you want to delete this expense?',
      [
        {
          text: 'Cancel',
          style: 'cancel',
        },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const expenseToDelete = expenses.find(expense => expense.id === expenseId);
            const previousDetail = friendDetail;
            let previousHomeFriends: UserWithBalance[] | undefined;
            try {
              setDeletingExpenseId(expenseId);
              swipeableRefs.current.get(expenseId)?.close();

              if (expenseToDelete) {
                await queryClient.cancelQueries({ queryKey: friendsHomeQueryKey });
                previousHomeFriends = queryClient.getQueryData<UserWithBalance[]>(friendsHomeQueryKey);

                const balanceDelta = expenseToDelete.paidBy === currentUserId
                  ? -expenseToDelete.friendShare
                  : expenseToDelete.yourShare;

                queryClient.setQueryData<UserWithBalance[]>(friendsHomeQueryKey, current => current?.map(homeFriend => {
                  if (homeFriend.id !== id) return homeFriend;

                  const nextBalance = homeFriend.balance + balanceDelta;
                  return {
                    ...homeFriend,
                    balance: normalizeBalance(nextBalance),
                    recentExpenses: homeFriend.recentExpenses?.filter(expense => expense.id !== expenseId),
                  };
                }));

                queryClient.setQueryData<FriendDetailData | null>(friendDetailQueryKey, current => {
                  if (!current) return current;
                  // Balances are not recomputed here: the relationship keeps its
                  // server totals until the invalidation below refetches them.
                  const nextActivity = current.activity.filter(activityItem => (
                    activityItem.type !== 'expense' || activityItem.expense.id !== expenseId
                  ));
                  return {
                    ...current,
                    friend: {
                      ...current.friend,
                      balance: normalizeBalance(current.friend.balance + balanceDelta),
                    },
                    expenses: current.expenses.filter(expense => expense.id !== expenseId),
                    activity: nextActivity,
                    relationship: {
                      ...current.relationship,
                      activity: current.relationship.activity.filter(activityItem => (
                        activityItem.type !== 'expense' || activityItem.expense.id !== expenseId
                      )),
                    },
                  };
                });
              }

              await friendDetailModule.deleteExpense({
                expenseId,
                currentUserName: user?.name || 'Unknown',
                description: expenseToDelete?.description,
                amount: expenseToDelete?.amount,
                currency: expenseToDelete?.currency,
                friendId: id,
              });
              trackExpenseDeleted(analytics, {
                groupId: expenseToDelete?.groupId,
                currency: expenseToDelete?.currency,
              });

              for (const queryKey of getExpenseDeletionInvalidationKeys(currentUserId, {
                expenseId,
                recurringRuleId: expenseToDelete?.recurringRuleId,
                groupId: expenseToDelete?.groupId,
              })) {
                queryClient.invalidateQueries({ queryKey });
              }
            } catch (error) {
              if (previousDetail) {
                queryClient.setQueryData(friendDetailQueryKey, previousDetail);
              }
              if (previousHomeFriends) {
                queryClient.setQueryData(friendsHomeQueryKey, previousHomeFriends);
              }
              console.error('Error deleting expense:', error);
              Alert.alert('Error', 'Failed to delete expense');
            } finally {
              setDeletingExpenseId(null);
              queryClient.invalidateQueries({ queryKey: friendsHomeQueryKey });
            }
          },
        },
      ]
    );
  }

  const handleDeleteOperation = useCallback((operationId: string, currency: string) => {
    void settlementDeleteFlow.requestDelete({
      operationId,
      currency,
      friendId: id,
      ...(friend?.name ? { friendName: friend.name } : {}),
    });
  }, [friend, id, settlementDeleteFlow]);

  const handleRemoveFriend = () => {
    if (isRemovingFriend) return;

    Alert.alert(
      'Remove Friend',
      `Are you sure you want to remove ${friend?.name} from your friends?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              setIsRemovingFriend(true);
              await friendDetailModule.removeFriend(currentUserId, id);
              handleBack();
              Alert.alert('Success', `${friend?.name} has been removed from your friends`);
            } catch (error) {
              console.error('Error removing friend:', error);
              const errorMessage = error instanceof Error ? error.message : 'Failed to remove friend';
              Alert.alert('Cannot Remove Friend', errorMessage);
              setIsRemovingFriend(false);
            }
          },
        },
      ]
    );
  };

  const handleRemind = async () => {
    try {
      if (!friend || balance === 0) {
        Alert.alert('Info', 'No outstanding balance to remind about');
        return;
      }

      const reminderSent = await friendDetailModule.remind({
        friendId: id,
        friendName: friend.name,
        currentUserName: user?.name || 'Someone',
        balance,
        currency: relationship?.settleableTotal?.currency ?? relationship?.directCurrency ?? preferredCurrency,
      });
      if (reminderSent) {
        Alert.alert('Reminder Sent', `${getFirstName(friend.name)} will get a notification.`);
      } else {
        Alert.alert(
          'Reminder Not Sent',
          `${getFirstName(friend.name)} hasn't turned on notifications in Vasuli, so they can't get reminders yet.`,
        );
      }
    } catch (error) {
      console.error('Error sending reminder:', error);
      Alert.alert('Error', 'Failed to send reminder');
    }
  };

  if (loading) {
    return (
      <View style={styles.container}>
        <LinearGradient colors={gradients.screenBackground} style={StyleSheet.absoluteFill} />
        <View style={styles.header}>
          <ThemedIconButton
            name="chevron.left"
            onPress={handleBack}
            size={20}
            shape="circle"
            accessibilityLabel="Go back"
            accessibilityHint="Returns to the previous screen"
            style={{
              backgroundColor: friendDetailTheme.actionSurface,
              borderColor: friendDetailTheme.actionBorder,
            }}
          />
        </View>
        <FriendDetailSkeleton />
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={styles.container}>
        <LinearGradient colors={gradients.screenBackground} style={StyleSheet.absoluteFill} />
        <View style={styles.header}>
          <ThemedIconButton
            name="chevron.left"
            onPress={handleBack}
            size={20}
            shape="circle"
            accessibilityLabel="Go back"
            accessibilityHint="Returns to the previous screen"
            style={{
              backgroundColor: friendDetailTheme.actionSurface,
              borderColor: friendDetailTheme.actionBorder,
            }}
          />
        </View>
        <AsyncErrorState
          message={loadError}
          onRetry={loadFriendData}
          title="Couldn't load friend"
        />
      </View>
    );
  }

  if (!friend) {
    return null;
  }

  if (!relationship) {
    return null;
  }

  const directBalance = relationship.directBalance;
  // Each currency settles on its own. With one outstanding, the card shows it
  // and Settle Up opens it; with several, the card lists each with its own
  // Settle button.
  const outstandingTotals = outstandingCurrencyTotals(relationship);
  const combinedBalance = outstandingTotals.length === 1
    ? outstandingTotals[0].amount
    : relationship.settleableTotal?.amount
      ?? (relationship.totalsByCurrency.length === 0 ? directBalance : 0);
  const hasCurrencyAmbiguity = outstandingTotals.length > 1 || Boolean(
    !relationship.settleableTotal
    && outstandingTotals.length === 0
    && relationship.directBalance !== 0
  );
  const cardCurrency = outstandingTotals[0]?.currency
    ?? relationship.settleableTotal?.currency
    ?? relationship.directCurrency
    ?? preferredCurrency;
  const cardDirectBalance = outstandingTotals.length === 1
    ? relationshipScopeForCurrency(relationship, cardCurrency).directBalance
    : directBalance;
  const settleButtonColor = isDark ? '#10b981' : '#043424';
  const openSettle = (currency: string) => router.push({
    pathname: '/friend-settle/[id]',
    params: { id, currency },
  } as Href);
  const balance = combinedBalance;
  const groupBalanceCount = groupBalances.filter(summary => summary.direction !== 'settled').length;
  const isOwed = balance > 0;
  const isOwing = balance < 0;
  const balanceColor = isOwed
    ? friendDetailTheme.positive
    : isOwing
      ? friendDetailTheme.negative
      : friendDetailTheme.actionIcon;
  const balanceCopy = hasCurrencyAmbiguity
    ? 'Multiple currencies'
    : isOwed
      ? `${getFirstName(friend.name)} owes you`
      : isOwing
        ? `You owe ${getFirstName(friend.name)}`
        : 'You are settled up overall';
  const balanceCardTitle = hasCurrencyAmbiguity
    ? 'MULTIPLE CURRENCIES'
    : isOwed
      ? `${getFirstName(friend.name).toUpperCase()} OWES YOU`
      : isOwing
        ? `YOU OWE ${getFirstName(friend.name).toUpperCase()}`
        : 'ALL SETTLED UP';
  const balanceAccessibilityValue = hasCurrencyAmbiguity
    ? `${balanceCopy}, choose a currency to settle`
    : balance === 0
      ? balanceCopy
      : `${balanceCopy}, ${formatCurrency(Math.abs(balance), cardCurrency)}`;


  return (
    <View style={[styles.container, { backgroundColor: isDark ? '#050914' : colors.background }]}>
      {/* Header */}
      <View style={styles.header}>
        <ThemedIconButton
          name="chevron.left"
          onPress={handleBack}
          size={20}
          shape="circle"
          accessibilityLabel="Go back"
          accessibilityHint="Returns to the previous screen"
          style={{
            backgroundColor: friendDetailTheme.actionSurface,
            borderColor: friendDetailTheme.actionBorder,
          }}
        />

        {/* Floating Header Title (Friend Name) */}
        <View style={styles.headerTitleContainer} pointerEvents="none">
          <Animated.View style={{
            opacity: headerTitleOpacity,
            transform: [{ translateY: headerTitleTranslateY }],
          }}>
            <ThemedText style={[styles.headerTitle, { color: isDark ? '#F8FAFC' : colors.text }]} numberOfLines={1}>
              {friend?.name}
            </ThemedText>
          </Animated.View>
        </View>

        <View style={styles.headerActions}>
          <ThemedIconButton
            name="bell.fill"
            color={friendDetailTheme.warning}
            onPress={handleRemind}
            disabled={balance === 0}
            size={18}
            shape="square"
            accessibilityLabel={`Remind ${friend.name}`}
            accessibilityHint="Sends a reminder about this balance"
            style={{
              backgroundColor: friendDetailTheme.warningSurface,
              borderColor: friendDetailTheme.warning,
              opacity: balance === 0 ? 0.45 : 1,
            }}
          />
          <ThemedIconButton
            name="trash.fill"
            onPress={handleRemoveFriend}
            disabled={isRemovingFriend}
            loading={isRemovingFriend}
            size={18}
            shape="square"
            variant="danger"
            accessibilityLabel={`Remove ${friend.name}`}
            accessibilityHint="Removes this person from your friends"
            style={{
              backgroundColor: friendDetailTheme.dangerSurface,
              borderColor: friendDetailTheme.dangerBorder,
            }}
          />
        </View>
      </View>

      <Animated.SectionList<FriendTimelineItem, Pick<FriendActivityMonth, 'monthYear'>>
        sections={activitySections}
        keyExtractor={item => item.id}
        stickySectionHeadersEnabled={false}
        renderSectionHeader={({ section }) => (
          <View style={styles.activityRow}>
            <View style={styles.monthHeaderContainer}>
              <ThemedText accessibilityRole="header" style={[styles.monthHeaderText, { color: activityCard.sectionLabel }]}>
                {section.monthYear}
              </ThemedText>
            </View>
          </View>
        )}
        renderSectionFooter={() => <View style={styles.monthSpacing} />}
        renderItem={({ item }) => (
          <View style={styles.activityRow}>
            {item.type === 'expense' || item.type === 'group_expense'
              ? <FriendExpenseActivity
                item={item}
                currentUserId={currentUserId}
                swipeableRefs={swipeableRefs}
                deletingExpenseId={deletingExpenseId}
                onEditExpense={handleEditExpense}
                onDeleteExpense={handleDeleteExpense}
                onOpenExpense={handleOpenExpense}
                friendName={friend.name}
                readOnly={item.type === 'group_expense'}
              />
              : item.type === 'settlement_operation'
                ? <FriendSettlementOperationActivity
                  item={item}
                  friendName={friend.name}
                  formatDate={formatShortDate}
                  canDelete={!item.projection.isDeleted && !settlementDeleteFlow.isDeletedLocally(item.operationId)}
                  isDeleting={settlementDeleteFlow.isDeletePending(item.operationId)}
                  isDeletedOverride={settlementDeleteFlow.isDeletedLocally(item.operationId)}
                  onDelete={() => handleDeleteOperation(item.operationId, item.projection.currency ?? preferredCurrency)}
                  onOpenGroup={(groupId) => router.push(`/groups/${groupId}` as any)}
                  swipeableRefs={swipeableRefs}
                />
                : <FriendExpenseActivityEvent
                  item={item}
                  currentUserId={currentUserId}
                  friendName={friend.name}
                  formatDate={formatShortDate}
                  onOpenExpense={handleOpenExpense}
                />}
          </View>
        )}
        style={styles.content}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        scrollEventThrottle={16}
        onScroll={Animated.event(
          [{ nativeEvent: { contentOffset: { y: scrollY } } }],
          { useNativeDriver: true }
        )}
        ListHeaderComponent={<>
        <View style={styles.summarySection}>
          <LinearGradient
            colors={
              isDark
                ? ['#000000', '#000000']
                : isOwing
                  ? ['#FFF2F4', '#FFFFFF']
                  : isOwed
                    ? ['#F0FDF4', '#FFFFFF']
                    : ['#F9FAFB', '#FFFFFF']
            }
            start={{ x: 1, y: 0 }}
            end={{ x: 0, y: 1 }}
            style={[styles.summaryCard, {
              borderWidth: 0,
              shadowColor: isDark ? '#64748b' : '#475569',
              shadowOffset: { width: 0, height: isDark ? 4 : 8 },
              shadowOpacity: isDark ? 0.15 : 0.12,
              shadowRadius: isDark ? 4 : 18,
              elevation: isDark ? 2 : 3,
              alignItems: 'center',
              paddingVertical: 24,
              paddingHorizontal: 16,
              borderRadius: 24,
            }]}>

            <View
              accessible
              accessibilityRole="summary"
              accessibilityLabel={`${friend.name}${getVisibleEmail(friend.email) ? `, ${getVisibleEmail(friend.email)}` : ''}, ${balanceAccessibilityValue}`}
              accessibilityLiveRegion="polite"
              style={{ alignItems: 'center' }}>
              <ThemedText type='defaultSemiBold' style={[styles.summaryCardTitle, { color: isDark ? (isOwing ? '#ffb3b0' : isOwed ? '#45dfa4' : '#94A3B8') : balanceColor }]}>
                {balanceCardTitle}
              </ThemedText>

              {!hasCurrencyAmbiguity && (
                <ThemedText type='subtitle' style={[styles.summaryCardAmount, { color: isDark ? (isOwing ? '#ffb3b0' : isOwed ? '#4edea3' : '#94A3B8') : balanceColor }]}>
                  {`${isOwing ? '-' : isOwed ? '+' : ''}${formatCurrency(Math.abs(balance), cardCurrency)}`}
                </ThemedText>
              )}

              <ThemedText style={[styles.summaryCardSubtitle, { color: isDark ? '#94A3B8' : colors.textSecondary }]}>
                {groupBalanceCount > 0
                  ? `${sharedExpensesCount} direct expenses + ${groupBalanceCount} group ${groupBalanceCount === 1 ? 'balance' : 'balances'}`
                  : `Across ${sharedExpensesCount} direct expenses`}
              </ThemedText>

              {!hasCurrencyAmbiguity && (
                <ThemedText style={[styles.summaryCardSubtitle, { color: isDark ? '#94A3B8' : colors.textSecondary }]}>
                  Direct balance: {cardDirectBalance >= 0 ? '+' : ''}{formatCurrency(Math.abs(cardDirectBalance), cardCurrency)}
                </ThemedText>
              )}
            </View>

            {outstandingTotals.length > 1 && (
              <View style={styles.currencyBalanceList}>
                {outstandingTotals.map(total => {
                  const isOwedInCurrency = total.amount > 0;
                  const label = isOwedInCurrency
                    ? `${getFirstName(friend.name)} owes you`
                    : `You owe ${getFirstName(friend.name)}`;
                  const amountText = formatCurrency(Math.abs(total.amount), total.currency);
                  return (
                    <View key={total.currency} style={styles.currencyBalanceRow}>
                      <View style={styles.currencyBalanceCopy}>
                        <ThemedText style={{ color: colors.textSecondary }}>{label}</ThemedText>
                        <ThemedText
                          type="defaultSemiBold"
                          style={[styles.currencyBalanceAmount, { color: isOwedInCurrency ? friendDetailTheme.positive : friendDetailTheme.negative }]}>
                          {`${isOwedInCurrency ? '+' : '-'}${amountText}`}
                        </ThemedText>
                      </View>
                      <TouchableOpacity
                        style={[styles.currencySettleButton, { backgroundColor: settleButtonColor }]}
                        accessibilityRole="button"
                        accessibilityLabel={`Settle ${amountText} with ${friend.name}`}
                        accessibilityHint={`Opens the settlement form for the ${total.currency} balance`}
                        onPress={() => openSettle(total.currency)}>
                        <ThemedText style={styles.cardQuickActionText}>Settle</ThemedText>
                      </TouchableOpacity>
                    </View>
                  );
                })}
              </View>
            )}

            {balance !== 0 && !hasCurrencyAmbiguity && (
              <View style={styles.cardQuickActions}>
                <TouchableOpacity
                  style={[styles.cardQuickActionButton, {
                    backgroundColor: settleButtonColor,
                    opacity: 1,
                  }]}
                  accessibilityRole="button"
                  accessibilityLabel={`Settle up with ${friend.name}`}
                  accessibilityHint="Opens the settlement form for this balance"
                  accessibilityState={{ disabled: false, busy: false }}
                  onPress={() => openSettle(cardCurrency)}>
                  <IconSymbol size={18} name="banknote" color="#ffffff" />
                  <ThemedText style={[styles.cardQuickActionText, { color: '#ffffff' }]}>Settle Up</ThemedText>
                </TouchableOpacity>
              </View>
            )}
          </LinearGradient>
        </View>

        {outstandingGroupBalances.length > 0 && (
          <View style={styles.groupBalancesSection}>
            <View style={styles.sectionHeader}>
              <ThemedText type="subtitle" style={[styles.sectionTitle, { color: isDark ? '#F8FAFC' : colors.text }]}>
                Shared groups
              </ThemedText>
              <ThemedText style={[styles.expenseCount, { color: isDark ? '#94A3B8' : colors.textSecondary }]}>
                {outstandingGroupBalances.length} {outstandingGroupBalances.length === 1 ? 'group' : 'groups'}
              </ThemedText>
            </View>
            <ThemedText style={[styles.groupBalancesHint, { color: isDark ? '#94A3B8' : colors.textSecondary }]}>
              Settle Up can apply payments across your direct and shared group balances.
            </ThemedText>
            {outstandingGroupBalances.map(summary => {
              const isOwedInGroup = summary.direction === 'you_are_owed';
              return (
                <TouchableOpacity
                  key={`${summary.groupId}:${summary.currency}`}
                  accessibilityRole="button"
                  accessibilityLabel={`Open ${summary.groupName} group balance`}
                  onPress={() => router.push(`/groups/${summary.groupId}` as any)}
                  style={[styles.groupBalanceRow, isDark ? {
                    backgroundColor: '#000000',
                    borderWidth: 0,
                    borderColor: 'rgba(255, 255, 255, 0.08)',
                    shadowColor: '#64748b',
                    shadowOffset: { width: 0, height: 4 },
                    shadowOpacity: 0.15,
                    shadowRadius: 4,
                    elevation: 1,
                  } : {
                    backgroundColor: friendDetailTheme.surface,
                  }]}
                >
                  <View style={[styles.groupBalanceIcon, { backgroundColor: isDark ? 'rgba(45, 212, 191, 0.12)' : '#E7F3EF' }]}>
                    <IconSymbol name="person.3.fill" size={17} color={isDark ? '#5EEAD4' : '#0F766E'} />
                  </View>
                  <View style={styles.groupBalanceCopy}>
                    <ThemedText type="defaultSemiBold" numberOfLines={1} style={{ color: colors.text }}>
                      {summary.groupName}
                    </ThemedText>
                    <ThemedText style={{ color: isDark ? '#94A3B8' : colors.textSecondary }}>
                      {isOwedInGroup
                        ? `${getFirstName(friend.name)} owes you in this group`
                        : `You owe ${getFirstName(friend.name)} in this group`}
                    </ThemedText>
                  </View>
                  <View style={styles.groupBalanceAmount}>
                    <ThemedText type="defaultSemiBold" style={{ color: isOwedInGroup ? friendDetailTheme.positive : friendDetailTheme.negative }}>
                      {isOwedInGroup ? '+' : '-'}{formatCurrency(Math.abs(summary.amount), summary.currency)}
                    </ThemedText>
                  </View>
                </TouchableOpacity>
              );
            })}
          </View>
        )}

        <View
          accessibilityRole="toolbar"
          accessibilityLabel="Activity filter"
          style={styles.segmentedControl}
        >
          {ACTIVITY_FILTERS.map(filter => {
            const isSelected = activityFilter === filter.id;

            return (
              <TouchableOpacity
                key={filter.id}
                accessibilityRole="button"
                accessibilityLabel={filter.label}
                accessibilityState={{ selected: isSelected }}
                activeOpacity={0.78}
                onPress={() => handleActivityFilterChange(filter.id)}
                style={[styles.segmentedOption, { backgroundColor: isSelected ? settle.pillBackground : colors.cardGlass }]}>
                <IconSymbol
                  size={18}
                  name={filter.icon}
                  color={colors.text}
                />
                <ThemedText
                  type='subtitle'
                  style={[styles.segmentedLabel]}>
                  {filter.label}
                </ThemedText>
              </TouchableOpacity>
            );
          })}
        </View>

        {/* Expense History */}
        <View style={styles.historySection}>
          <View style={styles.sectionHeader}>
            <ThemedText type="subtitle" style={[styles.sectionTitle, { color: isDark ? '#F8FAFC' : colors.text }]}>
              Activity with {getFirstName(friend.name)}
            </ThemedText>
            <ThemedText style={[styles.expenseCount, { color: isDark ? '#94A3B8' : colors.textSecondary }]}>
              {activityCountLabel}
            </ThemedText>
          </View>

          {activitySections.length === 0 && (
            <View style={styles.emptyHistory}>
              <View style={[styles.emptyIconWrapper, { backgroundColor: friendDetailTheme.avatarSurface }]}>
                <IconSymbol size={32} name="doc.text" color={friendDetailTheme.actionIcon} />
              </View>
              <ThemedText style={[styles.emptyTitle, { color: colors.text }]}>
                {activityFilter === 'updates' ? 'No updates yet' : 'No expenses yet'}
              </ThemedText>
              <ThemedText style={[styles.emptyText, { color: colors.textSecondary }]}>
                {activityFilter === 'updates'
                  ? `Changes and settlements with ${getFirstName(friend.name)} will show here`
                  : `Add an expense to start tracking with ${getFirstName(friend.name)}`}
              </ThemedText>
            </View>
          )}
        </View>
        </>}
      />

      {/* Floating Add Expense Button */}
      <View
        {...webSafeAreaProps('friend-floating-expense')}
        style={[styles.floatingButtonContainer, Platform.OS === 'web' ? undefined : {
          bottom: Math.max(insets.bottom, 12) + 20,
          right: Math.max(insets.right, 0) + 18,
        }]}
      >
        <TouchableOpacity
          accessibilityLabel="Add expense"
          accessibilityRole="button"
          onPress={() => router.push({ pathname: '/add-expense', params: { friendId: id } })}
          style={[styles.floatingButton, isDark ? styles.darkShadow : styles.lightShadow]}
        >
          <LinearGradient
            colors={Gradients.light.buttonPrimary}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={styles.floatingButtonGradient}
          >
            <IconSymbol name="doc.text.fill" size={16} color="#fff" />
            <ThemedText style={styles.floatingButtonText} type="defaultSemiBold">
              Add Expense
            </ThemedText>
          </LinearGradient>
        </TouchableOpacity>
      </View>

      <SettlementDeleteDialogs flow={settlementDeleteFlow} />

    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  ambientLayer: {
    ...StyleSheet.absoluteFill,
    overflow: 'hidden',
  },
  ambientShape: {
    position: 'absolute',
    borderRadius: 999,
  },
  ambientTop: {
    width: 360,
    height: 360,
    borderRadius: 180,
    top: -104,
    right: -150,
  },
  ambientMiddle: {
    width: 310,
    height: 310,
    borderRadius: 155,
    left: -170,
    top: 360,
  },
  ambientBottom: {
    width: 280,
    height: 280,
    borderRadius: 140,
    right: -150,
    top: 650,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingTop: Platform.OS === 'ios' ? 60 : 54,
    paddingHorizontal: 16,
    paddingBottom: 8,
  },
  backButtonRect: {
    width: 40,
    height: 40,
    borderRadius: 20,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerActions: {
    flexDirection: 'row',
    gap: 8,
  },
  headerActionButton: {
    width: 40,
    height: 40,
    borderRadius: 12,
    borderWidth: 1,
    justifyContent: 'center',
    alignItems: 'center',
  },
  summarySection: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 8,
  },
  summaryCard: {
    borderRadius: 12,
    borderWidth: 0,
    padding: 12,
  },
  segmentedControl: {
    flexDirection: 'row',
    marginHorizontal: 16,
    marginBottom: 14,
    padding: SEGMENTED_CONTROL_PADDING,
    gap: 12,
    position: 'relative',
  },
  segmentedOption: {
    minHeight: 36,
    borderRadius: 16,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 5,
    paddingHorizontal: 16,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.09,
    shadowRadius: 0,
    elevation: 1,
  },
  segmentedLabel: {
    fontSize: 14,
  },
  summaryCardTitle: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    marginBottom: 8,
  },
  summaryCardAmount: {
    fontSize: 40,
    lineHeight: 50,
    marginBottom: 4,
  },
  summaryCardSubtitle: {
    fontSize: 14,
    marginBottom: 20,
  },
  cardQuickActions: {
    width: '100%',
    paddingHorizontal: 8,
  },
  currencyBalanceList: {
    width: '100%',
    paddingHorizontal: 8,
    gap: 12,
  },
  currencyBalanceRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
  currencyBalanceCopy: {
    flex: 1,
    minWidth: 0,
  },
  currencyBalanceAmount: {
    fontSize: 20,
    lineHeight: 26,
  },
  currencySettleButton: {
    minHeight: 44,
    minWidth: 88,
    paddingHorizontal: 16,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  cardQuickActionButton: {
    width: '100%',
    height: 48,
    borderRadius: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
  },
  cardQuickActionText: {
    color: '#ffffff',
    fontSize: 15,
    fontWeight: '600',
  },
  headerTitleContainer: {
    position: 'absolute',
    left: 60,
    right: 110,
    bottom: 8,
    height: 40,
    justifyContent: 'center',
    alignItems: 'center',
  },
  headerTitle: {
    fontSize: 16,
    fontWeight: '700',
  },
  monthSpacing: {
    height: 16,
  },
  monthHeaderContainer: {
    paddingVertical: 8,
    paddingHorizontal: 4,
    marginBottom: 8,
  },
  monthHeaderText: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  floatingButtonContainer: {
    position: 'absolute',
    zIndex: 20,
  },
  floatingButton: {
    borderRadius: 22,
    height: 44,
    overflow: 'hidden',
  },
  floatingButtonGradient: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    height: 44,
    paddingHorizontal: 16,
    gap: 8,
  },
  floatingButtonText: {
    color: '#ffffff',
    fontSize: 14,
    fontWeight: '700',
  },
  darkShadow: {
    elevation: 1,
    shadowColor: '#2DD4BF',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.22,
    shadowRadius: 14,
  },
  lightShadow: {
    elevation: 1,
    shadowColor: '#166534',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.16,
    shadowRadius: 14,
  },
  viewAllText: {
    fontSize: 14,
    fontWeight: '600',
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 116,
  },
  historySection: {
    paddingHorizontal: 16,
  },
  activityRow: {
    paddingHorizontal: 16,
  },
  groupBalancesSection: {
    paddingHorizontal: 16,
    marginBottom: 18,
  },
  groupBalancesHint: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: -4,
    marginBottom: 10,
  },
  groupBalanceRow: {
    minHeight: 68,
    borderRadius: 16,
    paddingHorizontal: 14,
    paddingVertical: 10,
    marginBottom: 8,
    flexDirection: 'row',
    alignItems: 'center',
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.09,
    shadowRadius: 0,
    elevation: 1,
  },
  groupBalanceIcon: {
    width: 38,
    height: 38,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    marginRight: 11,
  },
  groupBalanceCopy: {
    flex: 1,
    gap: 2,
  },
  groupBalanceAmount: {
    alignItems: 'flex-end',
    gap: 3,
    marginLeft: 8,
  },
  sectionHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  sectionTitle: {
    fontSize: 17,
    fontWeight: '600',
    marginBottom: 4
  },
  expenseCount: {
    fontSize: 13,
  },
  emptyHistory: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: 60,
  },
  emptyIconWrapper: {
    width: 72,
    height: 72,
    borderRadius: 36,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 14,
    textAlign: 'center',
  },
  expenseList: {
    paddingBottom: 100,
  },
  expenseAmounts: {
    alignItems: 'flex-end',
    marginLeft: 8,
    minWidth: 62,
  },
  expenseTotal: {
    fontSize: 11,
    marginBottom: 1,
  },
  expenseAmountPrimary: {
    fontSize: 15,
    fontWeight: '700',
    marginBottom: 1,
  },
  settlementLabel: {
    fontSize: 12,
    marginBottom: 2,
  },
}) as any;

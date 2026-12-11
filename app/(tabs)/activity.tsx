import { ActivityCard } from '@/components/activity/activity-card';
import { ThemedText } from '@/components/themed-text';
import { AsyncErrorState } from '@/components/ui/async-error-state';
import { EmptyState } from '@/components/ui/empty-state';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { ActivityListSkeleton, Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context-otp';
import { useRefetchOnFocus } from '@/hooks/use-refetch-on-focus';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { getDeletedExpenseTargetIds } from '@/lib/activity-link';
import { getFetchErrorMessage } from '@/lib/fetch-error-message';
import { activityService } from '@/services/activity-service';
import { friendSummaryService } from '@/services/friend-summary-service';
import { queryKeys } from '@/services/query-keys';
import type { Activity } from '@/types/database';
import { useCurrency } from '@/contexts/currency-context';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Animated, Keyboard, Platform, RefreshControl, SectionList, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import { router } from 'expo-router';
import { getTimePeriod } from '@/utils/date';
import { activityPeople } from '@/utils/activity-card-view';
import { resolvePersonLabels } from '@/utils/person-labels';

export default function ActivityScreen() {
  const { colors, friendDetail: friendDetailTheme, isDark, recurring } = useThemeColors();
  useCurrency();
  const [refreshing, setRefreshing] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [activitySearch, setActivitySearch] = useState('');
  const PAGE_SIZE = 20;

  // Animations
  const [fadeAnim] = useState(() => new Animated.Value(0));
  const [slideAnim] = useState(() => new Animated.Value(30));

  const { user } = useAuth();
  const currentUserId = user?.id || '';
  const activityQueryKey = useMemo(
    () => queryKeys.activity.list(currentUserId, activitySearch),
    [activitySearch, currentUserId]
  );

  useEffect(() => {
    const timeoutId = setTimeout(() => setActivitySearch(searchQuery.trim()), 250);
    return () => clearTimeout(timeoutId);
  }, [searchQuery]);

  const {
    data,
    error,
    fetchNextPage,
    hasNextPage,
    isError,
    isFetching,
    isFetchingNextPage,
    isLoading,
    isStale,
    refetch,
  } = useInfiniteQuery({
    queryKey: activityQueryKey,
    enabled: !!currentUserId,
    initialPageParam: 0,
    queryFn: async ({ pageParam }) => {
      return activityService.getUserActivities(PAGE_SIZE, pageParam, activitySearch);
    },
    getNextPageParam: (lastPage, allPages) => {
      if (lastPage.length < PAGE_SIZE) return undefined;
      return allPages.reduce((count, page) => count + page.length, 0);
    },
  });
  const activities = useMemo(() => data?.pages.flat() ?? [], [data]);
  const deletedExpenseTargetIds = useMemo(() => getDeletedExpenseTargetIds(activities), [activities]);
  // Shares the Friends tab's cached list; their emails and phones tell same-name friends apart.
  const { data: friends } = useQuery({
    queryKey: queryKeys.friends.home(currentUserId),
    enabled: !!currentUserId,
    queryFn: () => friendSummaryService.getHomeSummaries(),
  });
  const people = useMemo(
    () => resolvePersonLabels([
      ...(friends ?? []).map(friend => ({ id: friend.id, name: friend.name, email: friend.email, phone: friend.phone })),
      ...activityPeople(activities),
    ]),
    [activities, friends],
  );
  const loading = isLoading && activities.length === 0;
  const loadError = isError ? getFetchErrorMessage(error) : null;
  const hasSearch = activitySearch.length > 0;

  useEffect(() => {
    if (!loading && !isFetchingNextPage) {
      Animated.parallel([
        Animated.timing(fadeAnim, {
          toValue: 1,
          duration: 400,
          useNativeDriver: true,
        }),
        Animated.timing(slideAnim, {
          toValue: 0,
          duration: 400,
          useNativeDriver: true,
        }),
      ]).start();
    }
  }, [fadeAnim, loading, isFetchingNextPage, slideAnim]);

  useRefetchOnFocus({
    enabled: !!currentUserId,
    isFetching,
    isStale,
    refetch,
  });

  const handleLoadMore = () => {
    if (!loading && !isFetchingNextPage && hasNextPage) {
      fetchNextPage();
    }
  };

  const handleRefresh = useCallback(async () => {
    setRefreshing(true);
    try {
      await refetch();
    } finally {
      setRefreshing(false);
    }
  }, [refetch]);

  const renderActivityItem = useCallback(
    ({ item }: { item: Activity }) => (
      <ActivityCard
        activity={item}
        currentUserId={currentUserId}
        deletedExpenseTargetIds={deletedExpenseTargetIds}
        people={people}
      />
    ),
    [currentUserId, deletedExpenseTargetIds, people]
  );

  const renderFooter = () => {
    if (!isFetchingNextPage) return null;
    return (
      <View style={{ paddingVertical: 12, paddingHorizontal: 16 }}>
        <Skeleton height={50} borderRadius={10} />
      </View>
    );
  };

  const groupedActivities = useMemo(
    () => activities.reduce((acc, activity) => {
      const period = getTimePeriod(activity.createdAt);
      const existing = acc.find((g: { title: string }) => g.title === period);
      if (existing) {
        existing.data.push(activity);
      } else {
        acc.push({ title: period, data: [activity] });
      }
      return acc;
    }, [] as { title: string; data: Activity[] }[]),
    [activities]
  );

  return (
    <View
      style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <View style={styles.headerTopRow}>
          <ThemedText type="header" style={[styles.headerTitle, { color: isDark ? '#f8fafc' : colors.text }]}>Activity</ThemedText>
          <TouchableOpacity
            testID="activity-recurring-action"
            accessibilityRole="button"
            accessibilityLabel="Recurring expenses"
            hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}
            onPress={() => router.push('/recurring-expenses' as never)}
            style={[styles.recurringButton, { backgroundColor: recurring.buttonBackground, borderColor: recurring.buttonBorder }]}
          >
            <IconSymbol name="arrow.trianglehead.2.clockwise" size={14} color={colors.tint} />
            <ThemedText style={[styles.recurringButtonText, { color: colors.tint }]}>Recurring</ThemedText>
          </TouchableOpacity>
        </View>
        <View style={[styles.searchContainer, {
          backgroundColor: colors.card,
          borderWidth: isDark ? 1 : 0,
          borderColor: colors.border,
          shadowColor: isDark ? '#000000' : '#64748B',
          shadowOffset: { width: 0, height: 2 },
          shadowOpacity: isDark ? 0.24 : 0.04,
          shadowRadius: 6,
          elevation: 1,
        }]}>
          <IconSymbol
            name="magnifyingglass"
            size={17}
            color={isDark ? '#10b981' : friendDetailTheme.actionIcon}
          />
          <TextInput
            testID="activity-search-input"
            accessibilityLabel="Search activities"
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={setSearchQuery}
            placeholder="Search activities, groups, or people"
            placeholderTextColor={isDark ? '#9ba6b8' : colors.textSecondary}
            returnKeyType="search"
            style={[styles.searchInput, { color: isDark ? '#f8fafc' : colors.text }]}
            value={searchQuery}
          />
          {searchQuery.length > 0 && (
            <TouchableOpacity
              accessibilityLabel="Clear activity search"
              hitSlop={8}
              onPress={() => {
                setSearchQuery('');
                Keyboard.dismiss();
              }}
              style={styles.clearSearchButton}>
              <IconSymbol
                name="xmark.circle.fill"
                size={18}
                color={isDark ? '#9ba6b8' : colors.textSecondary}
              />
            </TouchableOpacity>
          )}
        </View>
      </View>

      {loading ? (
        <ActivityListSkeleton />
      ) : loadError ? (
        <AsyncErrorState
          message={loadError}
          onRetry={refetch}
          title="Couldn't load activity"
        />
      ) : activities.length === 0 ? (
        <Animated.View style={[
          { opacity: fadeAnim, transform: [{ translateY: slideAnim }], flex: 1 }
        ]}>
          <EmptyState
            icon={hasSearch ? 'magnifyingglass' : 'clock'}
            title={hasSearch ? 'No matching activity' : 'No activity yet'}
            subtitle={hasSearch ? `No activities match “${activitySearch}”.` : 'Your expense and payment history will appear here'}
          />
        </Animated.View>
      ) : (
        <SectionList
          sections={groupedActivities}
          renderItem={renderActivityItem}
          renderSectionHeader={({ section: { title } }) => (
            <View style={styles.sectionHeader}>
              <ThemedText style={[styles.sectionTitle, { color: isDark ? '#64748b' : colors.textSecondary }]}>
                {title}
              </ThemedText>
            </View>
          )}
          onEndReached={handleLoadMore}
          onEndReachedThreshold={0.5}
          ListFooterComponent={renderFooter}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          stickySectionHeadersEnabled={false}
          showsVerticalScrollIndicator={false}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={handleRefresh}
              tintColor={isDark ? '#10b981' : colors.tint}
              titleColor={isDark ? '#9ba6b8' : colors.textSecondary}
              colors={[isDark ? '#10b981' : colors.tint]}
              progressBackgroundColor={colors.background}
            />
          }
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    flexDirection: 'column',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 60 : 54,
    paddingBottom: 6,
    gap: 4,
  },
  headerTitle: {
  },
  headerTopRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  recurringButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 6,
    borderRadius: 20,
    borderWidth: 1,
    minHeight: 36,
  },
  recurringButtonText: {
    fontSize: 13,
    fontWeight: '600',
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 12,
    marginTop: 6,
    borderRadius: 12,
    borderWidth: 1,
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 0,
  },
  clearSearchButton: {
    padding: 2,
  },
  listContent: {
    paddingHorizontal: 16,
    paddingTop: 4,
    paddingBottom: 120,
  },
  sectionHeader: {
    paddingTop: 4,
    paddingBottom: 6,
    paddingHorizontal: 4,
  },
  sectionTitle: {
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
  emptyContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    padding: 32,
  },
  emptyIconContainer: {
    width: 80,
    height: 80,
    borderRadius: 40,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  emptyTitle: {
    marginTop: 16,
    marginBottom: 8,
  },
  emptyText: {
    textAlign: 'center',
    fontSize: 15,
    lineHeight: 22,
  },
});

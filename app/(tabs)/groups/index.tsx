import { InvitationsButton } from '@/components/friends/invitations-button';
import { GroupCard } from '@/components/groups';
import { ThemedText } from '@/components/themed-text';
import { AsyncErrorState } from '@/components/ui/async-error-state';
import { EmptyState } from '@/components/ui/empty-state';
import { GroupsListSkeleton } from '@/components/ui/skeleton';
import { ThemedIconButton } from '@/components/ui/themed-icon-button';
import { useAuth } from '@/contexts/auth-context-otp';
import { useDebouncedQueryInvalidation } from '@/hooks/use-debounced-query-invalidation';
import { useGroupsHomeRealtime } from '@/hooks/use-realtime';
import { useRefetchOnFocus } from '@/hooks/use-refetch-on-focus';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { getFetchErrorMessage } from '@/lib/fetch-error-message';
import { groupService } from '@/services/group-service';
import { queryKeys } from '@/services/query-keys';
import type { Group, GroupWithMembers } from '@/types/database';
import { useCurrency } from '@/contexts/currency-context';
import { groupTotalsByCurrency } from '@/utils/group-currency-balances';
import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Alert, Animated, FlatList, Platform, StyleSheet, TouchableOpacity, View } from 'react-native';

export default function GroupsScreen() {
  const { colors, isDark } = useThemeColors();
  const { currency: preferredCurrency, formatCurrency } = useCurrency();
  const { user } = useAuth();
  const currentUserId = user?.id || '';
  const groupsQueryKey = useMemo(() => queryKeys.groups.list(currentUserId), [currentUserId]);
  const invalidateGroups = useDebouncedQueryInvalidation(groupsQueryKey, 500);

  // Animations
  const [fadeAnim] = useState(() => new Animated.Value(0));
  const [slideAnim] = useState(() => new Animated.Value(30));

  const {
    data: groups = [],
    error,
    isFetching,
    isLoading,
    isStale,
    refetch,
  } = useQuery({
    queryKey: groupsQueryKey,
    enabled: !!currentUserId,
    queryFn: async () => {
      return groupService.getHomeSummaries();
    },
  });
  const { data: deletedGroups = [], refetch: refetchDeletedGroups } = useQuery({
    queryKey: [...groupsQueryKey, 'deleted'],
    enabled: !!currentUserId,
    queryFn: () => groupService.getDeletedGroups(currentUserId),
  });
  const loading = isLoading && groups.length === 0;
  const loadError = error ? getFetchErrorMessage(error) : null;

  const loadGroups = useCallback(async () => {
    await Promise.all([refetch(), refetchDeletedGroups()]);
  }, [refetch, refetchDeletedGroups]);

  useRefetchOnFocus({
    enabled: !!currentUserId,
    isFetching,
    isStale,
    refetch,
  });

  useEffect(() => {
    if (!loading) {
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
  }, [fadeAnim, loading, slideAnim]);

  useGroupsHomeRealtime(currentUserId, invalidateGroups);

  const restoreGroup = useCallback(async (group: Group) => {
    try {
      await groupService.restore(group.id);
      await loadGroups();
    } catch (error) {
      console.error('Error restoring group:', error);
      Alert.alert('Error', 'Failed to restore group');
    }
  }, [loadGroups]);

  const renderGroupItem = useCallback(
    ({ item }: { item: GroupWithMembers }) => (
      <GroupCard group={item} onRefresh={loadGroups} />
    ),
    [loadGroups]
  );

  const labelColor = isDark ? '#9ba6b8' : colors.textSecondary;
  const currencyTotals = groupTotalsByCurrency(groups, preferredCurrency);
  const balanceSides = [
    {
      label: 'You owe',
      color: isDark ? '#ffb4ab' : colors.error,
      amounts: currencyTotals.filter(total => total.owe > 0).map(total => formatCurrency(total.owe, total.currency)),
    },
    {
      label: 'You are owed',
      color: isDark ? '#10b981' : colors.success,
      amounts: currencyTotals.filter(total => total.owed > 0).map(total => formatCurrency(total.owed, total.currency)),
    },
  ].filter(side => side.amounts.length > 0);
  if (balanceSides.length === 0) {
    balanceSides.push({ label: 'All settled up', color: isDark ? '#10b981' : colors.success, amounts: [formatCurrency(0)] });
  }
  const summaryAccessibilityLabel = currencyTotals.length > 0
    ? balanceSides.map(side => `${side.label} ${side.amounts.join(' and ')}`).join(', ')
    : 'All settled up';

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <View style={styles.summary} accessible accessibilityRole="summary" accessibilityLabel={`Group balances: ${summaryAccessibilityLabel}`}>
          {balanceSides.map(({ label, color, amounts: [main, ...others] }) => (
            <View key={label}>
              <ThemedText style={[styles.headerLabel, { color: labelColor }]}>{label}</ThemedText>
              <ThemedText type="header" style={{ color }}>{main}</ThemedText>
              {others.map(amount => (
                <ThemedText key={amount} type="title" style={[styles.otherCurrency, { color }]}>{amount}</ThemedText>
              ))}
            </View>
          ))}
        </View>
        <View style={styles.headerButtons}>
          <InvitationsButton />
          <ThemedIconButton
            name="plus"
            size={20}
            shape='square'
            accessibilityLabel='Create Group'
            accessibilityHint="Opens the form to create a new group"
            onPress={() => router.push('/create-group')}
          />
        </View>
      </View>

      {deletedGroups.length > 0 && (
        <View style={styles.deletedSection}>
          <ThemedText type="subtitle" style={{ color: colors.text }}>Recently deleted</ThemedText>
          {deletedGroups.map(group => (
            <View key={group.id} style={[styles.deletedRow, { backgroundColor: isDark ? '#0d1321' : '#f8fafc' }]}>
              <ThemedText style={{ color: colors.text, flex: 1 }}>{group.name}</ThemedText>
              <TouchableOpacity onPress={() => restoreGroup(group)} accessibilityRole="button" accessibilityLabel={`Restore ${group.name}`}>
                <ThemedText type="defaultSemiBold" style={{ color: colors.tint }}>Restore</ThemedText>
              </TouchableOpacity>
            </View>
          ))}
        </View>
      )}

      {loading ? (
        <GroupsListSkeleton />
      ) : loadError ? (
        <AsyncErrorState
          message={loadError}
          onRetry={loadGroups}
          title="Couldn't load groups"
        />
      ) : groups.length === 0 ? (
        <Animated.View style={[
          { opacity: fadeAnim, transform: [{ translateY: slideAnim }], flex: 1 }
        ]}>
          <EmptyState
            icon="person.3"
            title="No groups yet"
            subtitle="Create a group to start splitting expenses with friends"
            buttonLabel="Create Your First Group"
            onButtonPress={() => router.push('/create-group')}
          />
        </Animated.View>
      ) : (
        <FlatList
          data={groups}
          renderItem={renderGroupItem}
          keyExtractor={(item) => item.id}
          contentContainerStyle={styles.listContent}
          showsVerticalScrollIndicator={false}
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
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 60 : 54,
    marginBottom: 16,
  },
  summary: {
    flex: 1,
    flexDirection: 'row',
    flexWrap: 'wrap',
    columnGap: 32,
    rowGap: 4,
    marginRight: 12,
  },
  headerButtons: {
    marginTop: 6,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  otherCurrency: {
    fontSize: 18,
  },
  headerLabel: {
    fontSize: 15,
    fontWeight: '500',
  },
  listContent: {
    padding: 16,
    paddingBottom: 120,
  },
  deletedSection: {
    paddingHorizontal: 16,
    gap: 8,
    marginBottom: 4,
  },
  deletedRow: {
    minHeight: 44,
    borderRadius: 12,
    paddingHorizontal: 14,
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
  },
});

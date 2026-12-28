import { useAnalytics } from '@/contexts/analytics-context';
import { useAuth } from '@/contexts/auth-context-otp';
import { useCurrency } from '@/contexts/currency-context';
import { useDebouncedQueryInvalidation } from '@/hooks/use-debounced-query-invalidation';
import { useRealtime } from '@/hooks/use-realtime';
import { useRefetchOnFocus } from '@/hooks/use-refetch-on-focus';
import { trackGroupViewed } from '@/lib/analytics/track';
import { getFetchErrorMessage } from '@/lib/fetch-error-message';
import { logGroupDetailDiagnostic } from '@/lib/group-detail-diagnostics';
import type { FriendshipStatus, GroupExpenseView } from '@/services/group-detail-read-model';
import { groupDetailService } from '@/services/group-detail-service';
import { groupPairTotalsService, toGroupScopedLine, type GroupPairTotal } from '@/services/group-pair-totals-service';
import { buildGroupSettlementOperationActivity } from '@/services/group-settlement-operation-view';
import { createReactQueryCacheAdapter } from '@/services/query-cache-adapter';
import { queryKeys } from '@/services/query-keys';
import type { Settlement, SettlementCancellation } from '@/types/database';
import { filterGroupExpenses, getSettledBadgeText, type GroupSectionTab } from '@/utils/group-detail-view';
import { withMonthHeaders } from '@/utils/activity-row-view';
import { getMemberGroupBalances } from '@/utils/group-member-balance';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { useFocusEffect } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef } from 'react';

const EMPTY_EXPENSES: GroupExpenseView[] = [];
const EMPTY_SETTLEMENTS: Settlement[] = [];
const EMPTY_CANCELLATIONS: SettlementCancellation[] = [];
const EMPTY_PAIR_TOTALS: GroupPairTotal[] = [];
const EMPTY_FRIENDSHIPS = new Map<string, FriendshipStatus>();

/**
 * Everything the group page reads: the group detail and pair-total queries,
 * balances derived from them, the activity timeline, and the realtime and
 * focus refreshes that keep both queries current.
 */
export function useGroupDetailData({ id, sectionTab, expenseSearch }: {
  id: string;
  sectionTab: GroupSectionTab;
  expenseSearch: string;
}) {
  const { user } = useAuth();
  const { currency: preferredCurrency } = useCurrency();
  const { service: analytics } = useAnalytics();
  const currentUserId = user?.id || '';
  const enabled = !!currentUserId && !!id;
  const queryClient = useQueryClient();
  const queryCache = useMemo(() => createReactQueryCacheAdapter(queryClient), [queryClient]);
  const groupDetailQueryKey = useMemo(() => queryKeys.groups.detail(currentUserId, id), [currentUserId, id]);
  const friendsHomeQueryKey = useMemo(() => queryKeys.friends.home(currentUserId), [currentUserId]);
  const pairTotalsQueryKey = useMemo(() => queryKeys.groups.pairTotals(currentUserId, id), [currentUserId, id]);

  const {
    data: groupDetail,
    error,
    isFetching,
    isLoading,
    isStale,
    refetch,
  } = useQuery({
    queryKey: groupDetailQueryKey,
    enabled,
    staleTime: 0,
    queryFn: () => groupDetailService.getDetail(currentUserId, id),
  });
  const group = groupDetail?.group ?? null;
  const expenses = groupDetail?.expenses ?? EMPTY_EXPENSES;
  const settlements = groupDetail?.settlements ?? EMPTY_SETTLEMENTS;
  const cancellations = groupDetail?.cancellations ?? EMPTY_CANCELLATIONS;
  const settlementOperations = groupDetail?.settlementOperations;
  const groupMembers = groupDetail?.members;
  const members = useMemo(() => groupMembers ?? [], [groupMembers]);
  const availableUsers = groupDetail?.availableUsers ?? [];
  const friendshipStatus = groupDetail?.friendshipStatus ?? EMPTY_FRIENDSHIPS;

  // What each pair in the group owes each other, including pairs that have
  // settled. Balances on this page use only the group part of each total.
  const {
    data: pairTotalsData,
    refetch: refetchPairTotals,
    isFetching: isFetchingPairTotals,
    isStale: isPairTotalsStale,
  } = useQuery({
    queryKey: pairTotalsQueryKey,
    enabled,
    queryFn: () => groupPairTotalsService.getByGroup(id),
  });
  const pairTotals = pairTotalsData ?? EMPTY_PAIR_TOTALS;
  // Member balances come from the server pair totals only. Until they load,
  // balances are unknown: never treat the group as settled in the meantime.
  const balancesLoaded = pairTotalsData !== undefined;
  const pairTotalsLoading = isFetchingPairTotals && pairTotals.length === 0;
  const memberBalances = useMemo(() => getMemberGroupBalances({
    pairTotals,
    memberUserIds: members.map(member => member.userId),
    preferredCurrency,
  }), [members, pairTotals, preferredCurrency]);
  const settledBadgeText = getSettledBadgeText(balancesLoaded, memberBalances);
  const linesForMember = useCallback((memberUserId: string) => pairTotals
    .filter(total => total.fromUserId === memberUserId || total.toUserId === memberUserId)
    // Group scope only: member rows must show the group component, never
    // the combined net that also counts debt outside the group.
    .map(total => ({ ...toGroupScopedLine(total) }))
    .sort((x, y) =>
      x.fromUserId.localeCompare(y.fromUserId)
      || x.toUserId.localeCompare(y.toUserId)
      || x.currency.localeCompare(y.currency),
    ), [pairTotals]);
  const namesById = useMemo(
    () => new Map(members.map(member => [member.userId, member.user?.name ?? 'Unknown'] as const)),
    [members],
  );

  const filteredExpenses = useMemo(() => filterGroupExpenses(expenses, expenseSearch), [expenseSearch, expenses]);
  const expenseItems = useMemo(
    () => filteredExpenses.map(expense => ({ type: 'expense' as const, date: expense.date, expense })),
    [filteredExpenses],
  );
  const timelineItems = useMemo(() => {
    const { operations } = buildGroupSettlementOperationActivity({
      settlements,
      cancellations,
      operations: settlementOperations,
      groupId: id,
      currentUserId,
    });
    return [
      ...expenseItems,
      ...operations.map(operation => ({ type: 'group_operation' as const, date: operation.originalDate, operation })),
    ].sort((a, b) => b.date - a.date);
  }, [cancellations, expenseItems, settlements, settlementOperations, id, currentUserId]);
  const displayItems = sectionTab === 'all' ? timelineItems : expenseItems;
  const listItems = useMemo(() => withMonthHeaders(displayItems), [displayItems]);

  // `group viewed` at most once per screen focus. Never includes route
  // parameters or the raw group ID — only the pseudonymous group key.
  // Member count is read from a ref so late-loading members cannot re-fire
  // the event within the same focus.
  const memberCountRef = useRef<number | undefined>(undefined);
  useEffect(() => {
    memberCountRef.current = members.length || undefined;
  }, [members.length]);
  useFocusEffect(
    useCallback(() => {
      if (typeof id !== 'string' || !id) return;
      trackGroupViewed(analytics, { groupId: id, memberCount: memberCountRef.current });
    }, [analytics, id]),
  );

  useEffect(() => {
    logGroupDetailDiagnostic('route', { groupId: id, currentUserId });
  }, [currentUserId, id]);

  useRefetchOnFocus({ enabled, isFetching, isStale, refetch });
  useRefetchOnFocus({
    enabled,
    isFetching: isFetchingPairTotals,
    isStale: isPairTotalsStale,
    refetch: refetchPairTotals,
  });

  // Balances come from the pair totals, so anything that moves money refreshes both.
  const invalidateGroupDetail = useDebouncedQueryInvalidation(groupDetailQueryKey, 500);
  const invalidatePairTotals = useDebouncedQueryInvalidation(pairTotalsQueryKey, 500);
  const invalidateGroupBalances = useCallback(() => {
    invalidateGroupDetail();
    invalidatePairTotals();
  }, [invalidateGroupDetail, invalidatePairTotals]);
  const groupFilter = id ? `group_id=eq.${id}` : undefined;
  useRealtime({ table: 'groups', filter: id ? `id=eq.${id}` : undefined, onChange: invalidateGroupDetail, enabled: !!id });
  useRealtime({ table: 'group_members', filter: groupFilter, onChange: invalidateGroupBalances, enabled: !!id });
  useRealtime({ table: 'expenses', filter: groupFilter, onChange: invalidateGroupBalances, enabled: !!id });
  useRealtime({ table: 'settlements', filter: groupFilter, onChange: invalidateGroupBalances, enabled: !!id });
  useRealtime({ table: 'settlement_cancellations', filter: groupFilter, onChange: invalidateGroupDetail, enabled: !!id });

  const isRefreshingCachedMissingGroup = groupDetail === null && isFetching;

  return {
    id,
    user,
    currentUserId,
    preferredCurrency,
    analytics,
    queryClient,
    queryCache,
    groupDetailQueryKey,
    friendsHomeQueryKey,
    groupDetail,
    group,
    members,
    expenses,
    settlements,
    cancellations,
    settlementOperations,
    availableUsers,
    friendshipStatus,
    pairTotals,
    pairTotalsLoading,
    balancesLoaded,
    memberBalances,
    settledBadgeText,
    linesForMember,
    namesById,
    filteredExpenses,
    timelineItems,
    listItems,
    isFetching,
    error,
    loading: (isLoading || isRefreshingCachedMissingGroup) && !group,
    loadError: error ? getFetchErrorMessage(error) : null,
    refetch,
  };
}

export type GroupDetailData = ReturnType<typeof useGroupDetailData>;

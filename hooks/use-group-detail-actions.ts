import type { GroupDetailData } from '@/hooks/use-group-detail-data';
import { useSettlementDeleteFlow } from '@/hooks/use-settlement-delete-flow';
import { trackExpenseDeleted } from '@/lib/analytics/track';
import { getExpenseDeletionInvalidationKeys } from '@/services/expense-deletion-invalidation';
import { groupDetailMutationController } from '@/services/group-detail-mutation-controller';
import { getGroupSettlementDeleteRequest } from '@/services/group-settlement-operation-view';
import { queryKeys } from '@/services/query-keys';
import type { GroupMember, User } from '@/types/database';
import { getDeleteGroupBlock, getRemoveMemberBlock, GROUP_NOT_SETTLED, type ActionBlock } from '@/utils/group-detail-view';
import { router } from 'expo-router';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Alert } from 'react-native';
import type { SwipeableMethods } from 'react-native-gesture-handler/ReanimatedSwipeable';

function showBlock(block: ActionBlock) {
  Alert.alert(block.title, block.message);
}

/**
 * The group page's actions: adding and removing members, friend requests,
 * deleting expenses, settlements and the group, and navigation to settle or
 * edit. Each confirms first and shows an alert when it fails.
 */
export function useGroupDetailActions(data: GroupDetailData) {
  const {
    id,
    user,
    currentUserId,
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
    balancesLoaded,
    memberBalances,
    namesById,
    isFetching,
    error,
    refetch,
  } = data;

  const [isAddingMember, setIsAddingMember] = useState(false);
  const [selectedUserIds, setSelectedUserIds] = useState<string[]>([]);
  const [memberModalVisible, setMemberModalVisible] = useState(false);
  const [deletingExpenseId, setDeletingExpenseId] = useState<string | null>(null);
  const [isDeletingGroup, setIsDeletingGroup] = useState(false);
  const [removingMemberId, setRemovingMemberId] = useState<string | null>(null);
  const deletingGroupRef = useRef(false);
  const expenseSwipeableRefs = useRef<Map<string, SwipeableMethods>>(new Map());
  const memberSwipeableRefs = useRef<Map<string, SwipeableMethods>>(new Map());
  const operationSwipeableRefs = useRef<Map<string, SwipeableMethods>>(new Map());
  const viewerIsAdmin = members.some(member => member.userId === currentUserId && member.role === 'admin');

  // A group deleted elsewhere (or never visible) leaves the page; our own
  // delete navigates on its own, so it is excluded.
  useEffect(() => {
    if (groupDetail === null && !isFetching && !error && !deletingGroupRef.current) {
      Alert.alert('Error', 'Group not found');
      router.back();
    }
  }, [error, groupDetail, isFetching]);

  // Ticket 04 (ADR-0001): whole-operation Delete through the shared
  // confirmation/results flow. Copy, authorized detail loading, pending,
  // reused/stale/failure, and invalidation outcomes live in the hook; the
  // mutation boundary stays settlementModule.reverse.
  const settlementDeleteFlow = useSettlementDeleteFlow({ currentUserId, analytics, groupId: id, queryClient, refetch });

  // Either participant may delete; the shared confirmation warns that linked
  // adjustments outside this group are undone too. Participant-only
  // confirmation amounts load through the authorized Friend read inside the
  // flow — never from the group-local view.
  const deleteGroupOperation = useCallback((operationId: string) => {
    const request = getGroupSettlementDeleteRequest({
      operationId,
      settlements,
      cancellations,
      operations: settlementOperations,
      groupId: id,
      currentUserId,
      namesById,
    });
    if (request) void settlementDeleteFlow.requestDelete(request);
  }, [cancellations, currentUserId, id, namesById, settlementDeleteFlow, settlementOperations, settlements]);

  async function addMembers() {
    if (isAddingMember) return;
    if (selectedUserIds.length === 0) {
      Alert.alert('Error', 'Please select at least one friend');
      return;
    }
    try {
      setIsAddingMember(true);
      if (!group || !user) throw new Error('Group context is unavailable');
      await groupDetailMutationController.addMembers({
        groupId: id,
        groupName: group.name,
        currentUser: { id: currentUserId, name: user.name },
        memberIds: selectedUserIds,
        users: availableUsers,
        groupDetailKey: groupDetailQueryKey,
        cache: queryCache,
      });
      setSelectedUserIds([]);
      setMemberModalVisible(false);
    } catch (error) {
      console.error('Error adding member:', error);
      Alert.alert('Error', 'Failed to add member');
    } finally {
      setIsAddingMember(false);
    }
  }

  async function addFriend(memberUserId: string) {
    try {
      await groupDetailMutationController.sendFriendRequest({
        currentUserId,
        friendId: memberUserId,
        groupDetailKey: groupDetailQueryKey,
        cache: queryCache,
      });
      Alert.alert('Success', 'Friend request sent');
    } catch (error) {
      console.error('Error sending friend request:', error);
      Alert.alert('Error', 'Failed to send friend request');
    }
  }

  function removeMember(member: GroupMember & { user?: User }) {
    if (removingMemberId) return;
    const block = getRemoveMemberBlock({
      memberName: member.user?.name,
      isSelf: member.userId === currentUserId,
      viewerIsAdmin,
      balancesLoaded,
      hasOpenPairs: !!memberBalances.get(member.userId)?.hasOpenPairs,
    });
    if (block) {
      showBlock(block);
      return;
    }
    Alert.alert(
      'Remove Member',
      `Are you sure you want to remove ${member.user?.name || 'this member'} from the group?`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Remove',
          style: 'destructive',
          onPress: async () => {
            try {
              setRemovingMemberId(member.userId);
              if (!group || !user) throw new Error('Group context is unavailable');
              await groupDetailMutationController.removeMember({
                groupId: id,
                groupName: group.name,
                currentUser: { id: currentUserId, name: user.name },
                member,
                groupDetailKey: groupDetailQueryKey,
                cache: queryCache,
              });
            } catch (error) {
              console.error('Error removing member:', error);
              Alert.alert('Error', 'Failed to remove member');
            } finally {
              setRemovingMemberId(null);
            }
          },
        },
      ],
    );
  }

  function deleteGroup() {
    if (isDeletingGroup || !group) return;
    const block = getDeleteGroupBlock({
      balancesLoaded,
      canDelete: groupDetailMutationController.canDeleteGroup(memberBalances),
    });
    if (block) {
      showBlock(block);
      return;
    }
    Alert.alert(
      'Delete Group',
      `Delete "${group.name}"? The group will be hidden for everyone, but its expenses and payment history will be preserved.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            deletingGroupRef.current = true;
            try {
              setIsDeletingGroup(true);
              const result = await groupDetailMutationController.deleteGroup({
                groupId: id,
                currentUserId,
                memberBalances,
                groupDetailKey: groupDetailQueryKey,
                groupListKey: queryKeys.groups.list(currentUserId),
                cache: queryCache,
              });
              if (result.status === 'blocked') {
                deletingGroupRef.current = false;
                showBlock(GROUP_NOT_SETTLED);
                return;
              }
              router.replace('/groups' as any);
            } catch (error) {
              deletingGroupRef.current = false;
              console.error('Error deleting group:', error);
              Alert.alert('Error', error instanceof Error ? error.message : 'Failed to delete group');
            } finally {
              setIsDeletingGroup(false);
            }
          },
        },
      ],
    );
  }

  function editExpense(expenseId: string) {
    expenseSwipeableRefs.current.get(expenseId)?.close();
    router.push(`/edit-expense/${expenseId}` as any);
  }

  function requestDeleteExpense(expenseId: string) {
    if (deletingExpenseId) return;
    Alert.alert(
      'Delete Expense',
      'Are you sure you want to delete this expense?',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            const expenseToDelete = expenses.find(expense => expense.id === expenseId);
            try {
              setDeletingExpenseId(expenseId);
              expenseSwipeableRefs.current.get(expenseId)?.close();
              await groupDetailMutationController.deleteExpense({
                expenseId,
                expense: expenseToDelete,
                splits: expenseToDelete?.splits ?? [],
                currentUser: { id: currentUserId, name: user?.name || 'Unknown' },
                groupName: group?.name,
                groupDetailKey: groupDetailQueryKey,
                friendsHomeKey: friendsHomeQueryKey,
                invalidationKeys: getExpenseDeletionInvalidationKeys(currentUserId, {
                  expenseId,
                  recurringRuleId: expenseToDelete?.recurringRuleId,
                  groupId: id,
                }),
                cache: queryCache,
              });
              trackExpenseDeleted(analytics, {
                groupId: expenseToDelete?.groupId ?? id,
                currency: expenseToDelete?.currency,
              });
            } catch (error) {
              console.error('Error deleting expense:', error);
              Alert.alert('Error', 'Failed to delete expense');
            } finally {
              setDeletingExpenseId(null);
            }
          },
        },
      ],
    );
  }

  return {
    viewerIsAdmin,
    isAddingMember,
    selectedUserIds,
    setSelectedUserIds,
    memberModalVisible,
    openMemberModal: () => setMemberModalVisible(true),
    closeMemberModal: () => setMemberModalVisible(false),
    deletingExpenseId,
    isDeletingGroup,
    expenseSwipeableRefs,
    memberSwipeableRefs,
    operationSwipeableRefs,
    settlementDeleteFlow,
    addMembers,
    addFriend,
    removeMember,
    deleteGroup,
    editExpense,
    requestDeleteExpense,
    deleteGroupOperation,
    openExpense: (expenseId: string) => router.push(`/expense-detail/${expenseId}` as any),
    openMember: (memberUserId: string) => router.push({
      pathname: '/friends/[id]',
      params: { id: memberUserId, returnTo: `/groups/${id}` },
    } as any),
    openStats: () => router.push(`/groups/stats/${id}` as any),
    settleUp: () => router.push(`/groups/settle/${id}`),
    // Combined lines span direct + group ledgers: settle on the friend page,
    // which owns the combined flow (group settle only covers group scope).
    settleLine: (line: { fromUserId: string; toUserId: string }) => {
      const otherId = line.fromUserId === currentUserId ? line.toUserId : line.fromUserId;
      router.push(`/friend-settle/${otherId}` as any);
    },
  };
}

export type GroupDetailActions = ReturnType<typeof useGroupDetailActions>;

import {
  AddMemberModal,
  GroupActivityHeader,
  GroupBalanceSummaryCard,
  GroupBalancesSection,
  GroupDetailHeader,
  GroupExpenseActivity,
  GroupMembersSection,
  GroupSectionTabs,
  GroupSettlementOperationActivity,
} from '@/components/groups';
import { SettlementDeleteDialogs } from '@/components/settlements/settlement-delete-dialogs';
import { ThemedText } from '@/components/themed-text';
import { AsyncErrorState } from '@/components/ui/async-error-state';
import { GroupDetailSkeleton } from '@/components/ui/skeleton';
import { useGroupDetailActions } from '@/hooks/use-group-detail-actions';
import { useGroupDetailData } from '@/hooks/use-group-detail-data';
import { useThemeColors } from '@/hooks/use-theme-colors';
import {
  canDeleteGroupOperation,
  getGroupOperationParticipants,
} from '@/services/group-settlement-operation-view';
import type { GroupExpenseView } from '@/services/group-detail-read-model';
import type { SettlementOperationProjection } from '@/services/settlement-operation-projection';
import { formatDate } from '@/utils/date';
import type { GroupSectionTab } from '@/utils/group-detail-view';
import { areMemberGroupBalancesSettled } from '@/utils/group-member-balance';
import { useLocalSearchParams } from 'expo-router';
import { useState } from 'react';
import { FlatList, StyleSheet, View } from 'react-native';

const formatShortDate = (timestamp: number) => formatDate(timestamp, 'monthDay');

export default function GroupDetailScreen() {
  const { colors, surface, activityCard } = useThemeColors();
  const { id, groupDetailTraceId } = useLocalSearchParams<{ id: string; groupDetailTraceId?: string }>();
  const [sectionTab, setSectionTab] = useState<GroupSectionTab>('all');
  const [expenseSearch, setExpenseSearch] = useState('');
  const data = useGroupDetailData({ id, traceIdParam: groupDetailTraceId, sectionTab, expenseSearch });
  const actions = useGroupDetailActions(data);
  const { group, members, memberBalances, currentUserId, preferredCurrency } = data;

  if (data.loading || data.loadError) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <GroupDetailHeader />
        {data.loading ? (
          <GroupDetailSkeleton />
        ) : (
          <AsyncErrorState message={data.loadError ?? ''} onRetry={() => data.refetch()} title="Couldn't load group" />
        )}
      </View>
    );
  }

  if (data.groupDetail === null) {
    return (
      <View style={styles.container}>
        <AsyncErrorState
          message="This group could not be found."
          onRetry={() => data.refetch()}
          title="Group not found"
        />
      </View>
    );
  }

  if (!group) return null;

  const viewerBalance = memberBalances.get(currentUserId);
  const viewerAmount = viewerBalance?.amount ?? 0;
  const groupIsSettled = data.balancesLoaded && areMemberGroupBalancesSettled(memberBalances);

  function renderExpense(item: GroupExpenseView) {
    const canEdit = item.createdBy === currentUserId || item.paidBy === currentUserId;
    return (
      <GroupExpenseActivity
        expense={item}
        currentUserId={currentUserId}
        edit={canEdit ? {
          onEdit: () => actions.editExpense(item.id),
          onDelete: () => actions.requestDeleteExpense(item.id),
          deleting: actions.deletingExpenseId === item.id,
        } : undefined}
        onOpen={() => actions.openExpense(item.id)}
        swipeableRefs={actions.expenseSwipeableRefs}
      />
    );
  }

  function renderGroupOperation(projection: SettlementOperationProjection) {
    const participants = getGroupOperationParticipants(projection, id);
    const nameOf = (userId?: string) => members.find(member => member.userId === userId)?.user?.name || 'Someone';
    const flow = actions.settlementDeleteFlow;
    return (
      <GroupSettlementOperationActivity
        projection={projection}
        groupId={id}
        currentUserId={currentUserId}
        payerName={nameOf(participants?.fromUserId)}
        payeeName={nameOf(participants?.toUserId)}
        formatDate={formatShortDate}
        canDelete={canDeleteGroupOperation(projection, id, currentUserId) && !flow.isDeletedLocally(projection.operationId)}
        isDeleting={flow.isDeletePending(projection.operationId)}
        isDeletedOverride={flow.isDeletedLocally(projection.operationId)}
        onDelete={() => actions.deleteGroupOperation(projection.operationId)}
        swipeableRefs={actions.operationSwipeableRefs}
      />
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: surface.screenBackground }]}>
      <GroupDetailHeader
        title={group.name}
        deleteAction={{ onPress: actions.deleteGroup, deleting: actions.isDeletingGroup, settled: groupIsSettled }}
      />

      <FlatList<(typeof data.listItems)[number]>
        data={data.listItems}
        keyExtractor={item => item.type === 'month'
          ? item.key
          : item.type === 'expense'
            ? `expense:${item.expense.id}`
            : `operation:${item.operation.operationId}`}
        renderItem={({ item }) => (
          <View style={styles.activityRow}>
            {item.type === 'month' ? (
              <ThemedText accessibilityRole="header" style={[styles.monthLabel, { color: activityCard.sectionLabel }]}>
                {item.label}
              </ThemedText>
            ) : item.type === 'expense' ? renderExpense(item.expense) : renderGroupOperation(item.operation)}
          </View>
        )}
        style={styles.content}
        contentContainerStyle={styles.scrollContent}
        showsVerticalScrollIndicator={false}
        ListHeaderComponent={<>
          <GroupBalanceSummaryCard
            groupName={group.name}
            memberCount={members.length}
            balance={viewerAmount}
            currency={viewerBalance?.currency ?? preferredCurrency}
            canSettle={!groupIsSettled && viewerAmount !== 0}
            onSettleUp={actions.settleUp}
          />

          <GroupSectionTabs selected={sectionTab} onSelect={setSectionTab} onOpenStats={actions.openStats} />

          {sectionTab === 'all' && (
            <GroupMembersSection
              groupName={group.name}
              members={members}
              currentUserId={currentUserId}
              viewerIsAdmin={actions.viewerIsAdmin}
              preferredCurrency={preferredCurrency}
              pairTotals={data.pairTotals}
              pairTotalsLoading={data.pairTotalsLoading}
              friendshipStatus={data.friendshipStatus}
              swipeableRefs={actions.memberSwipeableRefs}
              onAddMember={actions.openMemberModal}
              onRemoveMember={actions.removeMember}
              onAddFriend={actions.addFriend}
              onOpenMember={actions.openMember}
            />
          )}

          {sectionTab === 'balances' && (
            <GroupBalancesSection
              members={members}
              currentUserId={currentUserId}
              preferredCurrency={preferredCurrency}
              memberBalances={memberBalances}
              settledBadgeText={data.settledBadgeText}
              linesForMember={data.linesForMember}
              namesById={data.namesById}
              onSettleLine={actions.settleLine}
            />
          )}

          <GroupActivityHeader
            groupName={group.name}
            tab={sectionTab}
            timelineCount={data.timelineItems.length}
            expenseCount={data.expenses.length}
            filteredCount={data.filteredExpenses.length}
            search={expenseSearch}
            onSearchChange={setExpenseSearch}
          />
        </>}
      />

      <AddMemberModal
        visible={actions.memberModalVisible}
        onClose={actions.closeMemberModal}
        availableUsers={data.availableUsers}
        selectedUserIds={actions.selectedUserIds}
        setSelectedUserIds={actions.setSelectedUserIds}
        onSubmit={actions.addMembers}
        submitting={actions.isAddingMember}
      />

      <SettlementDeleteDialogs flow={actions.settlementDeleteFlow} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  content: {
    flex: 1,
  },
  scrollContent: {
    paddingBottom: 102,
  },
  activityRow: {
    paddingHorizontal: 16,
  },
  monthLabel: {
    paddingTop: 4,
    paddingBottom: 8,
    paddingHorizontal: 4,
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
  },
});

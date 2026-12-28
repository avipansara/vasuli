export const queryKeys = {
  friends: {
    home: (userId: string) => ['friends', 'home', userId] as const,
    detailScope: (userId: string) => ['friends', 'detail', userId] as const,
    detail: (userId: string, friendId: string) => ['friends', 'detail', userId, friendId] as const,
  },
  groups: {
    list: (userId: string) => ['groups', 'list', userId] as const,
    detailScope: (userId: string) => ['groups', 'detail', userId] as const,
    /** The bare group row. `detail` holds the whole group page, so the two can't share a key. */
    record: (userId: string, groupId: string) => ['groups', 'record', userId, groupId] as const,
    pairTotalsScope: (userId: string) => ['groups', 'pair-totals', userId] as const,
    detail: (userId: string, groupId: string) => ['groups', 'detail', userId, groupId] as const,
    pairTotals: (userId: string, groupId: string) => ['groups', 'pair-totals', userId, groupId] as const,
  },
  expenses: {
    list: (userId: string) => ['expenses', 'list', userId] as const,
    /** Under `list` so every expense change that refreshes the list also refreshes these suggestions. */
    recentTargets: (userId: string) => ['expenses', 'list', userId, 'recent-targets'] as const,
    detail: (expenseId: string) => ['expenses', 'detail', expenseId] as const,
    detailScope: () => ['expenses', 'detail'] as const,
    formGroups: (userId: string) => ['expenses', 'form-groups', userId] as const,
    formFriends: (userId: string) => ['expenses', 'form-friends', userId] as const,
    formMembers: (groupId: string) => ['expenses', 'form-members', groupId] as const,
    editForm: (userId: string, expenseId: string) => ['expenses', 'edit-form', userId, expenseId] as const,
  },
  activity: {
    list: (userId: string, search = '') => ['activity', 'list', userId, search] as const,
    listScope: (userId: string) => ['activity', 'list', userId] as const,
  },
  recurringExpenses: {
    list: (userId: string) => ['recurring-expenses', 'list', userId] as const,
    detailScope: (userId: string) => ['recurring-expenses', 'detail', userId] as const,
    detail: (userId: string, ruleId: string) => ['recurring-expenses', 'detail', userId, ruleId] as const,
    occurrencesScope: (userId: string) => ['recurring-expenses', 'occurrences', userId] as const,
    occurrences: (userId: string, ruleId: string) => ['recurring-expenses', 'occurrences', userId, ruleId] as const,
  },
  invitations: {
    received: (userId: string, email: string) => ['invitations', 'received', userId, email] as const,
    sent: (userId: string) => ['invitations', 'sent', userId] as const,
    friendRequests: (userId: string) => ['invitations', 'friend-requests', userId] as const,
    sentRequests: (userId: string) => ['invitations', 'sent-requests', userId] as const,
    pendingCount: (userId: string, email: string) => ['invitations', 'pending-count', userId, email] as const,
    myInviteCode: (userId: string) => ['invitations', 'my-invite-code', userId] as const,
  },
  settlements: {
    detail: (settlementId: string) => ['settlements', 'detail', settlementId] as const,
  },
  users: {
    byIds: (userIds: readonly string[]) => ['users', 'by-ids', userIds.join(',')] as const,
  },
};

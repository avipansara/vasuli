import { describe, expect, it } from 'vitest';

import { buildPushRequests, PUSH_MAX_RECIPIENTS } from './push-request';

const notification = { type: 'expense_deleted', title: 'Expense Deleted', body: 'Sam deleted "Dinner"', data: { expenseId: 'e1', groupId: 'g1' } };

describe('buildPushRequests', () => {
  it('names recipients by user id, never by token', () => {
    expect(buildPushRequests([' user-1 ', 'user-1', '', 'user-2'], notification)).toEqual([{
      recipientUserIds: ['user-1', 'user-2'],
      type: 'expense_deleted',
      title: 'Expense Deleted',
      body: 'Sam deleted "Dinner"',
      data: { expenseId: 'e1', groupId: 'g1' },
    }]);
  });

  it('sends nothing without recipients', () => {
    expect(buildPushRequests([], notification)).toEqual([]);
  });

  it('splits large recipient lists into requests the server accepts', () => {
    const ids = Array.from({ length: PUSH_MAX_RECIPIENTS + 3 }, (_, index) => `user-${index}`);
    expect(buildPushRequests(ids, notification).map((request) => request.recipientUserIds.length)).toEqual([PUSH_MAX_RECIPIENTS, 3]);
  });

  it('keeps only routing fields when descriptive data is too large', () => {
    const [request] = buildPushRequests(['user-1'], {
      ...notification,
      data: { expenseId: 'e1', groupId: 'g1', expenseName: '🍕'.repeat(400), groupName: undefined },
    });
    expect(request.data).toEqual({ expenseId: 'e1', groupId: 'g1' });
  });
});

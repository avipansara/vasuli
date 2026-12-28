import { expect, it, vi } from 'vitest';
import type { RecurringExpenseRule, RecurringExpenseRuleInput } from '@/types/database';
import { createRecurringExpenseService } from '@/services/recurring-expense-service';
import { canManageRecurringRule } from '@/utils/recurring-management';

vi.mock('@/services/auth-profile-service', () => ({
  linkAuthUserToProfile: vi.fn(async () => ({ user: { id: 'owner-1' }, created: false })),
}));

const input: RecurringExpenseRuleInput = {
  scopeType: 'group',
  groupId: 'group-1',
  description: 'Rent updated',
  amount: 1300,
  currency: 'USD',
  paidBy: 'owner-1',
  splitMethod: 'equal',
  splitType: 'equal',
  cadence: 'monthly',
  anchorDay: 1,
  timeZone: 'America/New_York',
  firstDueOn: '2026-01-01',
  participants: [{ userId: 'owner-1', shareAmount: 650 }, { userId: 'friend-1', shareAmount: 650 }],
};

it('restricts management permissions to rule owner and enforces read-only for participants', () => {
  const ownedRule = { ownerId: 'owner-1' } as RecurringExpenseRule;
  const sharedRule = { ownerId: undefined } as RecurringExpenseRule;

  expect(canManageRecurringRule(ownedRule, 'owner-1')).toBe(true);
  expect(canManageRecurringRule(ownedRule, 'friend-1')).toBe(false);
  expect(canManageRecurringRule(sharedRule, 'owner-1')).toBe(false);
});

it('sends edit, pause, and resume to their own RPCs', async () => {
  const rpc = vi.fn(async () => ({
    data: { rule_id: 'rule-1', applies_from: '2026-03-01', status: 'active' },
    error: null,
  }));
  const auth = { getSession: vi.fn(async () => ({
    data: { session: { user: { id: 'auth-owner', email: 'owner@example.com', user_metadata: {} } } },
    error: null,
  })) };
  const service = createRecurringExpenseService(
    { rpc, auth } as unknown as Parameters<typeof createRecurringExpenseService>[0],
  );

  expect(await service.edit('owner-1', 'rule-1', input)).toMatchObject({ ruleId: 'rule-1', appliesFrom: '2026-03-01' });
  await service.pause('owner-1', 'rule-1');
  await service.resume('owner-1', 'rule-1');

  expect(rpc.mock.calls).toEqual([
    ['edit_recurring_expense_rule', {
      p_rule_id: 'rule-1',
      p_rule: expect.objectContaining({ description: 'Rent updated', amount: 1300, group_id: 'group-1' }),
      p_participants: [
        { user_id: 'owner-1', share_amount: 650, percentage: null },
        { user_id: 'friend-1', share_amount: 650, percentage: null },
      ],
    }],
    ['pause_recurring_expense_rule', { p_rule_id: 'rule-1' }],
    ['resume_recurring_expense_rule', { p_rule_id: 'rule-1' }],
  ]);
});

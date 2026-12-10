import { describe, expect, it, vi } from 'vitest';
import type { RecurringExpenseRule, RecurringExpenseRuleInput } from '@/types/database';
import { createRecurringExpenseService } from '@/services/recurring-expense-service';
import { canManageRecurringRule } from '@/utils/recurring-management';

vi.mock('@/services/auth-profile-service', () => ({
  linkAuthUserToProfile: vi.fn(async () => ({ user: { id: 'owner-1' }, created: false })),
}));

function makeRule(overrides: Partial<RecurringExpenseRule> = {}): RecurringExpenseRule {
  return {
    id: 'rule-1',
    ownerId: 'owner-1',
    scopeType: 'group',
    groupId: 'group-1',
    description: 'Rent',
    amount: 1200,
    currency: 'USD',
    paidBy: 'owner-1',
    splitMethod: 'equal',
    splitType: 'equal',
    cadence: 'monthly',
    anchorDay: 1,
    timeZone: 'America/New_York',
    firstDueOn: '2026-01-01',
    nextDueOn: '2026-02-01',
    status: 'active',
    createdAt: 1700000000000,
    updatedAt: 1700000000000,
    participants: [
      { userId: 'owner-1', shareAmount: 600 },
      { userId: 'friend-1', shareAmount: 600 },
    ],
    ...overrides,
  };
}

describe('recurring management flow', () => {

  it('restricts management permissions to rule owner and enforces read-only for participants', () => {
    const ownedRule = makeRule({ ownerId: 'owner-1' });
    const sharedRule = makeRule({ ownerId: undefined });

    expect(canManageRecurringRule(ownedRule, 'owner-1')).toBe(true);
    expect(canManageRecurringRule(ownedRule, 'friend-1')).toBe(false);
    expect(canManageRecurringRule(sharedRule, 'owner-1')).toBe(false);
  });

  it('calls edit command and returns first unposted date in result', async () => {
    const rpc = vi.fn(async () => ({
      data: {
        rule_id: 'rule-1',
        applies_from: '2026-03-01',
        status: 'active',
        material_change: true,
      },
      error: null,
    }));
    const auth = { getSession: vi.fn(async () => ({
      data: { session: { user: { id: 'auth-owner', email: 'owner@example.com', user_metadata: {} } } },
      error: null,
    })) };
    const client = { rpc, auth } as unknown as Parameters<typeof createRecurringExpenseService>[0];

    const service = createRecurringExpenseService(client);
    const updatedInput: RecurringExpenseRuleInput = {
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

    const result = await service.edit('owner-1', 'rule-1', updatedInput);
    expect(result.ruleId).toBe('rule-1');
    expect(result.appliesFrom).toBe('2026-03-01');
    expect(result.materialChange).toBe(true);
  });

  it('calls pause and resume commands correctly', async () => {
    const rpc = vi.fn()
      .mockResolvedValueOnce({
        data: { rule_id: 'rule-1', status: 'paused', next_due_on: '2026-02-01' },
        error: null,
      })
      .mockResolvedValueOnce({
        data: { rule_id: 'rule-1', status: 'active', next_due_on: '2026-03-01' },
        error: null,
      });

    const auth = { getSession: vi.fn(async () => ({
      data: { session: { user: { id: 'auth-owner', email: 'owner@example.com', user_metadata: {} } } },
      error: null,
    })) };
    const client = { rpc, auth } as unknown as Parameters<typeof createRecurringExpenseService>[0];

    const service = createRecurringExpenseService(client);
    const pauseResult = await service.pause('owner-1', 'rule-1');
    expect(pauseResult.status).toBe('paused');

    const resumeResult = await service.resume('owner-1', 'rule-1');
    expect(resumeResult.status).toBe('active');
    expect(resumeResult.nextDueOn).toBe('2026-03-01');
  });
});

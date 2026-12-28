// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { GroupSettlementOperationActivity } from './group-settlement-operation-activity';
import { ThemeProvider } from '@/contexts/theme-context';
import type { SettlementOperationProjection } from '@/services/settlement-operation-projection';

vi.mock('react-native', () => import('@/components/test-mocks/react-native'));
vi.mock('react-native-gesture-handler/ReanimatedSwipeable', () => import('@/components/test-mocks/reanimated-swipeable'));
vi.mock('react-native-reanimated', () => import('@/components/test-mocks/react-native-reanimated'));

vi.mock('@/components/ui/icon-symbol', () => ({
  IconSymbol: () => null,
}));

const t0 = Date.parse('2026-08-20T12:00:00.000Z');
const DAY = 86_400_000;
const groupId = 'group-1';
const currentUserId = 'user-you';

function projection(overrides: Partial<SettlementOperationProjection> & { operationId: string }): SettlementOperationProjection {
  return {
    status: 'committed',
    isDeleted: false,
    originalDate: t0,
    currency: 'USD',
    fromUserId: 'user-avee',
    toUserId: currentUserId,
    originalCashAmount: 10,
    hasKnownPayment: true,
    isZeroPayment: false,
    allocations: [{
      id: 's-pay',
      operationId: overrides.operationId,
      groupId,
      fromUserId: 'user-avee',
      toUserId: currentUserId,
      amount: 10,
      currency: 'USD',
      date: t0,
      createdAt: t0,
    }],
    cancellations: [],
    reversalSettlements: [],
    reversalCancellations: [],
    ...overrides,
  };
}

const themeProps = {
  groupId,
  currentUserId,
  payerName: 'Avee Lopez',
  payeeName: 'You',
  formatDate: () => 'Aug 20, 2026',
  swipeableRefs: { current: new Map() },
};

function renderActivity(
  operationProjection: SettlementOperationProjection,
  extra: Partial<React.ComponentProps<typeof GroupSettlementOperationActivity>> = {},
) {
  render(
    <ThemeProvider>
      <GroupSettlementOperationActivity
        projection={operationProjection}
        canDelete
        onDelete={() => undefined}
        {...themeProps}
        {...extra}
      />
    </ThemeProvider>,
  );
}

describe('GroupSettlementOperationActivity', () => {
  afterEach(() => {
    cleanup();
  });

  it('keeps this-group history only when another scope also changed', () => {
    renderActivity(
      projection({
        operationId: 'op-mixed',
        allocations: [{
          id: 's-local',
          operationId: 'op-mixed',
          groupId,
          fromUserId: 'user-avee',
          toUserId: currentUserId,
          amount: 10,
          currency: 'USD',
          date: t0,
          createdAt: t0,
        }],
        cancellations: [
          { id: 'c-local', operationId: 'op-mixed', groupId, amount: 8, currency: 'USD', createdAt: t0 },
          { id: 'c-elsewhere', operationId: 'op-mixed', groupId: 'group-2', amount: 5, currency: 'USD', createdAt: t0 },
        ],
      }),
    );

    fireEvent.click(screen.getByTestId('group-balance-details-toggle-op-mixed'));
    expect(screen.getByText('$8.00')).toBeTruthy();
    expect(screen.queryByText('$5.00')).toBeNull();
  });

  it('lists this group cleared balance with no paid wording and no other-group amounts', () => {
    renderActivity(
      projection({
        operationId: 'op-cancelled',
        fromUserId: undefined,
        toUserId: undefined,
        originalCashAmount: 0,
        hasKnownPayment: false,
        isZeroPayment: false,
        allocations: [],
        cancellations: [
          { id: 'c-local', operationId: 'op-cancelled', groupId, amount: 8, currency: 'USD', createdAt: t0 },
          { id: 'c-elsewhere', operationId: 'op-cancelled', groupId: 'group-2', amount: 5, currency: 'USD', createdAt: t0 },
        ],
      }),
    );

    expect(screen.getByText('Group balance cleared')).toBeTruthy();
    expect(screen.queryByText(/paid/)).toBeNull();
    fireEvent.click(screen.getByTestId('group-balance-details-toggle-op-cancelled'));
    expect(screen.getByText('Balance cleared')).toBeTruthy();
    expect(screen.getByText('$8.00')).toBeTruthy();
    expect(screen.queryByText('$5.00')).toBeNull();
    expect(screen.getByText('No additional payment')).toBeTruthy();
  });

  it('reads a plain group payment with swipe-only Delete and no transfer vocabulary', () => {
    const onDelete = vi.fn();
    renderActivity(projection({ operationId: 'op-plain' }), { onDelete });

    expect(screen.getByTestId('group-settlement-operation-op-plain')).toBeTruthy();
    expect(screen.getByText('Avee paid you')).toBeTruthy();
    expect(screen.queryByText(/ledger|offset|friendship balance|moved to|moved from/i)).toBeNull();
    // Payment-only has no expandable details — Delete is swipe-only.
    expect(screen.queryByTestId('group-balance-details-toggle-op-plain')).toBeNull();
    fireEvent.click(screen.getByTestId('delete-group-settlement-operation-op-plain'));
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('keeps a deleted payment in place with no Delete', () => {
    renderActivity(
      projection({
        operationId: 'op-gone-plain',
        status: 'reversed',
        isDeleted: true,
        reversedAt: t0 + DAY,
      }),
      { canDelete: false },
    );

    expect(screen.getByText('Payment removed')).toBeTruthy();
    expect(screen.queryByText('Deleted')).toBeNull();
    expect(screen.queryByTestId('delete-group-settlement-operation-op-gone-plain')).toBeNull();
  });
});

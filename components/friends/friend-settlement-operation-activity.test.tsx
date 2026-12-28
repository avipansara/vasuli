// @vitest-environment happy-dom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { FriendSettlementOperationActivity } from './friend-settlement-operation-activity';
import { ThemeProvider } from '@/contexts/theme-context';
import type { FriendSettlementOperationItem } from '@/services/friend-detail-service';
import type { SettlementOperationProjection } from '@/services/settlement-operation-projection';

vi.mock('react-native', () => import('@/components/test-mocks/react-native'));
vi.mock('react-native-gesture-handler/ReanimatedSwipeable', () => import('@/components/test-mocks/reanimated-swipeable'));
vi.mock('react-native-reanimated', () => import('@/components/test-mocks/react-native-reanimated'));

vi.mock('@/components/ui/icon-symbol', () => ({
  IconSymbol: () => null,
}));

const t0 = Date.parse('2026-08-20T12:00:00.000Z');
const DAY = 86_400_000;

function projection(overrides: Partial<SettlementOperationProjection> & { operationId: string }): SettlementOperationProjection {
  return {
    status: 'committed',
    isDeleted: false,
    originalDate: t0,
    currency: 'USD',
    fromUserId: 'user-avee',
    toUserId: 'user-you',
    originalCashAmount: 7,
    hasKnownPayment: true,
    isZeroPayment: false,
    allocations: [],
    cancellations: [],
    reversalSettlements: [],
    reversalCancellations: [],
    ...overrides,
  };
}

function item(overrides: Partial<FriendSettlementOperationItem> & { operationId: string }): FriendSettlementOperationItem {
  const { operationId, ...rest } = overrides;
  return {
    id: `operation:${operationId}`,
    type: 'settlement_operation',
    date: t0,
    operationId,
    direction: 'friend_paid_you',
    projection: projection({ operationId }),
    ...rest,
  };
}

const themeProps = {
  friendName: 'Avee Lopez',
  formatDate: () => 'Aug 20, 2026',
  swipeableRefs: { current: new Map() },
};

function renderActivity(
  operationItem: FriendSettlementOperationItem,
  extra: Partial<React.ComponentProps<typeof FriendSettlementOperationActivity>> = {},
) {
  render(
    <ThemeProvider>
      <FriendSettlementOperationActivity
        item={operationItem}
        canDelete
        onDelete={() => undefined}
        {...themeProps}
        {...extra}
      />
    </ThemeProvider>,
  );
}

describe('FriendSettlementOperationActivity', () => {
  afterEach(() => {
    cleanup();
  });

  it('lists cleared balances with the actual cash headline and no extra payment row', () => {
    const onOpenGroup = vi.fn();
    renderActivity(
      item({
        operationId: 'op-full',
        projection: projection({
          operationId: 'op-full',
          originalCashAmount: 12,
          cancellations: [
            { id: 'c-1', operationId: 'op-full', groupId: 'group-1', amount: 10, currency: 'USD', createdAt: t0 },
            { id: 'c-2', operationId: 'op-full', groupId: 'group-2', amount: 3, currency: 'USD', createdAt: t0 },
          ],
        }),
        groupNames: { 'group-1': 'Trip', 'group-2': 'Roommates' },
      }),
      { onOpenGroup },
    );

    // Headline shows the actual cash only, once.
    expect(screen.getByText('Avee paid you')).toBeTruthy();
    expect(screen.getByText('Payment · balances also cleared')).toBeTruthy();
    expect(screen.getByText('+$12.00')).toBeTruthy();
    expect(screen.queryByText('Balance cleared')).toBeNull();
    fireEvent.click(screen.getByTestId('friend-balance-details-toggle-op-full'));
    // Details list naming each cleared scope, never an extra payment row.
    expect(screen.getAllByText('Balance cleared')).toHaveLength(2);
    expect(screen.getByText('Trip')).toBeTruthy();
    expect(screen.getByText('Roommates')).toBeTruthy();
    expect(screen.getByText('$10.00')).toBeTruthy();
    expect(screen.getByText('$3.00')).toBeTruthy();
    expect(screen.getAllByText('No additional payment')).toHaveLength(2);
    expect(screen.queryByText(/ledger|transfer|revers/i)).toBeNull();
    fireEvent.click(screen.getByText('Trip'));
    expect(onOpenGroup).toHaveBeenCalledWith('group-1');
  });

  it('reads a plain payment with swipe-only Delete and no transfer vocabulary', () => {
    const onDelete = vi.fn();
    renderActivity(item({ operationId: 'op-plain' }), { onDelete });

    expect(screen.getByTestId('friend-settlement-operation-op-plain')).toBeTruthy();
    expect(screen.getByText('Avee paid you')).toBeTruthy();
    expect(screen.queryByText(/ledger|offset|friendship balance|moved to|moved from/i)).toBeNull();
    // Payment-only has no expandable details — Delete lives only in swipe.
    expect(screen.queryByTestId('friend-balance-details-toggle-op-plain')).toBeNull();
    const button = screen.getByTestId('delete-settlement-operation-op-plain');
    expect(button.getAttribute('aria-label')).toBe('Delete settlement, $7.00, Avee Lopez');
    fireEvent.click(button);
    expect(onDelete).toHaveBeenCalledTimes(1);
  });

  it('announces balance-clearing deletion distinctly', () => {
    renderActivity(
      item({
        operationId: 'op-clear-del',
        direction: undefined,
        projection: projection({
          operationId: 'op-clear-del',
          fromUserId: undefined,
          toUserId: undefined,
          originalCashAmount: 0,
          hasKnownPayment: false,
          isZeroPayment: true,
        }),
      }),
    );

    expect(
      screen.getByTestId('delete-settlement-operation-op-clear-del').getAttribute('aria-label'),
    ).toBe('Delete balance clearing with Avee Lopez');
  });

  it('keeps a deleted balance clearing as a clearing with deletion date and no Delete', () => {
    renderActivity(
      item({
        operationId: 'op-zero-gone',
        direction: undefined,
        projection: projection({
          operationId: 'op-zero-gone',
          status: 'reversed',
          isDeleted: true,
          reversedAt: t0 + DAY,
          fromUserId: undefined,
          toUserId: undefined,
          originalCashAmount: 0,
          hasKnownPayment: false,
          isZeroPayment: true,
        }),
      }),
      { canDelete: true },
    );

    expect(screen.getByText('Balances cleared with Avee')).toBeTruthy();
    expect(screen.getByText('Clearing removed')).toBeTruthy();
    expect(screen.queryByText('Deleted')).toBeNull();
    expect(screen.queryByTestId('delete-settlement-operation-op-zero-gone')).toBeNull();
    fireEvent.click(screen.getByTestId('friend-balance-details-toggle-op-zero-gone'));
    expect(screen.getByText(/Deleted on/)).toBeTruthy();
  });
});

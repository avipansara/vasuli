// @vitest-environment happy-dom
import { cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ThemeProvider } from '@/contexts/theme-context';
import { FriendCard } from './friend-card';

vi.mock('react-native', async () => {
  const React = await import('react');
  const View = ({ children, style: _style, ...props }: { children?: React.ReactNode; style?: unknown }) =>
    React.createElement('div', props, children);
  const Text = ({ children, style: _style, ...props }: { children?: React.ReactNode; style?: unknown }) =>
    React.createElement('span', props, children);
  const TouchableOpacity = ({
    children,
    onPress,
    style: _style,
    activeOpacity: _activeOpacity,
    ...props
  }: {
    children?: React.ReactNode;
    onPress?: () => void;
    style?: unknown;
    activeOpacity?: number;
  }) => React.createElement('button', { type: 'button', ...props, onClick: () => onPress?.() }, children);
  const Animated = {
    View,
  };
  const rn = {
    Animated,
    StyleSheet: {
      create: (styles: Record<string, unknown>) => styles,
    },
    TouchableOpacity,
    View,
    Text,
    Appearance: {
      setColorScheme: vi.fn(),
    },
    useColorScheme: () => 'light' as const,
    Platform: {
      OS: 'web',
      select: (spec: { web?: unknown; default?: unknown; ios?: unknown; android?: unknown }) =>
        spec.web ?? spec.default ?? spec.ios ?? spec.android,
    },
  };
  return { ...rn, default: rn };
});

vi.mock('react-native-gesture-handler/ReanimatedSwipeable', async () => {
  const React = await import('react');
  return {
    default: ({ children }: { children?: React.ReactNode }) => React.createElement('div', null, children),
  };
});

vi.mock('react-native-reanimated', async () => {
  const React = await import('react');
  return {
    __esModule: true,
    default: { View: ({ children }: { children?: React.ReactNode }) => React.createElement('div', null, children) },
    useAnimatedStyle: () => ({}),
  };
});

vi.mock('@/components/ui/icon-symbol', () => ({
  IconSymbol: () => null,
}));

const baseFriend = {
  id: 'friend-1',
  name: 'Test Friend',
  email: 'friend@example.com',
  createdAt: 1,
  isActive: true,
  recentExpenses: [],
};

const breakdown = {
  directBalance: -80.34,
  directCurrency: 'USD',
  groupBalances: [{
    groupId: 'group-1',
    groupName: 'Test Group',
    currency: 'USD',
    amount: 96.77,
    direction: 'you_are_owed' as const,
  }],
  activity: [],
  totalsByCurrency: [{
    currency: 'USD',
    amount: 16.43,
    direction: 'you_are_owed' as const,
  }],
  settleableTotal: {
    currency: 'USD',
    amount: 16.43,
    direction: 'you_are_owed' as const,
  },
};

function renderFriendCard(balance: number) {
  render(
    <ThemeProvider>
      <FriendCard friend={{ ...baseFriend, balance }} />
    </ThemeProvider>,
  );
}

describe('FriendCard', () => {
  afterEach(() => {
    cleanup();
  });

  it('treats sub-cent balances as settled instead of showing a $0.00 debt', () => {
    renderFriendCard(-0.004);

    expect(screen.getByText('settled up ✓')).toBeTruthy();
    expect(screen.queryByText('you owe')).toBeNull();
    expect(screen.queryByText('$0.00')).toBeNull();
  });

  it('shows group and non-group balance breakdowns instead of recent expenses', () => {
    render(
      <ThemeProvider>
        <FriendCard
          friend={{
            ...baseFriend,
            balance: 16.43,
            recentExpenses: [{
              id: 'expense-1',
              groupId: undefined,
              description: 'Recent fixture expense',
              amount: 80.34,
              currency: 'USD',
              paidBy: 'friend-1',
              date: 1,
              createdAt: 1,
              updatedAt: 1,
            }],
            relationship: breakdown,
          }}
        />
      </ThemeProvider>,
    );

    expect(screen.getAllByText((_, element) => element?.textContent === 'Test Friend owes you $96.77 in “Test Group”').length).toBeGreaterThan(0);
    expect(screen.getAllByText((_, element) => element?.textContent === 'You owe Test Friend $80.34 in non-group expenses').length).toBeGreaterThan(0);
    expect(screen.queryByText('Recent fixture expense')).toBeNull();
  });

  it('shows a balance in its own currency, not the preferred one', () => {
    render(
      <ThemeProvider>
        <FriendCard
          friend={{
            ...baseFriend,
            balance: 500,
            relationship: {
              directBalance: 500,
              directCurrency: 'INR',
              directBalances: [{ currency: 'INR', amount: 500 }],
              groupBalances: [],
              activity: [],
              totalsByCurrency: [{ currency: 'INR', amount: 500, direction: 'you_are_owed' }],
              settleableTotal: { currency: 'INR', amount: 500, direction: 'you_are_owed' },
            },
          }}
        />
      </ThemeProvider>,
    );

    expect(screen.getAllByText('₹500.00').length).toBeGreaterThan(0);
    expect(screen.queryByText('$500.00')).toBeNull();
  });

  it('lists each currency instead of adding them together', () => {
    render(
      <ThemeProvider>
        <FriendCard
          friend={{
            ...baseFriend,
            balance: -25,
            relationship: {
              directBalance: 0,
              directBalances: [
                { currency: 'GBP', amount: -20 },
                { currency: 'USD', amount: -8 },
              ],
              groupBalances: [{
                groupId: 'group-1',
                groupName: 'Trip',
                currency: 'GBP',
                amount: -5,
                direction: 'you_owe',
              }],
              activity: [],
              totalsByCurrency: [
                { currency: 'GBP', amount: -25, direction: 'you_owe' },
                { currency: 'USD', amount: -8, direction: 'you_owe' },
              ],
              settleableTotal: { currency: 'GBP', amount: -25, direction: 'you_owe' },
            },
          }}
        />
      </ThemeProvider>,
    );

    expect(screen.getByText('2 currencies')).toBeTruthy();
    expect(screen.getAllByText((_, element) => element?.textContent === 'You owe Test Friend £20.00 in non-group expenses').length).toBeGreaterThan(0);
    expect(screen.getAllByText((_, element) => element?.textContent === 'You owe Test Friend $8.00 in non-group expenses').length).toBeGreaterThan(0);
    expect(screen.getAllByText((_, element) => element?.textContent === 'You owe Test Friend £5.00 in “Trip”').length).toBeGreaterThan(0);
  });
});

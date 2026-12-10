// @vitest-environment happy-dom
import { act, renderHook, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { useNotificationPreference } from '@/hooks/use-notification-preference';

const mocks = vi.hoisted(() => ({
  user: { id: 'user-1', pushToken: null as string | null },
  refreshUser: vi.fn(async () => undefined),
  getNotificationPreference: vi.fn(async (): Promise<boolean | null> => null),
  setNotificationPreference: vi.fn(async () => undefined),
  registerForPushNotificationsAsync: vi.fn(async (): Promise<string | null> => 'token'),
  isBlockedBySystem: vi.fn(async () => false),
  updatePushToken: vi.fn(async () => undefined),
}));

vi.mock('react-native', () => ({ AppState: { addEventListener: () => ({ remove: () => undefined }) } }));
vi.mock('@/contexts/auth-context-otp', () => ({ useAuth: () => ({ user: mocks.user, refreshUser: mocks.refreshUser }) }));
vi.mock('@/services/notification-service', () => ({
  notificationService: {
    getNotificationPreference: mocks.getNotificationPreference,
    setNotificationPreference: mocks.setNotificationPreference,
    registerForPushNotificationsAsync: mocks.registerForPushNotificationsAsync,
    isBlockedBySystem: mocks.isBlockedBySystem,
  },
}));
vi.mock('@/services/user-service', () => ({ userService: { updatePushToken: mocks.updatePushToken } }));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.registerForPushNotificationsAsync.mockResolvedValue('token');
  mocks.isBlockedBySystem.mockResolvedValue(false);
});

describe('useNotificationPreference', () => {
  it('registers the push token when turned on', async () => {
    const { result } = renderHook(() => useNotificationPreference());
    let outcome: string | undefined;
    await act(async () => { outcome = await result.current.setEnabled(true); });
    expect(outcome).toBe('enabled');
    expect(mocks.updatePushToken).toHaveBeenCalledWith('user-1', 'token');
    expect(result.current.enabled).toBe(true);
  });

  it('reports a system block and stays off when permission is denied', async () => {
    mocks.registerForPushNotificationsAsync.mockResolvedValue(null);
    mocks.isBlockedBySystem.mockResolvedValue(true);
    const { result } = renderHook(() => useNotificationPreference());
    let outcome: string | undefined;
    await act(async () => { outcome = await result.current.setEnabled(true); });
    expect(outcome).toBe('blocked');
    expect(result.current.enabled).toBe(false);
    expect(result.current.blockedBySystem).toBe(true);
    expect(mocks.updatePushToken).not.toHaveBeenCalled();
  });

  it('clears the push token when turned off', async () => {
    mocks.getNotificationPreference.mockResolvedValue(true);
    const { result } = renderHook(() => useNotificationPreference());
    await waitFor(() => expect(result.current.enabled).toBe(true));
    await act(async () => { await result.current.setEnabled(false); });
    expect(mocks.updatePushToken).toHaveBeenCalledWith('user-1', null);
    expect(result.current.enabled).toBe(false);
  });

  it('restores the switch when saving fails', async () => {
    mocks.updatePushToken.mockRejectedValueOnce(new Error('offline'));
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    const { result } = renderHook(() => useNotificationPreference());
    let outcome: string | undefined;
    await act(async () => { outcome = await result.current.setEnabled(true); });
    expect(outcome).toBe('failed');
    expect(result.current.enabled).toBe(false);
  });
});

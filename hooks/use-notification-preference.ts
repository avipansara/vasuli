import { useAuth } from '@/contexts/auth-context-otp';
import { notificationService } from '@/services/notification-service';
import { userService } from '@/services/user-service';
import { useCallback, useEffect, useState } from 'react';
import { AppState } from 'react-native';

export type NotificationToggleResult = 'enabled' | 'disabled' | 'blocked' | 'failed';

/**
 * Push notification setting for the signed-in person: the saved preference,
 * whether the system has blocked notifications, and a setter that registers
 * or clears the push token.
 */
export function useNotificationPreference() {
  const { user, refreshUser } = useAuth();
  const userId = user?.id;
  // Keyed by user so a different account never shows the previous one's choice.
  const [saved, setSaved] = useState<{ userId: string; value: boolean } | null>(null);
  const override = saved && saved.userId === userId ? saved.value : null;
  const [blockedBySystem, setBlockedBySystem] = useState(false);
  const [busy, setBusy] = useState(false);
  const enabled = !blockedBySystem && (override ?? !!user?.pushToken);

  useEffect(() => {
    if (!userId) return;
    let cancelled = false;
    notificationService.getNotificationPreference(userId)
      .then(preference => { if (!cancelled && preference !== null) setSaved({ userId, value: preference }); })
      .catch(error => console.error('Error loading notification preference:', error));
    return () => { cancelled = true; };
  }, [userId]);

  useEffect(() => {
    // People unblock notifications in the Settings app, so re-check on return.
    const check = () => notificationService.isBlockedBySystem().then(setBlockedBySystem).catch(() => setBlockedBySystem(false));
    void check();
    const subscription = AppState.addEventListener('change', state => { if (state === 'active') void check(); });
    return () => subscription.remove();
  }, []);

  const setEnabled = useCallback(async (value: boolean): Promise<NotificationToggleResult> => {
    if (!userId) return 'failed';
    const setOverride = (next: boolean) => setSaved({ userId, value: next });
    setBusy(true);
    setOverride(value);
    try {
      if (!value) {
        await notificationService.setNotificationPreference(userId, false);
        await userService.updatePushToken(userId, null);
        await refreshUser();
        return 'disabled';
      }
      const token = await notificationService.registerForPushNotificationsAsync();
      if (!token) {
        setOverride(false);
        await notificationService.setNotificationPreference(userId, false);
        const blocked = await notificationService.isBlockedBySystem();
        setBlockedBySystem(blocked);
        return blocked ? 'blocked' : 'failed';
      }
      await userService.updatePushToken(userId, token);
      await notificationService.setNotificationPreference(userId, true);
      await refreshUser();
      return 'enabled';
    } catch (error) {
      console.error('Error toggling notifications:', error);
      setOverride(!value);
      return 'failed';
    } finally {
      setBusy(false);
    }
  }, [refreshUser, userId]);

  return { enabled, blockedBySystem, busy, setEnabled };
}

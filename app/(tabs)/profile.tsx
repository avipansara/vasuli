import { MyQRCodeModal } from '@/components/friends/my-qr-code-modal';
import { SettingsControlRow, SettingsRow, SettingsSection, SettingsSwitchRow } from '@/components/settings/settings-list';
import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { UserAvatar } from '@/components/ui/user-avatar';
import { useAnalytics } from '@/contexts/analytics-context';
import { useAuth } from '@/contexts/auth-context-otp';
import { useCurrency } from '@/contexts/currency-context';
import { useTheme } from '@/contexts/theme-context';
import { useNotificationPreference } from '@/hooks/use-notification-preference';
import { usePendingInvitationsCount } from '@/hooks/use-pending-invitations';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { getAppVersionLabel } from '@/lib/app-version';
import { notificationService } from '@/services/notification-service';
import { userService } from '@/services/user-service';
import { APPEARANCE_OPTIONS } from '@/utils/appearance';
import { isApplePrivateRelayEmail } from '@/utils/validation';
import { useQueryClient } from '@tanstack/react-query';
import { router } from 'expo-router';
import { useState } from 'react';
import { Alert, Linking, Platform, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

export default function ProfileScreen() {
  const { settings: theme } = useThemeColors();
  const { preference: appearance, setPreference: setAppearance } = useTheme();
  const { user: currentUser, signOut } = useAuth();
  const { currency, currencySymbol } = useCurrency();
  const { isEnabled: analyticsEnabled, isLoading: analyticsLoading, setEnabled: setAnalyticsEnabled } = useAnalytics();
  const notifications = useNotificationPreference();
  const { pendingInvitationCount } = usePendingInvitationsCount();
  const queryClient = useQueryClient();
  // iOS insets the scroll content via contentInsetAdjustmentBehavior; Android
  // ignores that prop, so clear the status bar by hand.
  const { top: topInset } = useSafeAreaInsets();
  const androidTopInset = Platform.OS === 'android' ? topInset : 0;
  const [isDeletingAccount, setIsDeletingAccount] = useState(false);
  const [showMyQR, setShowMyQR] = useState(false);

  async function handleToggleNotifications(value: boolean) {
    if (notifications.blockedBySystem) {
      void Linking.openSettings();
      return;
    }
    const result = await notifications.setEnabled(value);
    if (result === 'blocked') {
      Alert.alert('Notifications are off', 'Allow notifications for Vasuli in Settings to turn them on.', [
        { text: 'Not now', style: 'cancel' },
        { text: 'Open Settings', onPress: () => void Linking.openSettings() },
      ]);
    } else if (result === 'failed') {
      Alert.alert('Couldn’t update notifications', 'Check your connection and try again.');
    }
  }

  async function handleToggleAnalytics(value: boolean) {
    try {
      await setAnalyticsEnabled(value);
    } catch (error) {
      console.error('Error toggling analytics:', error);
      Alert.alert('Couldn’t update analytics', 'Please try again.');
    }
  }

  function handleSignOut() {
    Alert.alert('Sign out?', 'You can sign back in at any time.', [
      { text: 'Cancel', style: 'cancel' },
      { text: 'Sign Out', style: 'destructive', onPress: () => void signOut() },
    ]);
  }

  async function handleDeleteAccount() {
    Alert.alert(
      'Delete Account',
      'This permanently deletes your account, removes your friendships and invitations, and removes you from groups. You must settle all outstanding balances first. Shared financial records may remain with your identity anonymized as "Deleted User."',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete Account',
          style: 'destructive',
          onPress: () => {
            // Second confirmation for destructive action
            Alert.alert(
              'Confirm Deletion',
              'This cannot be undone. Continue deleting your account?',
              [
                { text: 'Cancel', style: 'cancel' },
                {
                  text: 'Yes, Delete My Account',
                  style: 'destructive',
                  onPress: async () => {
                    try {
                      setIsDeletingAccount(true);
                      await userService.deleteAccount();
                      if (currentUser?.id) {
                        await notificationService.clearNotificationPreference(currentUser.id);
                      }
                      queryClient.clear();
                      await signOut();
                    } catch (error) {
                      console.error('Error deleting account:', error);
                      const message = error instanceof Error ? error.message : '';
                      Alert.alert(
                        'Account Not Deleted',
                        message || 'Failed to delete account. Please try again or contact support.'
                      );
                    } finally {
                      setIsDeletingAccount(false);
                    }
                  },
                },
              ]
            );
          },
        },
      ]
    );
  }

  const email = isApplePrivateRelayEmail(currentUser?.email) ? 'Private Apple email' : currentUser?.email || 'No email set';

  return (
    <View style={[styles.container, { backgroundColor: theme.screenBackground }]}>
      <ScrollView
        testID="profile-screen"
        contentContainerStyle={[styles.content, { paddingTop: styles.content.paddingTop + androidTopInset }]}
        contentInsetAdjustmentBehavior="automatic"
        showsVerticalScrollIndicator={false}>
        <ThemedText style={[styles.headerLabel, { color: theme.sectionLabel }]}>Account</ThemedText>

        <View style={[styles.profileCard, { backgroundColor: theme.groupSurface, borderColor: theme.divider }]}>
          <UserAvatar name={currentUser?.name} avatarUrl={currentUser?.avatar} size={58} variant="rounded" />
          <View style={styles.profileInfo}>
            <ThemedText type="subtitle" numberOfLines={1} style={[styles.userName, { color: theme.rowTitle }]}>
              {currentUser?.name || 'User'}
            </ThemedText>
            <ThemedText numberOfLines={1} style={[styles.userEmail, { color: theme.rowValue }]}>{email}</ThemedText>
          </View>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Edit profile"
            hitSlop={6}
            onPress={() => router.push('/edit-profile')}
            style={({ pressed }) => [styles.editButton, { backgroundColor: theme.rowIconSurface }, pressed && styles.pressed]}>
            <IconSymbol name="pencil" size={18} color={theme.rowIcon} />
          </Pressable>
        </View>

        <SettingsSection title="Friends">
          <SettingsRow icon="person.badge.plus" title="Invite a Friend" onPress={() => router.push('/add-friend')} />
          <SettingsRow icon="qrcode" title="My QR Code" onPress={() => setShowMyQR(true)} />
          <SettingsRow icon="envelope.badge" title="Invitations" badge={pendingInvitationCount} onPress={() => router.push('/invitations')} />
        </SettingsSection>

        <SettingsSection title="Preferences">
          <SettingsRow
            icon="dollarsign.circle.fill"
            title="Currency"
            value={`${currencySymbol} ${currency}`}
            testID="profile-currency"
            onPress={() => router.push('/currency')}
          />
          <SettingsControlRow icon="circle.lefthalf.filled" title="Appearance">
            <SegmentedControl
              options={APPEARANCE_OPTIONS}
              value={appearance}
              onChange={setAppearance}
              accessibilityLabel="Appearance"
              testID="profile-appearance"
            />
          </SettingsControlRow>
          <SettingsSwitchRow
            icon="bell.fill"
            title="Notifications"
            value={notifications.enabled}
            loading={notifications.busy}
            detail={notifications.blockedBySystem ? 'Off in Settings. Tap to open Settings.' : undefined}
            onValueChange={value => void handleToggleNotifications(value)}
          />
          <SettingsSwitchRow
            icon="chart.bar.fill"
            title="Product Analytics"
            value={analyticsEnabled}
            disabled={analyticsLoading}
            onValueChange={value => void handleToggleAnalytics(value)}
          />
        </SettingsSection>

        <SettingsSection title="Support">
          <SettingsRow icon="message.fill" title="Send Feedback" onPress={() => router.push({ pathname: '/feedback', params: { source: 'profile' } })} />
          <SettingsRow icon="questionmark.circle.fill" title="Help & Support" onPress={() => router.push('/help-support')} />
        </SettingsSection>

        <SettingsSection title="About">
          <SettingsRow icon="lock.shield.fill" title="Privacy Policy" onPress={() => router.push('/privacy-policy')} />
          <SettingsRow icon="doc.text.fill" title="Terms & Conditions" onPress={() => router.push('/terms-conditions')} />
        </SettingsSection>

        <Pressable
          accessibilityRole="button"
          accessibilityLabel="Sign Out"
          testID="profile-sign-out"
          onPress={handleSignOut}
          style={({ pressed }) => [styles.signOut, { backgroundColor: theme.groupSurface, borderColor: theme.divider }, pressed && styles.pressed]}>
          <IconSymbol name="rectangle.portrait.and.arrow.right" size={18} color={theme.rowTitle} />
          <ThemedText style={[styles.signOutText, { color: theme.rowTitle }]}>Sign Out</ThemedText>
        </Pressable>

        <View style={styles.footer}>
          <ThemedText style={[styles.versionText, { color: theme.rowValue }]}>{getAppVersionLabel()}</ThemedText>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="Delete Account"
            accessibilityHint="Permanently deletes your account after two confirmations"
            accessibilityState={{ disabled: isDeletingAccount, busy: isDeletingAccount }}
            disabled={isDeletingAccount}
            onPress={handleDeleteAccount}
            style={({ pressed }) => [styles.deleteButton, (pressed || isDeletingAccount) && styles.pressed]}>
            <ThemedText style={[styles.deleteText, { color: theme.destructive }]}>
              {isDeletingAccount ? 'Deleting Account…' : 'Delete Account'}
            </ThemedText>
          </Pressable>
        </View>
      </ScrollView>

      <MyQRCodeModal visible={showMyQR} onClose={() => setShowMyQR(false)} user={currentUser} />
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 16, paddingTop: 16, paddingBottom: 120, gap: 24 },
  headerLabel: { fontSize: 15, fontFamily: 'Manrope_500Medium', marginHorizontal: 4, marginBottom: -12 },
  profileCard: { flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, padding: 16 },
  profileInfo: { flex: 1, minWidth: 0 },
  userName: { fontSize: 17, marginBottom: 2 },
  userEmail: { fontSize: 13 },
  editButton: { width: 44, height: 44, borderRadius: 12, alignItems: 'center', justifyContent: 'center' },
  pressed: { opacity: 0.72 },
  signOut: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8, minHeight: 52, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth },
  signOutText: { fontSize: 16, fontFamily: 'Manrope_600SemiBold' },
  footer: { alignItems: 'center', gap: 4, marginTop: -8 },
  versionText: { fontSize: 12 },
  deleteButton: { minHeight: 44, justifyContent: 'center', paddingHorizontal: 16 },
  deleteText: { fontSize: 14, fontFamily: 'Manrope_600SemiBold' },
});

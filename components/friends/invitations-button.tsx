import { ThemedIconButton } from '@/components/ui/themed-icon-button';
import { usePendingInvitationsCount } from '@/hooks/use-pending-invitations';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { router } from 'expo-router';

/** Header bell that opens invitations, badged with how many are pending. */
export function InvitationsButton() {
  const { invitations } = useThemeColors();
  const { pendingInvitationCount } = usePendingInvitationsCount();

  return (
    <ThemedIconButton
      name="bell"
      size={20}
      shape="square"
      accessibilityLabel={pendingInvitationCount > 0
        ? `${pendingInvitationCount} pending invitation${pendingInvitationCount === 1 ? '' : 's'}`
        : 'Invitations'}
      accessibilityHint="View pending invitations and friend requests"
      badge={pendingInvitationCount > 0 ? pendingInvitationCount : undefined}
      badgeColor={invitations.danger}
      onPress={() => router.push('/invitations')}
    />
  );
}

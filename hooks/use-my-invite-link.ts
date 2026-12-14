import { useQuery } from '@tanstack/react-query';
import { buildInvitePath, INVITE_LINK_ORIGIN } from '@/lib/invite-deeplink';
import { friendshipService } from '@/services/friendship-service';
import { queryKeys } from '@/services/query-keys';

/**
 * The signed-in user's shareable invite link. It carries their private
 * invite code, so opening it connects immediately. While the code loads, or
 * if it can't be fetched, `url` is the plain link, which still works but
 * sends a friend request instead.
 */
export function useMyInviteLink(userId: string | null | undefined) {
  const query = useQuery({
    queryKey: queryKeys.invitations.myInviteCode(userId ?? ''),
    queryFn: () => friendshipService.getMyInviteCode(),
    enabled: Boolean(userId),
    staleTime: Infinity,
  });

  const code = query.data;
  const url = userId ? `${INVITE_LINK_ORIGIN}${buildInvitePath(userId, undefined, code)}` : null;
  return { url, hasCode: Boolean(code), isLoading: query.isLoading };
}

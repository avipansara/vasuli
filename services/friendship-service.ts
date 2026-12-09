import { supabase } from '@/lib/supabase';
import { friendSummaryService } from '@/services/friend-summary-service';
import { userService } from '@/services/user-service';
import { formatCurrency } from '@/utils/currency';
import { mapFriendshipRow } from './database-row-mappers';

export interface Friendship {
  id: string;
  userId: string;
  friendId: string;
  status: 'pending' | 'accepted' | 'declined' | 'blocked';
  createdAt: number;
}

export interface PendingFriendshipRequest extends Friendship {
  requesterName: string;
  requesterEmail?: string;
}

export interface SentFriendshipRequest extends Friendship {
  recipientName: string;
  recipientEmail?: string;
}

export const friendshipService = {
  /**
   * Create a friendship request
   */
  async create(userId: string, friendId: string): Promise<Friendship> {
    const createdAt = new Date().toISOString();

    // A decline is an outcome, not a permanent block. Reuse that same row so
    // the pair's unique constraint remains intact and the request becomes
    // pending again for the recipient.
    const { data: reopenedRequest, error: reopenError } = await supabase
      .from('friendships')
      .update({ status: 'pending', created_at: createdAt })
      .eq('user_id', userId)
      .eq('friend_id', friendId)
      .eq('status', 'declined')
      .select()
      .maybeSingle();

    if (reopenError) throw reopenError;
    if (reopenedRequest) return mapFriendshipRow(reopenedRequest);

    const { data, error } = await supabase
      .from('friendships')
      .insert({
        user_id: userId,
        friend_id: friendId,
        status: 'pending',
        created_at: createdAt,
      })
      .select()
      .single();

    if (error) throw error;

    return mapFriendshipRow(data);
  },

  /**
   * Accept a friendship request
   */
  async accept(friendshipId: string): Promise<void> {
    const { error } = await supabase
      .from('friendships')
      .update({ status: 'accepted' })
      .eq('id', friendshipId);

    if (error) throw error;
  },

  /** Preserve the request outcome for the sender without exposing it to the recipient. */
  async decline(friendshipId: string): Promise<void> {
    const { error } = await supabase
      .from('friendships')
      .update({ status: 'declined' })
      .eq('id', friendshipId)
      .eq('status', 'pending');

    if (error) throw error;
  },

  /** Withdraw a pending request that the sender no longer wants to keep open. */
  async cancel(friendshipId: string): Promise<void> {
    const { error } = await supabase
      .from('friendships')
      .delete()
      .eq('id', friendshipId)
      .eq('status', 'pending');

    if (error) throw error;
  },

  /**
   * Get all friends for a user (accepted friendships only)
   */
  async getFriends(userId: string): Promise<string[]> {
    // Get friendships where user is either the requester or recipient
    const { data, error } = await supabase
      .from('friendships')
      .select('*')
      .eq('status', 'accepted')
      .or(`user_id.eq.${userId},friend_id.eq.${userId}`);

    if (error) throw error;

    // Extract friend IDs (the other person in each friendship)
    const friendIds = (data || []).map(f =>
      f.user_id === userId ? f.friend_id : f.user_id
    );

    return friendIds;
  },

  /**
   * Get all friendships for a user (any status)
   */
  async getAllFriendships(userId: string): Promise<Friendship[]> {
    const { data, error } = await supabase
      .from('friendships')
      .select('*')
      .or(`user_id.eq.${userId},friend_id.eq.${userId}`);

    if (error) throw error;

    return (data || []).map(mapFriendshipRow);
  },

  /**
   * Get all pending friendship requests for a user
   */
  async getPendingRequests(userId: string): Promise<Friendship[]> {
    const { data, error } = await supabase
      .from('friendships')
      .select('*')
      .eq('friend_id', userId)
      .eq('status', 'pending');

    if (error) throw error;

    return (data || []).map(mapFriendshipRow);
  },

  /**
   * Get all pending friendship requests sent by a user
   */
  async getSentRequests(userId: string): Promise<Friendship[]> {
    const { data, error } = await supabase
      .from('friendships')
      .select('*')
      .eq('user_id', userId)
      .eq('status', 'pending');

    if (error) throw error;

    return (data || []).map(mapFriendshipRow);
  },

  /** Get declined requests sent by a user so the sender can see the outcome. */
  async getDeclinedSentRequests(userId: string): Promise<Friendship[]> {
    const { data, error } = await supabase
      .from('friendships')
      .select('*')
      .eq('user_id', userId)
      .eq('status', 'declined');

    if (error) throw error;

    return (data || []).map(mapFriendshipRow);
  },

  /**
   * Get sent pending requests with the recipient's profile name.
   *
   * Mirrors getPendingRequestsWithRequesters so a sender can see what they
   * sent. Rows whose profile cannot be loaded are skipped (and logged) so a
   * single bad row cannot take down the whole invitations list.
   */
  async getSentRequestsWithRecipients(userId: string): Promise<SentFriendshipRequest[]> {
    const [pendingRequests, declinedRequests, friendIds] = await Promise.all([
      this.getSentRequests(userId),
      this.getDeclinedSentRequests(userId),
      this.getFriends(userId),
    ]);
    const acceptedFriendIds = new Set(friendIds);
    const sentRequestsById = new Map(
      [...pendingRequests, ...declinedRequests].map((request) => [request.id, request])
    );
    const visibleRequests = [...sentRequestsById.values()]
      .filter((request) => !acceptedFriendIds.has(request.friendId));
    if (visibleRequests.length === 0) return [];

    const recipients = await userService.getByIds(visibleRequests.map((request) => request.friendId));
    const recipientNames = new Map(
      recipients.map((recipient) => [
        recipient.id,
        recipient.name?.trim() || recipient.email?.split('@')[0] || recipient.phone || 'Someone',
      ])
    );
    const recipientEmails = new Map(
      recipients.map((recipient) => [recipient.id, recipient.email?.trim() || undefined])
    );
    const missingRecipientIds = visibleRequests
      .map((request) => request.friendId)
      .filter((recipientId) => !recipientNames.has(recipientId));

    if (missingRecipientIds.length > 0) {
      console.error(
        `Skipping ${missingRecipientIds.length} sent friend request(s) with unloadable profiles.`,
      );
    }

    return visibleRequests
      .filter((request) => recipientNames.has(request.friendId))
      .map((request) => ({
        ...request,
        recipientName: recipientNames.get(request.friendId)!,
        recipientEmail: recipientEmails.get(request.friendId),
      }));
  },

  /**
   * Get pending requests with the requester's profile name.
   *
   * Friendships only store user IDs, so resolve the requester profiles in one
   * batch. Rows whose profile cannot be loaded are skipped (and logged) so a
   * single bad row cannot take down the whole invitations list.
   */
  async getPendingRequestsWithRequesters(userId: string): Promise<PendingFriendshipRequest[]> {
    const [requests, friendIds] = await Promise.all([
      this.getPendingRequests(userId),
      this.getFriends(userId),
    ]);
    const acceptedFriendIds = new Set(friendIds);
    const visibleRequests = requests.filter((request) => !acceptedFriendIds.has(request.userId));
    if (visibleRequests.length === 0) return [];

    const requesters = await userService.getByIds(visibleRequests.map((request) => request.userId));
    const requesterNames = new Map(
      requesters.map((requester) => [
        requester.id,
        requester.name?.trim() || requester.email?.split('@')[0] || requester.phone || 'Someone',
      ])
    );
    const requesterEmails = new Map(
      requesters.map((requester) => [requester.id, requester.email?.trim() || undefined])
    );
    const missingRequesterIds = visibleRequests
      .map((request) => request.userId)
      .filter((requesterId) => !requesterNames.has(requesterId));

    if (missingRequesterIds.length > 0) {
      console.error(
        `Skipping ${missingRequesterIds.length} pending friend request(s) with unloadable profiles.`,
      );
    }

    return visibleRequests
      .filter((request) => requesterNames.has(request.userId))
      .map((request) => ({
        ...request,
        requesterName: requesterNames.get(request.userId)!,
        requesterEmail: requesterEmails.get(request.userId),
      }));
  },

  /**
   * Check if two users are friends
   */
  async areFriends(userId: string, friendId: string): Promise<boolean> {
    const { data, error } = await supabase
      .from('friendships')
      .select('id')
      .eq('status', 'accepted')
      .or(`and(user_id.eq.${userId},friend_id.eq.${friendId}),and(user_id.eq.${friendId},friend_id.eq.${userId})`)
      .single();

    if (error && error.code !== 'PGRST116') throw error;

    return !!data;
  },

  /**
   * Remove a friendship
   */
  async remove(userId: string, friendId: string): Promise<void> {
    // The server relationship projection is authoritative: direct and group
    // balances, scope transfers, and cancellations, per currency.
    const relationship = (await friendSummaryService.getHomeSummaries())
      .find(summary => summary.id === friendId)?.relationship;
    const outstanding = relationship?.totalsByCurrency.find(total => total.direction !== 'settled');
    if (outstanding) {
      const amount = formatCurrency(Math.abs(outstanding.amount), outstanding.currency);
      throw new Error(outstanding.direction === 'you_are_owed'
        ? `Cannot remove friend. They owe you ${amount}. Please settle up first.`
        : `Cannot remove friend. You owe them ${amount}. Please settle up first.`);
    }

    // Dynamic import keeps unit tests from loading invitation-service → notification → react-native.
    const { invitationService } = await import('@/services/invitation-service');
    await invitationService.deleteInvitationsForRemovedFriendship(userId, friendId);

    const { error } = await supabase
      .from('friendships')
      .delete()
      .or(`and(user_id.eq.${userId},friend_id.eq.${friendId}),and(user_id.eq.${friendId},friend_id.eq.${userId})`);

    if (error) throw error;
  },

  /**
   * Create bidirectional friendship (both users become friends immediately)
   * Used when accepting invitations, deep links, or QR codes
   */
  async createAccepted(userId: string, friendId: string): Promise<void> {
    const createdAt = new Date().toISOString();

    // Check if a friendship row already exists in either direction
    const { data: existingRow, error: findError } = await supabase
      .from('friendships')
      .select('id, status')
      .or(`and(user_id.eq.${userId},friend_id.eq.${friendId}),and(user_id.eq.${friendId},friend_id.eq.${userId})`)
      .maybeSingle();

    if (findError && findError.code !== 'PGRST116') {
      console.warn('Error checking existing friendship:', findError);
    }

    if (existingRow) {
      if (existingRow.status === 'accepted') {
        return;
      }
      const { error: updateError } = await supabase
        .from('friendships')
        .update({ status: 'accepted' })
        .eq('id', existingRow.id);

      if (updateError) throw updateError;
      return;
    }

    // Create friendship
    const { error: insertError } = await supabase
      .from('friendships')
      .insert({
        user_id: userId,
        friend_id: friendId,
        status: 'accepted',
        created_at: createdAt,
      });

    if (insertError) {
      if (insertError.code === '23505') {
        await supabase
          .from('friendships')
          .update({ status: 'accepted' })
          .or(`and(user_id.eq.${userId},friend_id.eq.${friendId}),and(user_id.eq.${friendId},friend_id.eq.${userId})`);
        return;
      }
      throw insertError;
    }
  },
};

import type { FriendshipStatus } from '@/services/group-detail-read-model';
import { CENT } from '@/utils/activity-card-view';

export type MemberBalanceTone = 'positive' | 'negative' | 'neutral';

/** What the trailing column of a Members-tab row says. */
export type MemberRowBalance =
  | { kind: 'text'; text: string }
  | { kind: 'amount'; amount: number; currency: string; label: string; tone: MemberBalanceTone };

/**
 * Members list (All tab) balance column: the pair balance between the viewer
 * and this member. A positive `signedAmount` means the viewer owes them.
 */
export function getMemberRowBalance(input: {
  isCurrentUser: boolean;
  /** Null when the viewer and this member have no shared balance row. */
  pairBalance: { signedAmount: number; currency: string } | null;
  pairTotalsLoading: boolean;
}): MemberRowBalance {
  if (input.isCurrentUser) return { kind: 'text', text: 'You' };
  const pair = input.pairBalance;
  if (!pair) return { kind: 'text', text: input.pairTotalsLoading ? 'Checking balance…' : 'No balance' };
  if (Math.abs(pair.signedAmount) < CENT) return { kind: 'text', text: 'settled' };
  return pair.signedAmount > 0
    ? { kind: 'amount', amount: pair.signedAmount, currency: pair.currency, label: 'You owe', tone: 'negative' }
    : { kind: 'amount', amount: -pair.signedAmount, currency: pair.currency, label: 'Owes you', tone: 'positive' };
}

/** Balances tab card total: "+$12.00 gets back total", "-$5.00 owes total", or "settled up". */
export function getMemberTotalBalance(balance: number): { sign: '+' | '-' | ''; amount: number; label: string; tone: MemberBalanceTone } {
  if (balance > CENT) return { sign: '+', amount: balance, label: 'gets back total', tone: 'positive' };
  if (balance < -CENT) return { sign: '-', amount: -balance, label: 'owes total', tone: 'negative' };
  return { sign: '', amount: 0, label: 'settled up', tone: 'neutral' };
}

export function getMemberRoleBadge(isCurrentUser: boolean, isAdmin: boolean): string | null {
  if (isCurrentUser && isAdmin) return 'You • Admin';
  if (isCurrentUser) return 'You';
  if (isAdmin) return 'Admin';
  return null;
}

/** The "Add friend" badge next to a member who is not yet a friend. */
export function getMemberFriendBadge(status: FriendshipStatus): { label: string; canSend: boolean } | null {
  switch (status) {
    case 'accepted': return null;
    case 'pending_sent': return { label: 'Request sent', canSend: false };
    case 'pending_received': return { label: 'Request received', canSend: false };
    default: return { label: 'Add friend', canSend: true };
  }
}

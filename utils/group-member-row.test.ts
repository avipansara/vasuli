import { describe, expect, it } from 'vitest';
import {
  getMemberFriendBadge,
  getMemberRoleBadge,
  getMemberRowBalance,
  getMemberTotalBalance,
} from './group-member-row';

describe('getMemberRowBalance', () => {
  it('labels the viewer as You', () => {
    expect(getMemberRowBalance({ isCurrentUser: true, pairBalance: null, pairTotalsLoading: true }))
      .toEqual({ kind: 'text', text: 'You' });
  });

  it('shows loading, then no balance, when the pair has no row', () => {
    expect(getMemberRowBalance({ isCurrentUser: false, pairBalance: null, pairTotalsLoading: true }))
      .toEqual({ kind: 'text', text: 'Checking balance…' });
    expect(getMemberRowBalance({ isCurrentUser: false, pairBalance: null, pairTotalsLoading: false }))
      .toEqual({ kind: 'text', text: 'No balance' });
  });

  it('treats sub-cent balances as settled', () => {
    expect(getMemberRowBalance({
      isCurrentUser: false,
      pairBalance: { signedAmount: 0.004, currency: 'USD' },
      pairTotalsLoading: false,
    })).toEqual({ kind: 'text', text: 'settled' });
  });

  it('says You owe when the signed amount is positive', () => {
    expect(getMemberRowBalance({
      isCurrentUser: false,
      pairBalance: { signedAmount: 12.5, currency: 'USD' },
      pairTotalsLoading: false,
    })).toEqual({ kind: 'amount', amount: 12.5, currency: 'USD', label: 'You owe', tone: 'negative' });
  });

  it('says Owes you with a positive amount when the signed amount is negative', () => {
    expect(getMemberRowBalance({
      isCurrentUser: false,
      pairBalance: { signedAmount: -8, currency: 'INR' },
      pairTotalsLoading: false,
    })).toEqual({ kind: 'amount', amount: 8, currency: 'INR', label: 'Owes you', tone: 'positive' });
  });
});

describe('getMemberTotalBalance', () => {
  it('describes members who get money back, owe, or are settled', () => {
    expect(getMemberTotalBalance(20)).toEqual({ sign: '+', amount: 20, label: 'gets back total', tone: 'positive' });
    expect(getMemberTotalBalance(-7.25)).toEqual({ sign: '-', amount: 7.25, label: 'owes total', tone: 'negative' });
    expect(getMemberTotalBalance(0.001)).toEqual({ sign: '', amount: 0, label: 'settled up', tone: 'neutral' });
  });
});

describe('getMemberRoleBadge', () => {
  it('combines the viewer and admin labels', () => {
    expect(getMemberRoleBadge(true, true)).toBe('You • Admin');
    expect(getMemberRoleBadge(true, false)).toBe('You');
    expect(getMemberRoleBadge(false, true)).toBe('Admin');
    expect(getMemberRoleBadge(false, false)).toBeNull();
  });
});

describe('getMemberFriendBadge', () => {
  it('hides the badge for friends and only lets non-friends send a request', () => {
    expect(getMemberFriendBadge('accepted')).toBeNull();
    expect(getMemberFriendBadge('none')).toEqual({ label: 'Add friend', canSend: true });
    expect(getMemberFriendBadge('pending_sent')).toEqual({ label: 'Request sent', canSend: false });
    expect(getMemberFriendBadge('pending_received')).toEqual({ label: 'Request received', canSend: false });
  });
});

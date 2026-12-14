import { describe, expect, it } from 'vitest';

import {
  buildExpoMessages, chunk, MAX_BODY_LENGTH, MAX_DATA_BYTES, MAX_RECIPIENTS, MAX_TITLE_LENGTH, parsePushRequest, readPushTickets, tokenBatches,
} from './push';

describe('Expo push tickets', () => {
  it('distinguishes accepted and rejected messages without retaining Expo error text', () => {
    expect(readPushTickets({ data: [
      { status: 'ok', id: 'receipt-1' },
      { status: 'error', message: 'contains a token', details: { error: 'DeviceNotRegistered' } },
    ] }, 2)).toEqual([{ status: 'ok', id: 'receipt-1' }, { status: 'error', code: 'DeviceNotRegistered' }]);
  });

  it('rejects incomplete or malformed responses', () => {
    expect(readPushTickets({ data: [{ status: 'ok', id: 'receipt-1' }] }, 2)).toBeNull();
    expect(readPushTickets({ data: [{ status: 'ok' }] }, 1)).toBeNull();
  });
});

const A = '11111111-1111-4111-8111-111111111111';
const B = '22222222-2222-4222-8222-222222222222';

describe('parsePushRequest', () => {
  it('accepts recipient user ids and a notification', () => {
    const r = parsePushRequest({ recipientUserIds: [A, B, A.toUpperCase()], type: 'expense_reminder', title: 'Hi', body: 'Pay up', data: { friendId: A } });
    expect(r).toEqual({ ok: true, recipientUserIds: [A, B], notification: { type: 'expense_reminder', title: 'Hi', body: 'Pay up', data: { friendId: A } } });
  });

  it.each(['expense_updated', 'expense_deleted', 'expense_reminder', 'member_added', 'invitation_sent', 'invitation_accepted'])(
    'accepts %s from the app',
    (type) => expect(parsePushRequest({ recipientUserIds: [A], type, title: 'T', body: 'B' }).ok).toBe(true),
  );

  it.each(['expense_added', 'settlement_created', 'group_created', 'recurring_rule_created', 'unknown'])(
    'rejects %s, which only the server sends',
    (type) => expect(parsePushRequest({ recipientUserIds: [A], type, title: 'T', body: 'B' }).ok).toBe(false),
  );

  it('rejects push tokens and malformed ids', () => {
    expect(parsePushRequest({ tokens: ['ExponentPushToken[x]'], type: 'expense_reminder', title: 'T', body: 'B' }).ok).toBe(false);
    expect(parsePushRequest({ recipientUserIds: ['ExponentPushToken[x]'], type: 'expense_reminder', title: 'T', body: 'B' }).ok).toBe(false);
    expect(parsePushRequest({ recipientUserIds: [`${A}),or=(id.neq.x`], type: 'expense_reminder', title: 'T', body: 'B' }).ok).toBe(false);
    expect(parsePushRequest({ recipientUserIds: [], type: 'expense_reminder', title: 'T', body: 'B' }).ok).toBe(false);
  });

  it('caps recipients', () => {
    const ids = Array.from({ length: MAX_RECIPIENTS + 1 }, (_, index) => `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`);
    expect(parsePushRequest({ recipientUserIds: ids, type: 'expense_reminder', title: 'T', body: 'B' }).ok).toBe(false);
    expect(parsePushRequest({ recipientUserIds: ids.slice(0, MAX_RECIPIENTS), type: 'expense_reminder', title: 'T', body: 'B' }).ok).toBe(true);
  });

  it('cuts long titles and bodies and rejects large data', () => {
    const r = parsePushRequest({ recipientUserIds: [A], type: 'expense_reminder', title: 'T'.repeat(500), body: 'B'.repeat(5000) });
    expect(r.ok && r.notification.title.length).toBe(MAX_TITLE_LENGTH);
    expect(r.ok && r.notification.body.length).toBe(MAX_BODY_LENGTH);
    expect(parsePushRequest({ recipientUserIds: [A], type: 'expense_reminder', title: 'T', body: 'B', data: { x: 'y'.repeat(MAX_DATA_BYTES) } }).ok).toBe(false);
    expect(parsePushRequest({ recipientUserIds: [A], type: 'expense_reminder', title: ' ', body: 'B' }).ok).toBe(false);
  });

  it('rejects non-object body', () => {
    expect(parsePushRequest(null).ok).toBe(false);
    expect(parsePushRequest('x').ok).toBe(false);
  });
});

describe('buildExpoMessages', () => {
  it('embeds type in data', () => {
    const msgs = buildExpoMessages(['ExponentPushToken[1]'], {
      type: 'settlement_created',
      title: 'Pay',
      body: 'Done',
      data: { amount: 10 },
    });
    expect(msgs).toHaveLength(1);
    expect(msgs[0].to).toBe('ExponentPushToken[1]');
    expect((msgs[0].data as Record<string, unknown>).type).toBe('settlement_created');
    expect((msgs[0].data as Record<string, unknown>).amount).toBe(10);
  });
});

describe('chunk / tokenBatches', () => {
  it('chunks to 100', () => {
    const arr = Array.from({ length: 250 }, (_, i) => String(i));
    expect(chunk(arr, 100).length).toBe(3);
    expect(tokenBatches(arr).map((b) => b.length)).toEqual([100, 100, 50]);
  });
});

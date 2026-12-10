import { beforeEach, describe, expect, it, vi } from 'vitest';

import { buildFeedbackPayload, FeedbackSendError, submitFeedback, validateFeedbackDraft, type FeedbackDraft } from '@/services/feedback-service';

const invoke = vi.fn();
vi.mock('@/lib/supabase', () => ({ supabase: { functions: { invoke: (...args: unknown[]) => invoke(...args) } } }));

const draft: FeedbackDraft = {
  id: '8a7a11d4-5057-44fa-a15d-8850ec9f7241',
  category: 'other',
  subject: '  Hinglish\n support ',
  message: ' Typos everywhere ',
  replyEmail: ' me@example.com ',
  pictures: [{ uri: 'file:///local.jpg', type: 'image/jpeg', data: '/9j/AAAA' }],
  sourceScreen: 'profile',
};
const context = { platform: 'ios', appVersion: '1.0.32 (40)', deviceModel: 'iPhone 16 Pro', osVersion: '26.1', locale: null };

describe('feedback service', () => {
  beforeEach(() => invoke.mockReset());

  it('sends trimmed text and picture data without local file paths', () => {
    const payload = buildFeedbackPayload(draft, context);
    expect(payload).toMatchObject({ subject: 'Hinglish support', message: 'Typos everywhere', replyEmail: 'me@example.com', sourceScreen: 'profile', deviceModel: 'iPhone 16 Pro', locale: undefined });
    expect(payload.pictures).toEqual([{ type: 'image/jpeg', data: '/9j/AAAA' }]);
    expect(JSON.stringify(payload)).not.toContain('file://');
  });

  it('leaves out an empty subject', () => {
    expect(buildFeedbackPayload({ ...draft, subject: '   ' }, context).subject).toBeUndefined();
  });

  it.each([
    [{ message: '  ' }, 'Please enter a message.'],
    [{ replyEmail: 'nope' }, 'Enter a valid email address, or leave it empty.'],
    [{ pictures: [{ uri: 'a', type: 'image/jpeg' as const, data: 'A'.repeat(2800001) }] }, 'These pictures are too large together. Remove one and try again.'],
  ])('explains what blocks sending', (override, expected) => {
    expect(validateFeedbackDraft({ ...draft, ...override })).toBe(expected);
  });

  it('accepts a draft with only a message', () => {
    expect(validateFeedbackDraft({ message: 'Hi', replyEmail: '', pictures: [] })).toBeNull();
  });

  it('reports rate limiting separately from other failures', async () => {
    invoke.mockResolvedValueOnce({ data: null, error: { context: { status: 429 } } });
    await expect(submitFeedback(draft, context)).rejects.toMatchObject({ reason: 'rate-limited' });
    invoke.mockResolvedValueOnce({ data: null, error: { context: { status: 500 } } });
    await expect(submitFeedback(draft, context)).rejects.toBeInstanceOf(FeedbackSendError);
  });

  it('resolves when the function confirms the submission', async () => {
    invoke.mockResolvedValueOnce({ data: { success: true }, error: null });
    await expect(submitFeedback(draft, context)).resolves.toBeUndefined();
    expect(invoke).toHaveBeenCalledWith('feedback', { body: expect.objectContaining({ category: 'other' }) });
  });
});

import { describe, expect, it } from 'vitest';
import { feedbackEmail } from './feedback-email';
import { parseFeedbackInput } from './feedback-input';

const base = { id: '8a7a11d4-5057-44fa-a15d-8850ec9f7241', category: 'problem', message: ' It broke ', platform: 'ios', appVersion: '1.0.32 (40)' };
const png = { type: 'image/png', data: 'iVBORw0KGgoAAAA=' };
const jpeg = { type: 'image/jpeg', data: '/9j/AAAA' };

describe('parseFeedbackInput', () => {
  it('accepts the full submission and normalizes optional text', () => {
    expect(parseFeedbackInput({
      ...base, category: 'other', subject: '  Hinglish\nsupport ', replyEmail: ' me@example.com ', deviceModel: 'iPhone 16 Pro',
      osVersion: '26.1', locale: 'en-IN', sourceScreen: 'profile', pictures: [png, jpeg],
    })).toEqual({
      id: base.id, category: 'other', subject: 'Hinglish support', message: 'It broke', reply_email: 'me@example.com', platform: 'ios',
      app_version: '1.0.32 (40)', device_model: 'iPhone 16 Pro', os_version: '26.1', locale: 'en-IN', source_screen: 'profile', pictures: [png, jpeg],
    });
  });

  it('stores blank optional fields as null', () => {
    expect(parseFeedbackInput({ ...base, subject: '   ', replyEmail: '' })).toMatchObject({ subject: null, reply_email: null, pictures: null, source_screen: null });
  });

  it('accepts the single screenshot sent by older app versions as one picture', () => {
    expect(parseFeedbackInput({ ...base, screenshot: png.data, screenshotType: png.type })?.pictures).toEqual([png]);
  });

  it.each([
    ['unknown category', { category: 'bug' }],
    ['blank message', { message: '  ' }],
    ['invalid email', { replyEmail: 'nope' }],
    ['subject too long', { subject: 'x'.repeat(121) }],
    ['source with spaces', { sourceScreen: 'Profile screen' }],
    ['too many pictures', { pictures: [png, png, png, png] }],
    ['picture type mismatch', { pictures: [{ type: 'image/png', data: jpeg.data }] }],
    ['non-base64 picture', { pictures: [{ type: 'image/jpeg', data: '/9j/<script>' }] }],
    ['pictures too large together', { pictures: [jpeg, jpeg].map(p => ({ ...p, data: p.data + 'A'.repeat(1400000) })) }],
    ['legacy and new pictures together', { pictures: [png], screenshot: png.data, screenshotType: png.type }],
  ])('rejects %s', (_, override) => {
    expect(parseFeedbackInput({ ...base, ...override })).toBeNull();
  });
});

describe('feedbackEmail', () => {
  it('includes the context and lets the team reply directly when an email was given', () => {
    const email = feedbackEmail({ id: base.id, category: 'idea', subject: 'Hinglish support', message: 'Please', reply_email: 'me@example.com', platform: 'ios', os_version: '26.1', device_model: 'iPhone 16 Pro', source_screen: 'profile', picture_count: 2 });
    expect(email.subject).toBe('New Vasuli feedback (idea): Hinglish support');
    expect(email.reply_to).toBe('me@example.com');
    expect(email.text).toContain('Device: iPhone 16 Pro, ios 26.1');
    expect(email.text).toContain('2 pictures are available in Supabase.');
  });

  it('says when feedback is anonymous and has no reply address', () => {
    const email = feedbackEmail({ id: base.id, category: 'problem', message: 'Broken' });
    expect(email).not.toHaveProperty('reply_to');
    expect(email.text).toContain('Sent anonymously');
  });
});

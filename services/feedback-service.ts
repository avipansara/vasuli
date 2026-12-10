import { supabase } from '@/lib/supabase';

export type FeedbackCategory = 'problem' | 'idea' | 'question' | 'other';
export type FeedbackPictureType = 'image/jpeg' | 'image/png';

export interface FeedbackPicture {
  /** Local URI used for the thumbnail. Never sent. */
  uri: string;
  type: FeedbackPictureType;
  data: string;
}

export interface FeedbackContext {
  platform: string;
  appVersion: string;
  deviceModel: string | null;
  osVersion: string | null;
  locale: string | null;
}

export interface FeedbackDraft {
  id: string;
  category: FeedbackCategory;
  subject: string;
  message: string;
  replyEmail: string;
  pictures: FeedbackPicture[];
  sourceScreen: string;
}

export const MAX_FEEDBACK_PICTURES = 3;
export const MAX_FEEDBACK_SUBJECT_LENGTH = 120;
export const MAX_FEEDBACK_MESSAGE_LENGTH = 5000;
/** Base64 characters across all pictures; mirrors the Edge Function limit. */
export const MAX_FEEDBACK_PICTURE_BYTES = 2800000;

export const FEEDBACK_CATEGORIES: {
  value: FeedbackCategory;
  label: string;
  subjectPlaceholder: string;
  messagePlaceholder: string;
}[] = [
  { value: 'problem', label: 'Problem', subjectPlaceholder: 'What went wrong?', messagePlaceholder: 'What were you doing, and what did you expect to happen?' },
  { value: 'idea', label: 'Idea', subjectPlaceholder: 'Your idea in a few words', messagePlaceholder: 'How would it help you split and settle up?' },
  { value: 'question', label: 'Question', subjectPlaceholder: 'What would you like to know?', messagePlaceholder: 'Add any details that help us answer.' },
  { value: 'other', label: 'Other', subjectPlaceholder: 'Subject', messagePlaceholder: 'Tell us what’s on your mind.' },
];

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Returns a message for the first problem that blocks sending, or null. */
export function validateFeedbackDraft(draft: Pick<FeedbackDraft, 'message' | 'replyEmail' | 'pictures'>): string | null {
  if (!draft.message.trim()) return 'Please enter a message.';
  if (draft.replyEmail.trim() && !EMAIL.test(draft.replyEmail.trim())) return 'Enter a valid email address, or leave it empty.';
  if (draft.pictures.length > MAX_FEEDBACK_PICTURES) return `Add up to ${MAX_FEEDBACK_PICTURES} pictures.`;
  if (feedbackPictureBytes(draft.pictures) > MAX_FEEDBACK_PICTURE_BYTES) return 'These pictures are too large together. Remove one and try again.';
  return null;
}

export function feedbackPictureBytes(pictures: Pick<FeedbackPicture, 'data'>[]): number {
  return pictures.reduce((sum, picture) => sum + picture.data.length, 0);
}

export function buildFeedbackPayload(draft: FeedbackDraft, context: FeedbackContext) {
  return {
    id: draft.id,
    category: draft.category,
    subject: draft.subject.replace(/\s+/g, ' ').trim() || undefined,
    message: draft.message.trim(),
    replyEmail: draft.replyEmail.trim(),
    pictures: draft.pictures.map(({ type, data }) => ({ type, data })),
    sourceScreen: draft.sourceScreen,
    platform: context.platform,
    appVersion: context.appVersion,
    deviceModel: context.deviceModel ?? undefined,
    osVersion: context.osVersion ?? undefined,
    locale: context.locale ?? undefined,
  };
}

export class FeedbackSendError extends Error {
  constructor(readonly reason: 'rate-limited' | 'failed') {
    super(reason === 'rate-limited' ? 'Too many feedback submissions' : 'Could not send feedback');
  }
}

export async function submitFeedback(draft: FeedbackDraft, context: FeedbackContext): Promise<void> {
  const { data, error } = await supabase.functions.invoke('feedback', { body: buildFeedbackPayload(draft, context) });
  const status = (error as { context?: { status?: number } } | null)?.context?.status;
  if (status === 429) throw new FeedbackSendError('rate-limited');
  if (error || !data?.success) throw new FeedbackSendError('failed');
}

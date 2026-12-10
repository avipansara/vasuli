export const FEEDBACK_CATEGORIES = ['problem', 'idea', 'question', 'other'] as const;
export const MAX_FEEDBACK_PICTURES = 3;
export const MAX_FEEDBACK_PICTURE_BYTES = 2800000;

export type FeedbackCategory = typeof FEEDBACK_CATEGORIES[number];
export interface FeedbackPicture { type: 'image/jpeg' | 'image/png'; data: string }
export interface FeedbackRecord {
  id: string;
  category: FeedbackCategory;
  subject: string | null;
  message: string;
  reply_email: string | null;
  platform: 'ios' | 'android' | 'web';
  app_version: string;
  device_model: string | null;
  os_version: string | null;
  locale: string | null;
  source_screen: string | null;
  pictures: FeedbackPicture[] | null;
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;
const SOURCE = /^[a-z0-9-]{1,40}$/;

function optionalText(value: unknown, max: number): string | null | undefined {
  if (value === undefined || value === null) return null;
  if (typeof value !== 'string') return undefined;
  const trimmed = value.trim();
  if (!trimmed) return null;
  return trimmed.length <= max ? trimmed : undefined;
}

function parsePicture(value: unknown): FeedbackPicture | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const { type, data } = value as Record<string, unknown>;
  if (typeof data !== 'string' || !data || !BASE64.test(data)) return undefined;
  if (type === 'image/png' && data.startsWith('iVBORw0KGgo')) return { type, data };
  if (type === 'image/jpeg' && data.startsWith('/9j/')) return { type, data };
  return undefined;
}

/**
 * Validates a submission from the app and returns the row to store, or null
 * when anything is malformed. App versions before 1.0.32 send a single
 * `screenshot`/`screenshotType` pair; those builds stay in the field until
 * users update, so the pair is accepted as a one-picture list.
 */
export function parseFeedbackInput(input: unknown): FeedbackRecord | null {
  if (!input || typeof input !== 'object') return null;
  const body = input as Record<string, unknown>;
  if (typeof body.id !== 'string' || !UUID.test(body.id)) return null;
  if (!FEEDBACK_CATEGORIES.includes(body.category as FeedbackCategory)) return null;
  if (typeof body.message !== 'string' || !body.message.trim() || body.message.length > 5000) return null;
  if (!['ios', 'android', 'web'].includes(body.platform as string)) return null;
  if (typeof body.appVersion !== 'string' || body.appVersion.length < 1 || body.appVersion.length > 80) return null;

  const replyEmail = optionalText(body.replyEmail, 254);
  if (replyEmail === undefined || (replyEmail && !EMAIL.test(replyEmail))) return null;
  // The subject becomes part of the notification email's subject header.
  const subject = optionalText(typeof body.subject === 'string' ? body.subject.replace(/\s+/g, ' ') : body.subject, 120);
  const deviceModel = optionalText(body.deviceModel, 80);
  const osVersion = optionalText(body.osVersion, 40);
  const locale = optionalText(body.locale, 35);
  const sourceScreen = optionalText(body.sourceScreen, 40);
  if ([subject, deviceModel, osVersion, locale, sourceScreen].includes(undefined)) return null;
  if (sourceScreen && !SOURCE.test(sourceScreen)) return null;

  let rawPictures: unknown[] = [];
  if (body.pictures !== undefined && body.pictures !== null) {
    if (!Array.isArray(body.pictures)) return null;
    rawPictures = body.pictures;
  }
  if (body.screenshot) {
    if (rawPictures.length) return null;
    rawPictures = [{ type: body.screenshotType, data: body.screenshot }];
  }
  if (rawPictures.length > MAX_FEEDBACK_PICTURES) return null;
  const pictures = rawPictures.map(parsePicture);
  if (pictures.includes(undefined)) return null;
  const total = pictures.reduce((sum, picture) => sum + picture!.data.length, 0);
  if (total > MAX_FEEDBACK_PICTURE_BYTES) return null;

  return {
    id: body.id,
    category: body.category as FeedbackCategory,
    subject: subject ?? null,
    message: body.message.trim(),
    reply_email: replyEmail ?? null,
    platform: body.platform as FeedbackRecord['platform'],
    app_version: body.appVersion,
    device_model: deviceModel ?? null,
    os_version: osVersion ?? null,
    locale: locale ?? null,
    source_screen: sourceScreen ?? null,
    pictures: pictures.length ? (pictures as FeedbackPicture[]) : null,
  };
}

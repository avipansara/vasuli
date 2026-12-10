export interface FeedbackNotice {
  id: string;
  category: string;
  message: string;
  subject?: string | null;
  reply_email?: string | null;
  platform?: string | null;
  app_version?: string | null;
  device_model?: string | null;
  os_version?: string | null;
  locale?: string | null;
  source_screen?: string | null;
  picture_count?: number | null;
}

const SUBJECT_PREVIEW = 80;

export function feedbackEmail(feedback: FeedbackNotice) {
  const subjectPreview = feedback.subject
    ? `: ${feedback.subject.length > SUBJECT_PREVIEW ? `${feedback.subject.slice(0, SUBJECT_PREVIEW - 1)}…` : feedback.subject}`
    : '';
  const device = [feedback.device_model, [feedback.platform, feedback.os_version].filter(Boolean).join(' ')].filter(Boolean).join(', ');
  const pictures = feedback.picture_count ?? 0;
  const lines = [
    `Category: ${feedback.category}`,
    feedback.subject ? `Subject: ${feedback.subject}` : null,
    '',
    'Message:',
    feedback.message,
    '',
    feedback.reply_email ? `Reply to: ${feedback.reply_email}` : 'Sent anonymously (no reply email).',
    feedback.app_version ? `App version: ${feedback.app_version}` : null,
    device ? `Device: ${device}` : null,
    feedback.locale ? `Language: ${feedback.locale}` : null,
    feedback.source_screen ? `Opened from: ${feedback.source_screen}` : null,
    pictures ? `${pictures} ${pictures === 1 ? 'picture is' : 'pictures are'} available in Supabase.` : null,
    `Feedback ID: ${feedback.id}`,
  ].filter((line): line is string => line !== null);
  return {
    from: 'Vasuli <support@split-space.com>',
    to: ['support@split-space.com', 'varun.y.n@gmail.com'],
    ...(feedback.reply_email ? { reply_to: feedback.reply_email } : {}),
    subject: `New Vasuli feedback (${feedback.category})${subjectPreview}`,
    text: lines.join('\n'),
  };
}

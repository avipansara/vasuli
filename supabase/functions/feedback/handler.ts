import { feedbackEmail } from '../_shared/feedback-email.ts';
import { parseFeedbackInput } from '../_shared/feedback-input.ts';

const url = Deno.env.get('SUPABASE_URL') ?? '';
const anon = Deno.env.get('SUPABASE_ANON_KEY') ?? '';
const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') ?? '';
const resend = Deno.env.get('RESEND_API_KEY') ?? '';
const headers = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Content-Type': 'application/json' };
const reply = (status: number, body: object) => new Response(JSON.stringify(body), { status, headers });
const adminHeaders = { apikey: service, Authorization: `Bearer ${service}`, 'Content-Type': 'application/json' };

export async function handleFeedback(request: Request): Promise<Response> {
  if (request.method === 'OPTIONS') return new Response('ok', { headers });
  if (request.method !== 'POST') return reply(405, { error: 'Method not allowed' });
  try {
    const auth = request.headers.get('Authorization') ?? '';
    const userResponse = await fetch(`${url}/auth/v1/user`, { headers: { apikey: anon, Authorization: auth } });
    if (!userResponse.ok) return reply(401, { error: 'Sign in required' });
    const user = await userResponse.json();
    const text = await request.text();
    if (text.length > 2900000) return reply(413, { error: 'Screenshot is too large' });
    let record;
    try { record = parseFeedbackInput(JSON.parse(text)); } catch { record = null; }
    if (!record) return reply(400, { error: 'Invalid feedback' });
    const existing = await fetch(`${url}/rest/v1/feedback_submissions?id=eq.${record.id}&select=id`, { headers: adminHeaders });
    if (!existing.ok) throw new Error('Feedback lookup failed');
    if ((await existing.json()).length) return reply(200, { success: true });
    const limit = await fetch(`${url}/rest/v1/rpc/reserve_feedback_submission`, { method: 'POST', headers: adminHeaders, body: JSON.stringify({ p_user_id: user.id }) });
    if (!limit.ok) throw new Error('Rate limit check failed');
    if (!(await limit.json())) return reply(429, { error: 'Too many submissions. Try again later.' });
    const saved = await fetch(`${url}/rest/v1/feedback_submissions`, { method: 'POST', headers: { ...adminHeaders, Prefer: 'return=minimal' }, body: JSON.stringify(record) });
    if (!saved.ok) throw new Error('Feedback insert failed');
    if (resend) {
      const email = await fetch('https://api.resend.com/emails', { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${resend}`, 'Idempotency-Key': `feedback/${record.id}` }, body: JSON.stringify(feedbackEmail({ ...record, picture_count: record.pictures?.length ?? 0 })) });
      if (email.ok) await fetch(`${url}/rest/v1/feedback_submissions?id=eq.${record.id}`, { method: 'PATCH', headers: adminHeaders, body: JSON.stringify({ notified_at: new Date().toISOString() }) });
      else console.error('Feedback notification failed', email.status);
    } else console.error('Feedback notification is not configured');
    return reply(200, { success: true });
  } catch (error) {
    console.error('Feedback submission failed', error instanceof Error ? error.message : 'unknown error');
    return reply(500, { error: 'Could not submit feedback' });
  }
}

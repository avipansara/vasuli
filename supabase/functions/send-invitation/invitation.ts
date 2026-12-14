import { normalizeEmail } from "../../../utils/validation.ts";
import { escapeHtml, plainTextLine } from "../_shared/html.ts";
import { UUID_PATTERN } from "../_shared/supabase-rest.ts";

/**
 * The client names the invitation only. Recipient, names, and links come from
 * the invitation row and the caller's profile so the request cannot choose
 * who is emailed or what the email says.
 */
export function parseInvitationRequest(raw: unknown): { ok: true; invitationId: string } | { ok: false } {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return { ok: false };
  const o = raw as Record<string, unknown>;
  const value = o.invitationId ?? o.invitation_id;
  const invitationId = typeof value === "string" ? value.trim() : "";
  return UUID_PATTERN.test(invitationId) ? { ok: true, invitationId } : { ok: false };
}

/** Phone invites use a synthetic inbox; Resend cannot deliver to it. */
export function deliverableInviteeEmail(email: unknown): string | null {
  const normalized = normalizeEmail(typeof email === "string" ? email : undefined);
  if (!normalized || normalized.endsWith("@phone.placeholder")) return null;
  return normalized;
}

const NAME_LIMIT = 60;

export function inviterDisplayName(name: unknown): string {
  return plainTextLine(name, NAME_LIMIT) || "A friend";
}

export function inviteeDisplayName(name: unknown, email: string): string {
  return plainTextLine(name, NAME_LIMIT) || plainTextLine(email.split("@")[0], NAME_LIMIT) || "there";
}

export function inviteCtaUrl(inviterId: string, invitationId: string): string {
  const q = new URLSearchParams({ invitation: invitationId });
  return `https://split-space.com/invite/${encodeURIComponent(inviterId)}?${q.toString()}`;
}

export function buildInvitationEmail(params: {
  inviteeEmail: string;
  inviteeName: string;
  inviterName: string;
  inviterId: string;
  invitationId: string;
}) {
  const inviter = escapeHtml(params.inviterName);
  const invitee = escapeHtml(params.inviteeName);
  const joinUrl = escapeHtml(inviteCtaUrl(params.inviterId, params.invitationId));
  return {
    from: "Vasuli <support@split-space.com>",
    to: [params.inviteeEmail],
    subject: `${plainTextLine(params.inviterName, NAME_LIMIT)} invited you to Vasuli! 🎉`,
    html: `
          <!DOCTYPE html>
          <html>
            <head>
              <meta charset="utf-8">
              <meta name="viewport" content="width=device-width, initial-scale=1.0">
              <title>${inviter} invited you to Vasuli!</title>
            </head>
            <body style="margin: 0; padding: 0; font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, 'Helvetica Neue', Arial, sans-serif; background-color: #f3f4f6;">
              <table width="100%" cellpadding="0" cellspacing="0" style="background-color: #f3f4f6; padding: 40px 20px;">
                <tr>
                  <td align="center">
                    <table width="100%" cellpadding="0" cellspacing="0" style="max-width: 600px; background-color: #ffffff; border-radius: 16px; overflow: hidden; box-shadow: 0 4px 6px rgba(0, 0, 0, 0.1);">
                      <!-- Header -->
                      <tr>
                        <td style="background: linear-gradient(135deg, #2DD4BF 0%, #22C55E 100%); padding: 40px 30px; text-align: center;">
                          <h1 style="margin: 0; color: #ffffff; font-size: 32px; font-weight: bold;">Vasuli</h1>
                          <p style="margin: 10px 0 0 0; color: rgba(255, 255, 255, 0.9); font-size: 16px;">Split expenses with friends</p>
                        </td>
                      </tr>

                      <!-- Content -->
                      <tr>
                        <td style="padding: 40px 30px;">
                          <h2 style="margin: 0 0 20px 0; color: #1f2937; font-size: 24px; font-weight: 600;">You're Invited! 🎉</h2>
                          <p style="margin: 0 0 20px 0; color: #4b5563; font-size: 16px; line-height: 1.6;">
                            Hi ${invitee}!
                          </p>
                          <p style="margin: 0 0 20px 0; color: #4b5563; font-size: 16px; line-height: 1.6;">
                            <strong style="color: #2DD4BF;">${inviter}</strong> has invited you to join Vasuli, the easiest way to split expenses and settle up with friends.
                          </p>

                          <!-- Features -->
                          <div style="background-color: #f9fafb; border-radius: 12px; padding: 20px; margin: 30px 0;">
                            <p style="margin: 0 0 15px 0; color: #1f2937; font-size: 16px; font-weight: 600;">With Vasuli, you can:</p>
                            <ul style="margin: 0; padding: 0 0 0 20px; color: #4b5563; font-size: 15px; line-height: 1.8;">
                              <li>Split bills and expenses easily</li>
                              <li>Track who owes what in real-time</li>
                              <li>Settle up with friends seamlessly</li>
                              <li>Create groups for trips and events</li>
                            </ul>
                          </div>

                          <!-- CTA Button -->
                          <table width="100%" cellpadding="0" cellspacing="0" style="margin: 30px 0;">
                            <tr>
                              <td align="center">
                                <a href="${joinUrl}" style="display: inline-block; background: linear-gradient(135deg, #2DD4BF 0%, #22C55E 100%); color: #ffffff; text-decoration: none; padding: 16px 40px; border-radius: 12px; font-size: 16px; font-weight: 600; box-shadow: 0 4px 6px rgba(45, 212, 191, 0.3);">
                                  Join Vasuli
                                </a>
                              </td>
                            </tr>
                          </table>

                          <p style="margin: 20px 0 0 0; color: #6b7280; font-size: 14px; line-height: 1.6;">
                            Start splitting expenses with ${inviter} and keep track of shared costs effortlessly.
                          </p>
                        </td>
                      </tr>

                      <!-- Footer -->
                      <tr>
                        <td style="background-color: #f9fafb; padding: 30px; text-align: center; border-top: 1px solid #e5e7eb;">
                          <p style="margin: 0 0 10px 0; color: #6b7280; font-size: 14px;">
                            This invitation was sent by ${inviter}
                          </p>
                          <p style="margin: 0; color: #9ca3af; font-size: 12px;">
                            © 2026 Vasuli. All rights reserved.
                          </p>
                        </td>
                      </tr>
                    </table>
                  </td>
                </tr>
              </table>
            </body>
          </html>
        `,
  };
}

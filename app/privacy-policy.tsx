import { BulletPoint, ContactEmail, LegalPage, Paragraph, Section } from '@/components/settings/legal-page';

export default function PrivacyPolicyScreen() {
  return (
    <LegalPage title="Privacy Policy" lastUpdated="September 9, 2026" contentPaddingTop={20}>
      <Section title="Introduction">
        <Paragraph>
          Welcome to Vasuli. We are committed to protecting your privacy and ensuring the security of your personal information. This Privacy Policy explains how we collect, use, disclose, and safeguard your information when you use our mobile application.
        </Paragraph>
      </Section>

      <Section title="Information We Collect">
        <Paragraph>
          We collect information that you provide directly to us, including:
        </Paragraph>
        <BulletPoint text="Account information (name, email address, phone number)" />
        <BulletPoint text="Profile information (profile picture, display name)" />
        <BulletPoint text="Expense and transaction data you enter into the app" />
        <BulletPoint text="Group and friend information you create or join" />
        <BulletPoint text="Feedback you submit, including an optional subject, reply email, and up to three pictures, plus your app version, device platform and model, operating system version, language, and the screen you sent it from" />
        <BulletPoint text="Device information and usage data" />
      </Section>

      <Section title="How We Use Your Information">
        <Paragraph>
          We use the information we collect to:
        </Paragraph>
        <BulletPoint text="Provide, maintain, and improve our services" />
        <BulletPoint text="Process and track shared expenses between users" />
        <BulletPoint text="Send you notifications about expense activities" />
        <BulletPoint text="Respond to your comments, questions, and requests" />
        <BulletPoint text="Monitor and analyze trends, usage, and activities" />
        <BulletPoint text="Detect, investigate, and prevent fraudulent transactions" />
      </Section>

      <Section title="Data Storage and Security">
        <Paragraph>
          Your data is stored securely in the cloud using Supabase, our backend service provider. Supabase employs industry-standard security measures including encrypted data transmission, secure PostgreSQL database storage, and regular security audits.
        </Paragraph>
        <Paragraph>
          Session data is stored locally on your device using secure encrypted storage to keep you logged in between app sessions.
        </Paragraph>
      </Section>

      <Section title="Feedback">
        <Paragraph>
          Feedback and optional pictures are stored privately for one year, then removed by a daily cleanup. Your feedback category, subject, message, reply email if you give one, and the device details listed above are emailed to the maintainers and may remain in email after the database record is deleted. Pictures are not included in those emails. Your account ID is not stored with feedback. To limit abuse, your account ID is retained separately for abuse prevention and removed by an hourly cleanup after one hour. Contact support if you need help with feedback you submitted.
        </Paragraph>
      </Section>

      <Section title="Information Sharing">
        <Paragraph>
          We do not sell, trade, or rent your personal information to third parties. We may share your information only in the following circumstances:
        </Paragraph>
        <BulletPoint text="With other users you choose to share expenses with" />
        <BulletPoint text="With service providers who assist in our operations" />
        <BulletPoint text="If required by law or to protect our rights" />
        <BulletPoint text="In connection with a merger or acquisition" />
      </Section>

      <Section title="Product Analytics">
        <Paragraph>
          We use PostHog to understand how Vasuli is used so we can fix friction and improve the product. Analytics collection starts only after you sign in, is disabled while you are signed out, and never blocks expenses, invitations, balances, or settlements if analytics is unavailable.
        </Paragraph>
        <BulletPoint text="Events measured: authenticated app sessions, account creation, group creation and joins, invitations sent and accepted, expense form starts, creation, updates, deletion and categorized failures, settlement starts, completions, reversals, cancellations and categorized failures, and group views." />
        <BulletPoint text="Identifiers are pseudonymous: your account and group identifiers are replaced on-device with one-way hashes before sending. Your name, email, phone number, expense descriptions, exact amounts, and authentication data are never included." />
        <BulletPoint text="Limited context is attached to events: platform, app version, group-size bucket (never exact membership), expense input method, currency code, failure category, and release information (build, channel, update). Automatic location lookup is disabled and session replay is off." />
        <BulletPoint text="Data region: analytics events are processed in PostHog's US region. Retention follows the retention period configured for our PostHog project and is reviewed at least annually." />
        <BulletPoint text="Opt-out: you can disable product analytics on a device at any time from Profile → Settings → Product Analytics. Your choice is stored on that device and survives sign-out and sign-in." />
        <BulletPoint text="Deletion: deleting your Vasuli account also requests deletion of its identified analytics data. If the request cannot be completed immediately, it is retried through an authorized server-side path." />
      </Section>

      <Section title="Your Rights">
        <Paragraph>
          You have the right to:
        </Paragraph>
        <BulletPoint text="Access and update your personal information" />
        <BulletPoint text="Delete your account and associated data" />
        <BulletPoint text="Opt out of promotional communications" />
        <BulletPoint text="Request a copy of your data" />
      </Section>

      <Section title="Children's Privacy">
        <Paragraph>
          Our service is not intended for children under 13 years of age. We do not knowingly collect personal information from children under 13. If you are a parent or guardian and believe your child has provided us with personal information, please contact us.
        </Paragraph>
      </Section>

      <Section title="Changes to This Policy">
        <Paragraph>
          We may update this Privacy Policy from time to time. We will notify you of any changes by posting the new Privacy Policy on this page and updating the last updated date.
        </Paragraph>
      </Section>

      <Section title="Contact Us">
        <Paragraph>
          If you have any questions about this Privacy Policy, please contact us at:
        </Paragraph>
        <ContactEmail />
      </Section>
    </LegalPage>
  );
}

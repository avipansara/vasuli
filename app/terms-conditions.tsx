import { BulletPoint, ContactEmail, LegalPage, Paragraph, Section } from '@/components/settings/legal-page';

export default function TermsConditionsScreen() {
  return (
    <LegalPage title="Terms & Conditions" lastUpdated="January 16, 2026">
      <Section title="Agreement to Terms">
        <Paragraph>
          By downloading, installing, or using Vasuli, you agree to be bound by these Terms and Conditions. If you do not agree to these terms, please do not use the application.
        </Paragraph>
      </Section>

      <Section title="Description of Service">
        <Paragraph>
          Vasuli is a mobile application designed to help users track and split expenses with friends and groups. The app allows you to:
        </Paragraph>
        <BulletPoint text="Create and manage expense groups" />
        <BulletPoint text="Add and track shared expenses" />
        <BulletPoint text="Calculate balances between friends" />
        <BulletPoint text="Settle debts and track payments" />
      </Section>

      <Section title="User Accounts">
        <Paragraph>
          To use Vasuli, you must create an account. You are responsible for:
        </Paragraph>
        <BulletPoint text="Maintaining the confidentiality of your account credentials" />
        <BulletPoint text="All activities that occur under your account" />
        <BulletPoint text="Providing accurate and complete information" />
        <BulletPoint text="Notifying us of any unauthorized use of your account" />
      </Section>

      <Section title="Acceptable Use">
        <Paragraph>
          You agree not to:
        </Paragraph>
        <BulletPoint text="Use the app for any illegal or unauthorized purpose" />
        <BulletPoint text="Attempt to gain unauthorized access to our systems" />
        <BulletPoint text="Interfere with or disrupt the app or servers" />
        <BulletPoint text="Upload malicious code or content" />
        <BulletPoint text="Harass, abuse, or harm other users" />
        <BulletPoint text="Use the app to send spam or unsolicited messages" />
      </Section>

      <Section title="Financial Disclaimer">
        <Paragraph>
          Vasuli is an expense tracking tool only. We do not process payments, transfer money, or provide financial services. Any actual money transfers between users must be conducted through separate payment methods. We are not responsible for any financial disputes between users.
        </Paragraph>
      </Section>

      <Section title="Intellectual Property">
        <Paragraph>
          The Vasuli app, including its design, features, and content, is owned by us and protected by intellectual property laws. You may not copy, modify, distribute, or reverse engineer any part of the application without our written consent.
        </Paragraph>
      </Section>

      <Section title="Limitation of Liability">
        <Paragraph>
          To the maximum extent permitted by law, Vasuli and its developers shall not be liable for any indirect, incidental, special, consequential, or punitive damages resulting from your use of the application. This includes but is not limited to:
        </Paragraph>
        <BulletPoint text="Loss of data or information" />
        <BulletPoint text="Financial losses from expense miscalculations" />
        <BulletPoint text="Disputes between users" />
        <BulletPoint text="Service interruptions or downtime" />
      </Section>

      <Section title="Termination">
        <Paragraph>
          We reserve the right to suspend or terminate your account at any time for violations of these terms or for any other reason at our discretion. You may also delete your account at any time through the app settings.
        </Paragraph>
      </Section>

      <Section title="Changes to Terms">
        <Paragraph>
          We may modify these Terms and Conditions at any time. Continued use of the app after changes constitutes acceptance of the new terms. We will notify users of significant changes through the app or via email.
        </Paragraph>
      </Section>

      <Section title="Governing Law">
        <Paragraph>
          These terms shall be governed by and construed in accordance with applicable laws. Any disputes arising from these terms or your use of the app shall be resolved through appropriate legal channels.
        </Paragraph>
      </Section>

      <Section title="Contact Us">
        <Paragraph>
          If you have any questions about these Terms and Conditions, please contact us at:
        </Paragraph>
        <ContactEmail />
      </Section>
    </LegalPage>
  );
}

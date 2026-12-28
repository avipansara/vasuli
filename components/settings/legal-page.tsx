import { ThemedText } from '@/components/themed-text';
import { NavigationHeader } from '@/components/ui/screen-header';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { LinearGradient } from 'expo-linear-gradient';
import { router } from 'expo-router';
import type { ReactNode } from 'react';
import { ScrollView, StyleSheet, View } from 'react-native';

interface LegalPageProps {
  title: string;
  lastUpdated: string;
  contentPaddingTop?: number;
  children: ReactNode;
}

export function LegalPage({ title, lastUpdated, contentPaddingTop, children }: LegalPageProps) {
  const { gradients, colors } = useThemeColors();

  return (
    <LinearGradient colors={gradients.screenBackground} style={styles.container}>
      <NavigationHeader title={title} onBack={() => router.back()} />
      <ScrollView
        style={styles.scrollView}
        contentContainerStyle={[styles.content, { paddingTop: contentPaddingTop }]}
        showsVerticalScrollIndicator={false}>
        <ThemedText style={[styles.lastUpdated, { color: colors.textSecondary }]}>
          Last updated: {lastUpdated}
        </ThemedText>

        {children}

        <View style={styles.bottomSpacer} />
      </ScrollView>
    </LinearGradient>
  );
}

export function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View style={styles.section}>
      <ThemedText style={styles.sectionTitle}>{title}</ThemedText>
      {children}
    </View>
  );
}

export function Paragraph({ children }: { children: ReactNode }) {
  const { colors } = useThemeColors();
  return <ThemedText style={[styles.paragraph, { color: colors.textSecondary }]}>{children}</ThemedText>;
}

export function BulletPoint({ text }: { text: string }) {
  const { colors } = useThemeColors();
  return (
    <View style={styles.bulletPoint}>
      <ThemedText style={[styles.bullet, { color: colors.textSecondary }]}>•</ThemedText>
      <ThemedText style={[styles.bulletText, { color: colors.textSecondary }]}>{text}</ThemedText>
    </View>
  );
}

export function ContactEmail() {
  const { colors } = useThemeColors();
  return (
    <ThemedText style={[styles.contactInfo, { color: colors.accent }]}>
      support@split-space.com
    </ThemedText>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollView: {
    flex: 1,
  },
  content: {
    paddingHorizontal: 20,
    paddingBottom: 40,
  },
  lastUpdated: {
    fontSize: 14,
    marginBottom: 24,
    fontStyle: 'italic',
  },
  section: {
    marginBottom: 24,
  },
  sectionTitle: {
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 12,
  },
  paragraph: {
    fontSize: 15,
    lineHeight: 24,
    marginBottom: 12,
  },
  bulletPoint: {
    flexDirection: 'row',
    marginBottom: 8,
    paddingLeft: 8,
  },
  bullet: {
    fontSize: 15,
    marginRight: 8,
  },
  bulletText: {
    fontSize: 15,
    lineHeight: 22,
    flex: 1,
  },
  contactInfo: {
    fontSize: 15,
    fontWeight: '600',
    marginTop: 8,
  },
  bottomSpacer: {
    height: 40,
  },
});

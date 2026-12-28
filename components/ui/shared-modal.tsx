import {
  ACCENT_TEAL,
  BG_ICON_DARK,
  BG_ICON_LIGHT
} from '@/constants/theme';
import { usePlatformSafeAreaInsets } from '@/hooks/use-platform-safe-area-insets';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { LinearGradient } from 'expo-linear-gradient';
import React from 'react';
import {
  KeyboardAvoidingView,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  View
} from 'react-native';
import { ThemedText } from '../themed-text';
import { IconSymbol, IconSymbolName } from './icon-symbol';
import { ThemedButton } from './themed-button';
import { ThemedIconButton } from './themed-icon-button';

interface SharedModalProps {
  visible: boolean;
  onClose: () => void;
  title: string;
  subtitle: string;
  icon: IconSymbolName;
  children?: React.ReactNode;
  bodyContent?: React.ReactNode;
  footerContent?: React.ReactNode;
  submitLabel?: string;
  submitIcon?: IconSymbolName;
  onSubmit?: () => void;
  submitDisabled?: boolean;
  submitLoading?: boolean;
  headerStyle?: 'default' | 'centered';
  submitBadge?: string | number;
  scrollTestID?: string;
}

export function SharedModal({
  visible,
  onClose,
  title,
  subtitle,
  icon,
  children,
  bodyContent,
  footerContent,
  submitLabel,
  submitIcon = 'plus.circle.fill',
  submitDisabled = false,
  submitLoading = false,
  onSubmit,
  headerStyle = 'default',
  submitBadge,
  scrollTestID,
}: SharedModalProps) {
  const { colors, gradients, isDark } = useThemeColors();
  const insets = usePlatformSafeAreaInsets();
  // Android draws the modal under the status bar, so clear it by its real height.
  const androidTopInset = Platform.OS === 'android' ? { paddingTop: insets.top + 12 } : undefined;

  const headerContent = (
    <View style={styles.headerContent}>
      <View
        style={[
          styles.iconContainer,
          { backgroundColor: isDark ? BG_ICON_DARK : BG_ICON_LIGHT },
        ]}>
        <IconSymbol
          size={40}
          name={icon}
          color={isDark ? ACCENT_TEAL : colors.tint}
        />
      </View>
      <View>
        <ThemedText
          type="title"
          style={[styles.title, !isDark && { color: colors.text }]}>
          {title}
        </ThemedText>
        <ThemedText
          style={[
            styles.subtitle,
            { color: colors.textSecondary },
          ]}>
          {subtitle}
        </ThemedText>
      </View>
    </View>
  );
  const closeButton = (
    <ThemedIconButton
      name="xmark"
      onPress={onClose}
      size={20}
      variant="ghost"
      shape="circle"
      accessibilityLabel="Close modal"
    />
  );

  return (
    <Modal
      visible={visible}
      animationType="slide"
      presentationStyle="fullScreen"
      onRequestClose={onClose}>
      <LinearGradient colors={gradients.screenBackground} style={styles.container}>
        <KeyboardAvoidingView
          behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
          style={styles.keyboard}>
          {headerStyle === 'centered' ? (
            <View style={[styles.centeredHeader, androidTopInset, { borderBottomColor: isDark ? 'rgba(255,255,255,0.06)' : 'rgba(0,0,0,0.06)' }]}>
              {closeButton}
              <ThemedText style={[styles.centeredTitle, { color: colors.text }]}>
                {title}
              </ThemedText>
              <View style={{ width: 36 }} />
            </View>
          ) : (
            <View style={[styles.header, androidTopInset]}>
              {closeButton}
            </View>
          )}

          {bodyContent ? (
            <View style={styles.bodyContent}>
              {headerStyle !== 'centered' && headerContent}
              {bodyContent}
            </View>
          ) : (
            <ScrollView
              testID={scrollTestID}
              style={styles.scrollView}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={styles.scrollContent}
              keyboardShouldPersistTaps="handled">
              {headerStyle !== 'centered' && headerContent}
              {children}
            </ScrollView>
          )}

          {(onSubmit || footerContent) && (
            <View
              style={[
                styles.footer,
                { borderTopColor: isDark ? 'rgba(45, 212, 191, 0.15)' : colors.border },
              ]}>
              {footerContent || (
                <ThemedButton
                  label={submitLabel || ''}
                  onPress={onSubmit || (() => {})}
                  disabled={submitDisabled}
                  loading={submitLoading}
                  icon={submitIcon}
                  badge={submitBadge}
                />
              )}
            </View>
          )}
        </KeyboardAvoidingView>
      </LinearGradient>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboard: {
    flex: 1,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'flex-end',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: 60,
    paddingBottom: 8,
  },
  scrollContent: {
    paddingHorizontal: 24,
    paddingBottom: 24,
  },
  scrollView: {
    flex: 1,
  },
  headerContent: {
    alignItems: 'center',
    marginBottom: 32,
  },
  iconContainer: {
    width: 60,
    height: 60,
    borderRadius: 24,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 16,
  },
  title: {
    fontSize: 28,
    fontWeight: '700',
    marginBottom: 8,
    textAlign: 'center',
  },
  subtitle: {
    fontSize: 15,
    textAlign: 'center',
    lineHeight: 22,
  },
  bodyContent: {
    flex: 1,
    paddingHorizontal: 24,
  },
  footer: {
    padding: 20,
    paddingBottom: 36,
    borderTopWidth: 1,
  },
  centeredHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 20,
    paddingTop: Platform.OS === 'ios' ? 60 : 24,
    paddingBottom: 16,
    borderBottomWidth: StyleSheet.hairlineWidth,
  },
  centeredTitle: {
    fontSize: 20,
    fontWeight: '700',
  },
});

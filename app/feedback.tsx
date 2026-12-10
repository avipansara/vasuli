import { FeedbackForm } from '@/components/feedback-form';
import { ThemedIconButton } from '@/components/ui/themed-icon-button';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { router, useLocalSearchParams, usePreventRemove } from 'expo-router';
import React, { useState } from 'react';
import { Alert, KeyboardAvoidingView, Platform, ScrollView, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

const SOURCE = /^[a-z0-9-]{1,40}$/;

export default function FeedbackScreen() {
  const { feedback } = useThemeColors();
  const insets = useSafeAreaInsets();
  const { source } = useLocalSearchParams<{ source?: string }>();
  const [dirty, setDirty] = useState(false);

  usePreventRemove(dirty, ({ repeat }) => {
    Alert.alert('Discard feedback?', 'What you’ve written won’t be sent.', [
      { text: 'Keep editing', style: 'cancel' },
      { text: 'Discard', style: 'destructive', onPress: () => { setDirty(false); repeat(); } },
    ]);
  });

  return (
    <KeyboardAvoidingView
      style={[styles.container, { backgroundColor: feedback.sheetBackground }]}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView
        contentContainerStyle={[styles.content, { paddingBottom: insets.bottom + 24 }]}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="interactive"
        showsVerticalScrollIndicator={false}>
        <FeedbackForm
          sourceScreen={source && SOURCE.test(source) ? source : 'unknown'}
          onDirtyChange={setDirty}
          onDone={() => router.back()}
          headerAccessory={
            <ThemedIconButton name="xmark" accessibilityLabel="Close" testID="feedback-close" onPress={() => router.back()} />
          }
        />
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { paddingHorizontal: 20, paddingTop: 24 },
});

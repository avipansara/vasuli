import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { SegmentedControl } from '@/components/ui/segmented-control';
import { ThemedButton } from '@/components/ui/themed-button';
import { ThemedInput } from '@/components/ui/themed-input';
import { useAuth } from '@/contexts/auth-context-otp';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { getFeedbackContext, getFeedbackOsName, prepareFeedbackPicture } from '@/lib/feedback-context';
import {
  FEEDBACK_CATEGORIES,
  FeedbackSendError,
  MAX_FEEDBACK_MESSAGE_LENGTH,
  MAX_FEEDBACK_PICTURES,
  MAX_FEEDBACK_SUBJECT_LENGTH,
  feedbackPictureBytes,
  MAX_FEEDBACK_PICTURE_BYTES,
  submitFeedback,
  validateFeedbackDraft,
  type FeedbackCategory,
  type FeedbackPicture,
} from '@/services/feedback-service';
import { getVisibleEmail } from '@/utils/validation';
import * as Crypto from 'expo-crypto';
import * as Haptics from 'expo-haptics';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import React, { useEffect, useRef, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo,
  ActivityIndicator,
  Pressable,
  StyleSheet,
  TextInput,
  View,
  type TextInputInstance,
} from 'react-native';

const MESSAGE_COUNTER_THRESHOLD = MAX_FEEDBACK_MESSAGE_LENGTH - 500;

interface FeedbackFormProps {
  /** Short route name sent with the feedback, e.g. `profile`. */
  sourceScreen: string;
  /** Shown to the right of the title, e.g. a close button in a sheet. */
  headerAccessory?: ReactNode;
  /** Called by Done after sending. */
  onDone: () => void;
  /** Reports whether closing now would discard something the person wrote. */
  onDirtyChange?: (dirty: boolean) => void;
}

export function FeedbackForm({ sourceScreen, headerAccessory, onDone, onDirtyChange }: FeedbackFormProps) {
  const { colors, feedback: theme } = useThemeColors();
  const { user } = useAuth();
  const accountEmail = getVisibleEmail(user?.email);
  const messageRef = useRef<TextInputInstance>(null);

  const [category, setCategory] = useState<FeedbackCategory>('problem');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [email, setEmail] = useState('');
  const [pictures, setPictures] = useState<FeedbackPicture[]>([]);
  const [submissionId, setSubmissionId] = useState(() => Crypto.randomUUID());
  const [error, setError] = useState('');
  const [addingPictures, setAddingPictures] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sentTo, setSentTo] = useState<string | null | undefined>(undefined);

  const sent = sentTo !== undefined;
  const dirty = !sent && Boolean(subject.trim() || message.trim() || email.trim() || pictures.length);
  const selected = FEEDBACK_CATEGORIES.find(item => item.value === category) ?? FEEDBACK_CATEGORIES[0];

  useEffect(() => { onDirtyChange?.(dirty); }, [dirty, onDirtyChange]);

  // Any edit makes this a new submission; resending an unchanged one is deduplicated by id.
  const changed = () => { setSubmissionId(Crypto.randomUUID()); setError(''); };

  const showError = (text: string) => {
    setError(text);
    AccessibilityInfo.announceForAccessibility(text);
  };

  const addPictures = async () => {
    const remaining = MAX_FEEDBACK_PICTURES - pictures.length;
    if (remaining <= 0) return;
    try {
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsMultipleSelection: remaining > 1,
        selectionLimit: remaining,
        quality: 1,
      });
      if (result.canceled) return;
      setAddingPictures(true);
      const prepared: FeedbackPicture[] = [];
      for (const asset of result.assets.slice(0, remaining)) {
        prepared.push(await prepareFeedbackPicture(asset.uri, asset.width, asset.height));
      }
      const next = [...pictures, ...prepared];
      if (feedbackPictureBytes(next) > MAX_FEEDBACK_PICTURE_BYTES) {
        showError('These pictures are too large together. Try fewer pictures.');
        return;
      }
      changed();
      setPictures(next);
    } catch {
      showError('Couldn’t add that picture. Please try another one.');
    } finally {
      setAddingPictures(false);
    }
  };

  const removePicture = (index: number) => {
    changed();
    setPictures(current => current.filter((_, i) => i !== index));
  };

  const send = async () => {
    const draft = { id: submissionId, category, subject, message, replyEmail: email, pictures, sourceScreen };
    const problem = validateFeedbackDraft(draft);
    if (problem) { showError(problem); return; }
    setBusy(true);
    setError('');
    try {
      await submitFeedback(draft, getFeedbackContext());
      void Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success).catch(() => undefined);
      setSentTo(email.trim() || null);
    } catch (sendError) {
      showError(sendError instanceof FeedbackSendError && sendError.reason === 'rate-limited'
        ? 'You’ve sent a lot of feedback in the last hour. Please try again later. Your message is still here.'
        : 'Couldn’t send your feedback. Check your connection and try again. Your message is still here.');
    } finally {
      setBusy(false);
    }
  };

  const title = (text: string) => (
    <View style={styles.titleRow}>
      <ThemedText accessibilityRole="header" style={[styles.title, { color: colors.text }]}>{text}</ThemedText>
      {headerAccessory}
    </View>
  );

  if (sent) {
    return (
      <View style={styles.form} testID="feedback-sent">
        {title('Thanks for your feedback')}
        <View style={[styles.successIcon, { backgroundColor: theme.successSurface }]}>
          <IconSymbol name="checkmark.circle.fill" size={32} color={theme.successIcon} />
        </View>
        <ThemedText style={[styles.successBody, { color: colors.textSecondary }]}>
          {sentTo
            ? `It’s with the Vasuli team. If we need more details, we’ll reply to ${sentTo}.`
            : 'It’s with the Vasuli team. It was sent without an email, so we can’t reply to it.'}
        </ThemedText>
        <ThemedButton label="Done" onPress={onDone} />
      </View>
    );
  }

  const inputColors = { color: colors.text };
  const disabled = busy;

  return (
    <View style={styles.form}>
      {title('Send feedback')}

      <View style={[styles.group, { backgroundColor: theme.groupSurface, borderColor: theme.divider }]}>
        <SegmentedControl
          options={FEEDBACK_CATEGORIES}
          value={category}
          onChange={value => { changed(); setCategory(value); }}
          accessibilityLabel="Feedback type"
          disabled={disabled}
          testID="feedback-category"
          style={styles.segments}
        />
        <View style={[styles.divider, { backgroundColor: theme.divider }]} />
        <TextInput
          testID="feedback-subject"
          accessibilityLabel="Subject, optional"
          placeholder={selected.subjectPlaceholder}
          placeholderTextColor={colors.textSecondary}
          value={subject}
          editable={!disabled}
          maxLength={MAX_FEEDBACK_SUBJECT_LENGTH}
          returnKeyType="next"
          submitBehavior="submit"
          onSubmitEditing={() => messageRef.current?.focus()}
          onChangeText={value => { changed(); setSubject(value); }}
          style={[styles.subjectInput, inputColors]}
        />
        <View style={[styles.divider, { backgroundColor: theme.divider }]} />
        <TextInput
          ref={messageRef}
          testID="feedback-message"
          accessibilityLabel="Message"
          placeholder={selected.messagePlaceholder}
          placeholderTextColor={colors.textSecondary}
          value={message}
          editable={!disabled}
          multiline
          maxLength={MAX_FEEDBACK_MESSAGE_LENGTH}
          onChangeText={value => { changed(); setMessage(value); }}
          style={[styles.messageInput, inputColors]}
        />
        {message.length >= MESSAGE_COUNTER_THRESHOLD && (
          <ThemedText style={[styles.counter, { color: colors.textSecondary }]}>
            {message.length} / {MAX_FEEDBACK_MESSAGE_LENGTH}
          </ThemedText>
        )}
      </View>

      <View style={styles.section}>
        <View style={styles.sectionHeader}>
          <ThemedText style={[styles.sectionLabel, { color: colors.textSecondary }]}>Pictures</ThemedText>
          <ThemedText style={[styles.sectionMeta, { color: colors.textSecondary }]}>Optional · up to {MAX_FEEDBACK_PICTURES}</ThemedText>
        </View>
        <View style={styles.tiles}>
          {pictures.map((picture, index) => (
            <View key={picture.uri} style={[styles.tile, { backgroundColor: theme.tileSurface, borderColor: theme.tileBorder }]}>
              <Image source={{ uri: picture.uri }} style={StyleSheet.absoluteFill} contentFit="cover" accessibilityLabel={`Picture ${index + 1}`} />
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={`Remove picture ${index + 1}`}
                disabled={disabled}
                hitSlop={10}
                onPress={() => removePicture(index)}
                style={[styles.removeBadge, { backgroundColor: theme.removeBadge }]}>
                <IconSymbol name="xmark" size={14} color={theme.removeBadgeIcon} />
              </Pressable>
            </View>
          ))}
          {pictures.length < MAX_FEEDBACK_PICTURES && (
            <Pressable
              testID="feedback-add-picture"
              accessibilityRole="button"
              accessibilityLabel="Add pictures"
              accessibilityState={{ disabled: disabled || addingPictures, busy: addingPictures }}
              disabled={disabled || addingPictures}
              onPress={() => void addPictures()}
              style={({ pressed }) => [styles.tile, styles.addTile, { backgroundColor: theme.tileSurface, borderColor: theme.tileBorder }, pressed && styles.pressed]}>
              {addingPictures ? (
                <ActivityIndicator color={theme.tileIcon} />
              ) : (
                <>
                  <IconSymbol name="plus" size={26} color={theme.tileIcon} />
                  <ThemedText style={[styles.addLabel, { color: colors.text }]}>Add</ThemedText>
                </>
              )}
            </Pressable>
          )}
        </View>
        <ThemedText style={[styles.note, { color: colors.textSecondary }]}>
          Screenshots can show names and balances. Check them before you send.
        </ThemedText>
      </View>

      <View style={styles.section}>
        <ThemedInput
          testID="feedback-email"
          accessibilityLabel="Email for a reply, optional"
          placeholder="Email for a reply (optional)"
          keyboardType="email-address"
          textContentType="emailAddress"
          autoComplete="email"
          autoCapitalize="none"
          autoCorrect={false}
          value={email}
          editable={!disabled}
          onChangeText={value => { changed(); setEmail(value); }}
          containerStyle={{ minHeight: 54, borderRadius: 16, backgroundColor: theme.groupSurface, borderColor: theme.divider }}
        />
        {!email && accountEmail && (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={`Use ${accountEmail} for a reply`}
            disabled={disabled}
            onPress={() => { changed(); setEmail(accountEmail); }}
            style={({ pressed }) => [styles.useEmail, pressed && styles.pressed]}>
            <IconSymbol name="envelope" size={16} color={colors.tint} />
            <ThemedText numberOfLines={1} style={[styles.useEmailLabel, { color: colors.tint }]}>Use {accountEmail}</ThemedText>
          </Pressable>
        )}
        <ThemedText style={[styles.note, { color: colors.textSecondary }]}>
          {email.trim()
            ? 'We’ll only use this email to reply to this feedback.'
            : 'With an email, the team can reply. Without one, your feedback is anonymous.'}
        </ThemedText>
      </View>

      <ThemedText style={[styles.note, { color: colors.textSecondary }]}>
        When you tap Send, Vasuli sends your message, the pictures above, the app version, your device’s model, {getFeedbackOsName()} version and language, and the screen you opened this from. It isn’t linked to your account. Feedback is stored for one year, and the team receives the text by email.
      </ThemedText>

      {!!error && (
        <View accessibilityLiveRegion="polite" style={styles.errorRow}>
          <IconSymbol name="exclamationmark.triangle.fill" size={16} color={theme.errorText} />
          <ThemedText style={[styles.errorText, { color: theme.errorText }]}>{error}</ThemedText>
        </View>
      )}

      <ThemedButton label="Send" loading={busy} disabled={!message.trim() || addingPictures} onPress={() => void send()} />
    </View>
  );
}

const styles = StyleSheet.create({
  form: { gap: 20 },
  titleRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: 12, minHeight: 44 },
  title: { flex: 1, fontSize: 24, lineHeight: 30, fontFamily: 'Manrope_700Bold' },
  group: { borderRadius: 20, borderWidth: StyleSheet.hairlineWidth, paddingTop: 12, overflow: 'hidden' },
  segments: { marginHorizontal: 12, marginBottom: 12 },
  divider: { height: StyleSheet.hairlineWidth },
  subjectInput: { minHeight: 52, paddingHorizontal: 16, fontSize: 17, fontFamily: 'Manrope_600SemiBold' },
  messageInput: { minHeight: 150, paddingHorizontal: 16, paddingTop: 14, paddingBottom: 16, fontSize: 16, lineHeight: 23, fontFamily: 'Manrope_400Regular', textAlignVertical: 'top' },
  counter: { alignSelf: 'flex-end', paddingHorizontal: 16, paddingBottom: 12, fontSize: 13 },
  section: { gap: 10 },
  sectionHeader: { flexDirection: 'row', alignItems: 'baseline', justifyContent: 'space-between', paddingHorizontal: 4 },
  sectionLabel: { fontSize: 15, fontFamily: 'Manrope_600SemiBold' },
  sectionMeta: { fontSize: 13 },
  tiles: { flexDirection: 'row', gap: 12 },
  tile: { width: 92, height: 120, borderRadius: 16, borderWidth: StyleSheet.hairlineWidth, overflow: 'hidden' },
  addTile: { alignItems: 'center', justifyContent: 'center', gap: 6 },
  addLabel: { fontSize: 15, fontFamily: 'Manrope_500Medium' },
  removeBadge: { position: 'absolute', top: 6, right: 6, width: 28, height: 28, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  note: { fontSize: 14, lineHeight: 20, paddingHorizontal: 4 },
  useEmail: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', gap: 6, minHeight: 44, paddingHorizontal: 4 },
  useEmailLabel: { fontSize: 15, fontFamily: 'Manrope_600SemiBold', flexShrink: 1 },
  errorRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 8, paddingHorizontal: 4 },
  errorText: { flex: 1, fontSize: 14, lineHeight: 20 },
  successIcon: { width: 56, height: 56, borderRadius: 28, alignItems: 'center', justifyContent: 'center' },
  successBody: { fontSize: 16, lineHeight: 23 },
  pressed: { opacity: 0.7 },
});

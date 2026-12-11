import { ThemedText } from '@/components/themed-text';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Skeleton } from '@/components/ui/skeleton';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { Group, User } from '@/types/database';
import {
  buildSplitPickerSections,
  isFriendInDraft,
  sameSplitTarget,
  selectGroupInDraft,
  splitTargetKey,
  toggleFriendInDraft,
  type SplitTarget,
} from '@/utils/split-target';
import { getVisibleEmail } from '@/utils/validation';
import { useMemo, useState, type ReactNode } from 'react';
import { Modal, Platform, ScrollView, StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

export type SplitWithPickerProps = {
  initialTarget: SplitTarget | null;
  recents: SplitTarget[];
  groups: Group[];
  friends: User[];
  loading: boolean;
  onApply: (target: SplitTarget) => void;
  onClose: () => void;
  onAddFriend: () => void;
  /** Behind the pinned header, so rows scroll under it cleanly. */
  backgroundColor: string;
};

/**
 * The "Split with" sheet: one search across recent choices, groups, and
 * friends. A group is a single choice; friends can be combined. Nothing
 * changes on the expense until Done.
 */
export function SplitWithPicker({
  initialTarget,
  recents,
  groups,
  friends,
  loading,
  onApply,
  onClose,
  onAddFriend,
  backgroundColor,
}: SplitWithPickerProps) {
  const { colors, settle } = useThemeColors();
  const [draft, setDraft] = useState<SplitTarget | null>(initialTarget);
  const [query, setQuery] = useState('');
  const selectedFriendIds = draft?.kind === 'friends' ? draft.friendIds : [];
  const sections = useMemo(
    () => buildSplitPickerSections({ query, recents, groups, friends, selectedFriendIds }),
    // Selected friends float to the top only when the sheet opens or the search changes, so rows don't jump while tapping.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [query, recents, groups, friends],
  );
  const searching = query.trim().length > 0;
  const nothingToChoose = !loading && groups.length === 0 && friends.length === 0;
  const noMatches = !loading && searching && sections.recent.length === 0 &&
    sections.groups.length === 0 && sections.friends.length === 0;

  const done = () => {
    if (draft) onApply(draft);
  };

  return (
    // The scroll view is the root: an iOS form sheet sizes and scrolls its first scroll view.
    <ScrollView
      testID="split-with-scroll"
      style={[styles.container, { backgroundColor }]}
      contentContainerStyle={styles.listContent}
      stickyHeaderIndices={[0]}
      keyboardShouldPersistTaps="handled"
      keyboardDismissMode="on-drag"
      automaticallyAdjustKeyboardInsets>
      <View style={[styles.top, { backgroundColor }]}>
        <View style={styles.header}>
          <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cancel" onPress={onClose} style={styles.headerButton}>
            <ThemedText style={[styles.headerButtonText, { color: colors.textSecondary }]}>Cancel</ThemedText>
          </TouchableOpacity>
          <ThemedText accessibilityRole="header" style={[styles.title, { color: colors.text }]}>Split with</ThemedText>
          <TouchableOpacity
            testID="split-with-done-button"
            accessibilityRole="button"
            accessibilityLabel="Done"
            accessibilityState={{ disabled: !draft }}
            disabled={!draft}
            onPress={done}
            style={[styles.headerButton, styles.headerButtonEnd]}>
            <ThemedText style={[styles.headerButtonText, styles.done, { color: draft ? settle.accentText : colors.textSecondary }]}>
              Done
            </ThemedText>
          </TouchableOpacity>
        </View>

        {!nothingToChoose && (
          <View style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border }]}>
            <IconSymbol name="magnifyingglass" size={18} color={colors.textSecondary} />
            <TextInput
              testID="split-with-search-input"
              accessibilityLabel="Search groups and friends"
              style={[styles.searchInput, { color: colors.text }]}
              value={query}
              onChangeText={setQuery}
              placeholder="Search groups and friends"
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              returnKeyType="search"
            />
            {query.length > 0 && (
              <TouchableOpacity accessibilityRole="button" accessibilityLabel="Clear search" onPress={() => setQuery('')} style={styles.clear}>
                <IconSymbol name="xmark.circle.fill" size={18} color={colors.textSecondary} />
              </TouchableOpacity>
            )}
          </View>
        )}
      </View>

      {loading ? (
        <View style={styles.skeletons}>
          {Array.from({ length: 5 }).map((_, index) => (
            <View key={index} style={styles.skeletonRow}>
              <Skeleton width={40} height={40} borderRadius={20} />
              <Skeleton width={160} height={16} />
            </View>
          ))}
        </View>
      ) : nothingToChoose ? (
        <Message icon="person.2" text="Add a friend or create a group to split an expense." />
      ) : noMatches ? (
        <Message icon="magnifyingglass" text={`No groups or friends match “${query.trim()}”.`} />
      ) : (
        <>
          {sections.recent.length > 0 && (
            <Section label="Recent">
              {sections.recent.map(({ target, label }) => (
                <Row
                  key={splitTargetKey(target)}
                  kind="radio"
                  selected={sameSplitTarget(target, draft)}
                  leading={target.kind === 'group' ? <GroupIcon /> : <Initials names={target.friendIds.map(id => friends.find(f => f.id === id)?.name ?? '?')} />}
                  title={label.title}
                  subtitle={label.subtitle}
                  onPress={() => setDraft(target)}
                />
              ))}
            </Section>
          )}
          {sections.groups.length > 0 && (
            <Section label="Groups">
              {sections.groups.map(group => (
                <Row
                  key={group.id}
                  kind="radio"
                  selected={draft?.kind === 'group' && draft.groupId === group.id}
                  leading={<GroupIcon />}
                  title={group.name}
                  onPress={() => setDraft(selectGroupInDraft(group.id))}
                />
              ))}
            </Section>
          )}
          {sections.friends.length > 0 && (
            <Section label="Friends">
              {sections.friends.map(friend => (
                <Row
                  key={friend.id}
                  kind="checkbox"
                  selected={isFriendInDraft(draft, friend.id)}
                  leading={<Initials names={[friend.name]} />}
                  title={friend.name}
                  subtitle={getVisibleEmail(friend.email) ?? undefined}
                  onPress={() => setDraft(current => toggleFriendInDraft(current, friend.id))}
                />
              ))}
              {sections.hiddenFriendCount > 0 && (
                <ThemedText style={[styles.hint, { color: colors.textSecondary }]}>
                  {searching
                    ? `${sections.hiddenFriendCount} more match. Keep typing to narrow it down.`
                    : `${sections.hiddenFriendCount} more friends. Search to find someone else.`}
                </ThemedText>
              )}
            </Section>
          )}
        </>
      )}

      {!loading && (
        <TouchableOpacity
          testID="split-with-add-friend"
          accessibilityRole="button"
          accessibilityLabel="Add a new friend"
          onPress={onAddFriend}
          style={[styles.row, styles.addRow, { borderTopColor: colors.border }]}>
          <View style={[styles.avatar, { backgroundColor: settle.selectedCardBackground }]}>
            <IconSymbol name="plus" size={20} color={settle.accentText} />
          </View>
          <ThemedText style={[styles.rowTitle, { color: settle.accentText, fontFamily: 'Manrope_700Bold' }]}>Add a new friend</ThemedText>
        </TouchableOpacity>
      )}
    </ScrollView>
  );
}

/** Android and web: the picker in a bottom sheet over Add Expense. iOS uses the native form sheet route instead. */
export function SplitWithPickerModal({ visible, ...props }: Omit<SplitWithPickerProps, 'backgroundColor'> & { visible: boolean }) {
  const { colors } = useThemeColors();
  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={props.onClose}>
      <View style={[styles.backdrop, { backgroundColor: colors.sheetBackdrop }]}>
        <TouchableOpacity accessibilityLabel="Close" style={StyleSheet.absoluteFill} onPress={props.onClose} />
        <SafeAreaView
          edges={Platform.OS === 'web' ? [] : ['bottom']}
          style={[styles.sheet, { backgroundColor: colors.modalBackground, borderColor: colors.border }]}>
          <View style={[styles.handle, { backgroundColor: colors.sheetHandle }]} />
          {visible && <SplitWithPicker {...props} backgroundColor={colors.modalBackground} />}
        </SafeAreaView>
      </View>
    </Modal>
  );
}

function Section({ label, children }: { label: string; children: ReactNode }) {
  const { colors } = useThemeColors();
  return (
    <View style={styles.section}>
      <ThemedText style={[styles.sectionLabel, { color: colors.textSecondary }]}>{label}</ThemedText>
      {children}
    </View>
  );
}

function Row({
  kind,
  selected,
  leading,
  title,
  subtitle,
  onPress,
}: {
  kind: 'radio' | 'checkbox';
  selected: boolean;
  leading: ReactNode;
  title: string;
  subtitle?: string;
  onPress: () => void;
}) {
  const { colors, settle } = useThemeColors();
  return (
    <TouchableOpacity
      accessibilityRole={kind}
      accessibilityState={{ checked: selected }}
      accessibilityLabel={subtitle ? `${title}, ${subtitle}` : title}
      onPress={onPress}
      style={styles.row}>
      {leading}
      <View style={styles.rowCopy}>
        <ThemedText numberOfLines={1} style={[styles.rowTitle, { color: colors.text }]}>{title}</ThemedText>
        {!!subtitle && (
          <ThemedText numberOfLines={1} style={[styles.rowSubtitle, { color: colors.textSecondary }]}>{subtitle}</ThemedText>
        )}
      </View>
      <View
        style={[
          kind === 'radio' ? styles.radio : styles.checkbox,
          selected
            ? { backgroundColor: settle.buttonBackground, borderColor: settle.buttonBackground }
            : { borderColor: settle.unselectedBorder },
        ]}>
        {selected && <IconSymbol name="checkmark" size={14} color={settle.buttonText} />}
      </View>
    </TouchableOpacity>
  );
}

function GroupIcon() {
  const { settle } = useThemeColors();
  return (
    <View style={[styles.avatar, { backgroundColor: settle.selectedCardBackground }]}>
      <IconSymbol name="person.3.fill" size={18} color={settle.accentText} />
    </View>
  );
}

function Initials({ names }: { names: string[] }) {
  const { settle } = useThemeColors();
  const shown = names.slice(0, 2);
  return (
    <View style={[styles.avatar, styles.initials]}>
      {shown.map((name, index) => (
        <View
          key={`${name}-${index}`}
          style={[
            shown.length > 1 ? styles.smallInitial : styles.fullInitial,
            shown.length > 1 && index === 1 && styles.secondInitial,
            { backgroundColor: settle.avatarSelectedBackground, borderColor: settle.cardBackground },
          ]}>
          <ThemedText style={[styles.initialText, { color: settle.avatarText }, shown.length > 1 && styles.smallInitialText]}>
            {name.charAt(0).toUpperCase()}
          </ThemedText>
        </View>
      ))}
    </View>
  );
}

function Message({ icon, text }: { icon: 'person.2' | 'magnifyingglass'; text: string }) {
  const { colors } = useThemeColors();
  return (
    <View style={styles.message}>
      <IconSymbol name={icon} size={30} color={colors.textSecondary} />
      <ThemedText style={[styles.messageText, { color: colors.textSecondary }]}>{text}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  top: {
    paddingTop: 12,
    paddingBottom: 4,
  },
  header: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
  },
  headerButton: {
    minWidth: 64,
    minHeight: 44,
    justifyContent: 'center',
  },
  headerButtonEnd: {
    alignItems: 'flex-end',
  },
  headerButtonText: {
    fontSize: 16,
    fontFamily: 'Manrope_600SemiBold',
  },
  done: {
    fontFamily: 'Manrope_700Bold',
  },
  title: {
    fontSize: 18,
    fontFamily: 'Manrope_700Bold',
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 8,
  },
  searchInput: {
    flex: 1,
    height: 46,
    fontSize: 15,
  },
  clear: {
    width: 44,
    height: 44,
    marginRight: -12,
    alignItems: 'center',
    justifyContent: 'center',
  },
  listContent: {
    paddingHorizontal: 20,
    paddingBottom: 32,
  },
  section: {
    marginTop: 14,
  },
  sectionLabel: {
    fontSize: 12,
    fontFamily: 'Manrope_700Bold',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginBottom: 4,
  },
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
    minHeight: 56,
    paddingVertical: 8,
  },
  addRow: {
    marginTop: 16,
    paddingTop: 16,
    borderTopWidth: StyleSheet.hairlineWidth,
  },
  rowCopy: {
    flex: 1,
    gap: 2,
  },
  rowTitle: {
    fontSize: 16,
    fontFamily: 'Manrope_600SemiBold',
  },
  rowSubtitle: {
    fontSize: 13,
  },
  avatar: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  initials: {
    flexDirection: 'row',
  },
  fullInitial: {
    width: 40,
    height: 40,
    borderRadius: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  smallInitial: {
    width: 28,
    height: 28,
    borderRadius: 14,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  secondInitial: {
    marginLeft: -12,
  },
  initialText: {
    fontSize: 16,
    fontFamily: 'Manrope_700Bold',
  },
  smallInitialText: {
    fontSize: 12,
  },
  radio: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  checkbox: {
    width: 24,
    height: 24,
    borderRadius: 7,
    borderWidth: 2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  hint: {
    fontSize: 12,
    lineHeight: 17,
    marginTop: 6,
  },
  skeletons: {
    gap: 12,
    marginTop: 16,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 14,
  },
  message: {
    alignItems: 'center',
    gap: 12,
    paddingVertical: 40,
    paddingHorizontal: 12,
  },
  messageText: {
    fontSize: 14,
    textAlign: 'center',
  },
  backdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  sheet: {
    height: '88%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    overflow: 'hidden',
  },
  handle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    marginTop: 8,
  },
});

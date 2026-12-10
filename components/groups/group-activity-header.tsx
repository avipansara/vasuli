import { ThemedText } from '@/components/themed-text';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { useSurfacePalette } from '@/hooks/use-surface-palette';
import { useThemeColors } from '@/hooks/use-theme-colors';
import {
  getGroupActivityCountLabel,
  getGroupActivityEmptyState,
  type GroupSectionTab,
} from '@/utils/group-detail-view';
import { StyleSheet, TextInput, TouchableOpacity, View } from 'react-native';
import { groupSectionStyles } from './group-section-styles';

const EMPTY_STATES: Record<'no-expenses' | 'no-matches', { icon: IconSymbolName; title: string; text: string }> = {
  'no-expenses': { icon: 'dollarsign.circle', title: 'No expenses yet', text: 'Add an expense to start splitting costs' },
  'no-matches': { icon: 'magnifyingglass', title: 'No matching expenses', text: 'Try a different description or person' },
};

type GroupActivityHeaderProps = {
  groupName: string;
  tab: GroupSectionTab;
  timelineCount: number;
  expenseCount: number;
  filteredCount: number;
  search: string;
  onSearchChange: (search: string) => void;
};

/** Heading, count, search (Expenses tab), and empty state above the activity list. */
export function GroupActivityHeader({
  groupName,
  tab,
  timelineCount,
  expenseCount,
  filteredCount,
  search,
  onSearchChange,
}: GroupActivityHeaderProps) {
  const { colors, friendDetail } = useThemeColors();
  const palette = useSurfacePalette();
  const counts = { tab, timelineCount, expenseCount, filteredCount };
  const emptyState = getGroupActivityEmptyState(counts);
  const empty = emptyState ? EMPTY_STATES[emptyState] : null;

  return (
    <View style={styles.container}>
      <View style={groupSectionStyles.header}>
        <ThemedText type="subtitle" style={[groupSectionStyles.title, { color: palette.title }]}>
          {tab === 'all' ? 'Activity' : 'Expenses'}
        </ThemedText>
        <ThemedText style={[styles.count, { color: palette.secondary }]}>
          {getGroupActivityCountLabel({ ...counts, searching: !!search.trim() })}
        </ThemedText>
      </View>

      {tab === 'expenses' && (
        <View style={[styles.search, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <IconSymbol name="magnifyingglass" size={17} color={friendDetail.actionIcon} />
          <TextInput
            accessibilityLabel={`Search expenses in ${groupName}`}
            autoCapitalize="none"
            autoCorrect={false}
            onChangeText={onSearchChange}
            placeholder="Search expenses or people"
            placeholderTextColor={palette.secondary}
            style={[styles.searchInput, { color: palette.title }]}
            value={search}
          />
          {search.length > 0 && (
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityLabel="Clear group expense search"
              hitSlop={12}
              onPress={() => onSearchChange('')}
              style={styles.clearButton}>
              <IconSymbol name="xmark.circle.fill" size={18} color={palette.secondary} />
            </TouchableOpacity>
          )}
        </View>
      )}

      {empty && (
        <View style={styles.empty}>
          <View style={[styles.emptyIcon, { backgroundColor: friendDetail.avatarSurface }]}>
            <IconSymbol size={28} name={empty.icon} color={friendDetail.actionIcon} />
          </View>
          <ThemedText style={[styles.emptyTitle, { color: palette.title }]}>{empty.title}</ThemedText>
          <ThemedText style={[styles.emptyText, { color: palette.secondary }]}>{empty.text}</ThemedText>
        </View>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    paddingHorizontal: 16,
    marginTop: 18,
  },
  count: {
    fontSize: 13,
    opacity: 0.6,
  },
  search: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    paddingHorizontal: 12,
    marginBottom: 10,
    borderRadius: 12,
    borderWidth: 1,
    gap: 10,
  },
  searchInput: {
    flex: 1,
    fontSize: 15,
    paddingVertical: 0,
  },
  clearButton: {
    padding: 2,
  },
  empty: {
    alignItems: 'center',
    paddingVertical: 28,
  },
  emptyIcon: {
    width: 56,
    height: 56,
    borderRadius: 28,
    justifyContent: 'center',
    alignItems: 'center',
    marginBottom: 12,
  },
  emptyTitle: {
    fontSize: 18,
    fontWeight: '600',
    marginBottom: 8,
  },
  emptyText: {
    fontSize: 14,
    opacity: 0.6,
    textAlign: 'center',
  },
});

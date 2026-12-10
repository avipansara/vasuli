import { ThemedText } from '@/components/themed-text';
import { AsyncErrorState } from '@/components/ui/async-error-state';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { Skeleton } from '@/components/ui/skeleton';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { getFetchErrorMessage } from '@/lib/fetch-error-message';
import type { Group, User } from '@/types/database';
import { filterFriendsForExpenseSearch } from '@/utils/friend-search';
import { getVisibleEmail } from '@/utils/validation';
import { useMemo } from 'react';
import { StyleSheet, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { SplitType } from './expense-split-types';

type ExpensePeopleStepProps = {
  splitType: SplitType;
  onSplitTypeChange: (splitType: SplitType) => void;
  /** Hides the group/friends toggle when the screen was opened from a group or friend. */
  showSplitTypeToggle: boolean;
  loading: boolean;
  groups: Group[];
  selectedGroupId: string;
  onSelectGroup: (groupId: string) => void;
  /** Group the screen was opened from: shown alone and not changeable. */
  lockedGroupId?: string;
  membersError: unknown;
  onRetryMembers: () => void;
  friends: User[];
  selectedFriendIds: string[];
  onToggleFriend: (friendId: string) => void;
  /** Friend the screen was opened from: shown alone and not changeable. */
  lockedFriendId?: string;
  searchQuery: string;
  onSearchQueryChange: (query: string) => void;
};

export function ExpensePeopleStep({
  splitType,
  onSplitTypeChange,
  showSplitTypeToggle,
  loading,
  groups,
  selectedGroupId,
  onSelectGroup,
  lockedGroupId,
  membersError,
  onRetryMembers,
  friends,
  selectedFriendIds,
  onToggleFriend,
  lockedFriendId,
  searchQuery,
  onSearchQueryChange,
}: ExpensePeopleStepProps) {
  const { colors, settle, isDark } = useThemeColors();

  const visibleFriends = useMemo(() => {
    if (lockedFriendId) return friends.filter(friend => friend.id === lockedFriendId);
    return filterFriendsForExpenseSearch(friends, searchQuery);
  }, [friends, searchQuery, lockedFriendId]);

  const displayedFriends = useMemo(() => {
    const maxVisibleFriends = searchQuery.trim() ? 40 : 20;
    if (lockedFriendId) return visibleFriends;

    const selected = visibleFriends.filter(friend => selectedFriendIds.includes(friend.id));
    const remaining = visibleFriends.filter(friend => !selectedFriendIds.includes(friend.id));
    return [...selected, ...remaining].slice(0, maxVisibleFriends);
  }, [searchQuery, lockedFriendId, selectedFriendIds, visibleFriends]);

  const renderToggle = (type: SplitType, icon: 'person.3.fill' | 'person.2.fill', label: string) => {
    const selected = splitType === type;
    const foreground = selected ? settle.buttonText : colors.textSecondary;
    return (
      <TouchableOpacity
        accessibilityRole="button"
        accessibilityState={{ selected }}
        style={[styles.toggleButton, { backgroundColor: selected ? settle.buttonBackground : 'transparent' }]}
        onPress={() => onSplitTypeChange(type)}>
        <IconSymbol name={icon} size={17} color={foreground} />
        <Text style={[styles.toggleText, { color: foreground }]}>{label}</Text>
      </TouchableOpacity>
    );
  };

  return (
    <>
      {showSplitTypeToggle && (
        <View style={styles.section}>
          <ThemedText style={[styles.label, { color: colors.textSecondary }]}>Split with</ThemedText>
          <View style={[styles.toggleContainer, { backgroundColor: colors.card, borderColor: colors.border }]}>
            {renderToggle(SplitType.GROUP, 'person.3.fill', 'Group')}
            {renderToggle(SplitType.FRIENDS, 'person.2.fill', 'Friends')}
          </View>
        </View>
      )}

      <View style={styles.section}>
        <ThemedText style={[styles.label, { color: colors.textSecondary }]}>
          {splitType === SplitType.GROUP ? 'Select a group' : 'Select friends'}
        </ThemedText>

        {splitType === SplitType.GROUP && !!membersError && (
          <AsyncErrorState
            variant="compact"
            title="Couldn't load members"
            message={getFetchErrorMessage(membersError)}
            onRetry={onRetryMembers}
          />
        )}

        {loading ? (
          <View style={styles.skeletonList}>
            {Array.from({ length: 4 }).map((_, index) => (
              <View key={index} style={styles.skeletonRow}>
                <Skeleton width={44} height={44} borderRadius={22} />
                <Skeleton width={150} height={16} />
              </View>
            ))}
          </View>
        ) : splitType === SplitType.GROUP ? (
          <View style={styles.optionsList}>
            {groups.length === 0 ? (
              <EmptyState icon="person.3" text="No groups yet" />
            ) : (
              groups.map(group => {
                if (lockedGroupId && group.id !== lockedGroupId) return null;
                const isSelected = selectedGroupId === group.id;
                return (
                  <TouchableOpacity
                    key={group.id}
                    accessibilityLabel={`Select group ${group.name}`}
                    style={styles.optionRow}
                    onPress={() => !lockedGroupId && onSelectGroup(group.id)}
                    disabled={!!lockedGroupId}>
                    <View style={[styles.optionIcon, { backgroundColor: isSelected ? settle.buttonBackground : settle.avatarUnselectedBackground }]}>
                      <IconSymbol name="person.3.fill" size={20} color={isSelected ? settle.buttonText : colors.text} />
                    </View>
                    <View style={styles.optionTextContainer}>
                      <Text style={[styles.optionText, { color: isSelected ? settle.buttonBackground : colors.text }]}>
                        {group.name}
                      </Text>
                    </View>
                    {isSelected && <IconSymbol name="checkmark.circle.fill" size={22} color={settle.buttonBackground} />}
                  </TouchableOpacity>
                );
              })
            )}
          </View>
        ) : (
          <View style={styles.optionsList}>
            {friends.length === 0 ? (
              <EmptyState icon="person.2" text="No friends yet" />
            ) : (
              <>
                {!lockedFriendId && (
                  <View style={[styles.searchContainer, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    <IconSymbol name="magnifyingglass" size={18} color={colors.textSecondary} />
                    <TextInput
                      style={[styles.searchInput, { color: colors.text }]}
                      value={searchQuery}
                      onChangeText={onSearchQueryChange}
                      placeholder={`Search ${friends.length} friends`}
                      placeholderTextColor={colors.textSecondary}
                      autoCapitalize="none"
                      autoCorrect={false}
                      returnKeyType="search"
                    />
                    {searchQuery.length > 0 && (
                      <TouchableOpacity
                        accessibilityLabel="Clear friend search"
                        onPress={() => onSearchQueryChange('')}
                        style={styles.clearSearchButton}>
                        <IconSymbol name="xmark.circle.fill" size={18} color={colors.textSecondary} />
                      </TouchableOpacity>
                    )}
                  </View>
                )}
                {visibleFriends.length === 0 ? (
                  <EmptyState icon="magnifyingglass" text="No matching friends" />
                ) : (
                  <>
                    {visibleFriends.length > displayedFriends.length && (
                      <ThemedText style={[styles.friendListHint, { color: colors.textSecondary }]}>
                        {searchQuery.trim()
                          ? `Showing ${displayedFriends.length} matches. Refine your search to see fewer.`
                          : `Showing ${displayedFriends.length} of ${visibleFriends.length}. Search to find someone else.`}
                      </ThemedText>
                    )}
                    {displayedFriends.map(friend => {
                      const isSelected = selectedFriendIds.includes(friend.id);
                      const email = getVisibleEmail(friend.email);
                      return (
                        <TouchableOpacity
                          key={friend.id}
                          style={styles.optionRow}
                          onPress={() => !lockedFriendId && onToggleFriend(friend.id)}
                          disabled={!!lockedFriendId}>
                          <View style={[styles.optionIcon, { backgroundColor: isSelected ? settle.buttonBackground : settle.avatarUnselectedBackground }]}>
                            <Text style={[styles.avatarText, { color: isSelected ? settle.buttonText : colors.text }]}>
                              {friend.name.charAt(0).toUpperCase()}
                            </Text>
                          </View>
                          <View style={styles.optionTextContainer}>
                            <Text style={[styles.optionText, { color: isSelected ? settle.buttonBackground : colors.text }]}>
                              {friend.name}
                            </Text>
                            {!!email && (
                              <Text style={[styles.optionSubtext, { color: isDark ? '#6B7280' : colors.textSecondary }]}>
                                {email}
                              </Text>
                            )}
                          </View>
                          {isSelected && <IconSymbol name="checkmark.circle.fill" size={22} color={settle.buttonBackground} />}
                        </TouchableOpacity>
                      );
                    })}
                  </>
                )}
              </>
            )}
          </View>
        )}
      </View>
    </>
  );
}

function EmptyState({ icon, text }: { icon: 'person.3' | 'person.2' | 'magnifyingglass'; text: string }) {
  const { colors } = useThemeColors();
  return (
    <View style={styles.emptyState}>
      <IconSymbol name={icon} size={32} color={colors.textSecondary} />
      <ThemedText style={[styles.emptyText, { color: colors.textSecondary }]}>{text}</ThemedText>
    </View>
  );
}

const styles = StyleSheet.create({
  section: {
    marginBottom: 24,
  },
  label: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  toggleContainer: {
    flexDirection: 'row',
    gap: 6,
    padding: 4,
    borderRadius: 14,
    borderWidth: 1,
  },
  toggleButton: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 6,
    minHeight: 44,
    borderRadius: 10,
  },
  toggleText: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
  },
  skeletonList: {
    gap: 12,
  },
  skeletonRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    gap: 14,
  },
  optionsList: {
    gap: 10,
  },
  searchContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 14,
    borderRadius: 14,
    borderWidth: 1,
    gap: 10,
  },
  searchInput: {
    flex: 1,
    height: 46,
    fontSize: 15,
  },
  friendListHint: {
    fontSize: 12,
    lineHeight: 17,
    marginBottom: 2,
    paddingHorizontal: 2,
  },
  clearSearchButton: {
    width: 32,
    height: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  optionRow: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingVertical: 12,
    paddingHorizontal: 18,
    marginHorizontal: -18,
    gap: 14,
  },
  optionIcon: {
    width: 44,
    height: 44,
    borderRadius: 999,
    justifyContent: 'center',
    alignItems: 'center',
  },
  avatarText: {
    fontSize: 18,
    fontWeight: '600',
  },
  optionTextContainer: {
    flex: 1,
    justifyContent: 'center',
  },
  optionText: {
    fontSize: 16,
    fontWeight: '500',
  },
  optionSubtext: {
    fontSize: 13,
    marginTop: 2,
  },
  emptyState: {
    alignItems: 'center',
    padding: 40,
    gap: 12,
  },
  emptyText: {
    fontSize: 14,
  },
});

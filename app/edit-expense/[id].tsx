import { ThemedText } from '@/components/themed-text';
import { AsyncErrorState } from '@/components/ui/async-error-state';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { KeyboardAwareScroll } from '@/components/ui/keyboard-aware-scroll';
import { NavigationHeader } from '@/components/ui/screen-header';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context-otp';
import { useAnalytics } from '@/contexts/analytics-context';
import { useCurrency } from '@/contexts/currency-context';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { useRecurringExpenseRule } from '@/hooks/use-recurring-expense-queries';
import { getFetchErrorMessage } from '@/lib/fetch-error-message';
import { expenseService } from '@/services/expense-service';
import { groupService } from '@/services/group-service';
import { userService } from '@/services/user-service';
import { queryKeys } from '@/services/query-keys';
import type { Expense, ExpenseSplit } from '@/types/database';
import { getCurrencySymbol } from '@/utils/currency';
import { dateOnlyToLocalDate, getExpenseDateUpdate } from '@/utils/expense-date';
import { createExpenseDetails, formatAmountInput } from '@/utils/expense-form';
import { canChangeExpenseSplit, canSaveExpenseEdit } from '@/utils/expense-edit-access';
import { getGroupExpenseParticipant } from '@/utils/group-expense-participants';
import { getSavedExpenseSplit, hasSameAllocation } from '@/utils/saved-expense-split';
import { trackExpenseUpdated } from '@/lib/analytics/track';
import { ExpenseAmountField, ExpenseDateField, ExpenseDescriptionField } from '@/components/expenses/expense-form-fields';
import { ExpenseSplitField } from '@/components/expenses/expense-split-field';
import { useExpenseDetails } from '@/hooks/use-expense-details';
import { useExpenseMutations } from '@/hooks/use-expense-mutations';
import { getExpenseSaveErrorMessage } from '@/services/expense-write-error';
import { useQuery } from '@tanstack/react-query';
import { LinearGradient } from 'expo-linear-gradient';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useState, useRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  StyleSheet,
  type TextInputInstance,
  TouchableOpacity,
  View,
} from 'react-native';

export default function EditExpenseScreen() {
  const { gradients, colors, settle, isDark, recurring } = useThemeColors();
  const { user } = useAuth();
  const { currency: preferredCurrency } = useCurrency();
  const { service: analytics } = useAnalytics();
  const { id } = useLocalSearchParams<{ id: string }>();
  const currentUserId = user?.id || '';
  const expenseMutations = useExpenseMutations(user);
  const loading = expenseMutations.update.isPending;

  const loadedExpenseId = useRef<string | null>(null);
  const [originalExpense, setOriginalExpense] = useState<Expense | null>(null);
  const [originalSplits, setOriginalSplits] = useState<ExpenseSplit[]>([]);

  // Animations
  const [fadeAnim] = useState(() => new Animated.Value(0));
  const [slideAnim] = useState(() => new Animated.Value(30));

  // Input refs
  const descriptionInputRef = useRef<TextInputInstance>(null);
  const editFormQuery = useQuery({
    queryKey: queryKeys.expenses.editForm(currentUserId, id),
    enabled: !!currentUserId && !!id,
    queryFn: async () => {
      const expense = await expenseService.getById(id);
      if (!expense) return null;

      const [groups, friends, splits] = await Promise.all([
        groupService.getUserGroups(currentUserId),
        userService.getUserFriends(currentUserId),
        expenseService.getSplits(id),
      ]);
      const savedPeople = await userService.getByIds([...new Set([expense.paidBy, ...splits.map(split => split.userId)])]);
      return { expense, groups, friends, splits, savedPeople };
    },
  });
  const selectedGroupId = originalExpense?.groupId ?? '';
  const groupMembersQuery = useQuery({
    queryKey: queryKeys.expenses.formMembers(selectedGroupId),
    enabled: !!selectedGroupId,
    queryFn: async () => {
      const members = await groupService.getMembers(selectedGroupId);
      const memberIds = members.map(member => member.userId);
      const memberUsers = await userService.getByIds(memberIds);
      return { memberIds, memberUsers };
    },
  });
  const groups = useMemo(() => editFormQuery.data?.groups ?? [], [editFormQuery.data?.groups]);
  const friends = useMemo(() => editFormQuery.data?.friends ?? [], [editFormQuery.data?.friends]);
  const recurringRuleId = editFormQuery.data?.expense?.recurringRuleId;
  const recurringRuleQuery = useRecurringExpenseRule(currentUserId, recurringRuleId ?? '');
  const groupMembers = useMemo(() => groupMembersQuery.data?.memberIds ?? [], [groupMembersQuery.data?.memberIds]);
  const groupMemberUsers = useMemo(() => groupMembersQuery.data?.memberUsers ?? [], [groupMembersQuery.data?.memberUsers]);
  const dataLoading = editFormQuery.isLoading;
  const loadError = editFormQuery.error;
  const groupMembersLoadError = groupMembersQuery.error;
  const people = useMemo(() => [...new Set([
    ...originalSplits.map(split => split.userId),
    ...(originalExpense ? [originalExpense.paidBy] : []),
    ...groupMembers,
  ])].map(personId => ({
    id: personId,
    name: personId === currentUserId ? 'You'
      : getGroupExpenseParticipant(personId, groupMemberUsers, friends)?.name
        ?? editFormQuery.data?.savedPeople.find(person => person.id === personId)?.name ?? 'Member',
  })), [currentUserId, editFormQuery.data?.savedPeople, friends, groupMemberUsers, groupMembers, originalExpense, originalSplits]);
  const peopleIds = useMemo(() => people.map(person => person.id), [people]);
  const savedParticipantIds = useMemo(() => originalSplits.map(split => split.userId), [originalSplits]);
  const form = useExpenseDetails({ currentUserId, peopleIds, defaultParticipantIds: savedParticipantIds });
  const { hydrate } = form;

  useEffect(() => {
    const formData = editFormQuery.data;
    if (!formData || formData.expense.id === loadedExpenseId.current) return;
    loadedExpenseId.current = formData.expense.id;

    if (formData.expense.deletedAt) {
      Alert.alert('Expense deleted', 'Deleted expenses cannot be edited or restored.');
      router.back();
      return;
    }

    hydrate(createExpenseDetails(currentUserId, {
      description: formData.expense.description,
      amount: formatAmountInput(formData.expense.amount),
      date: formData.expense.effectiveDate
        ? dateOnlyToLocalDate(formData.expense.effectiveDate)
        : new Date(formData.expense.date),
      split: { payerId: formData.expense.paidBy, ...getSavedExpenseSplit(formData.splits) },
    }));
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Query data hydrates the editable form state once the server record is available.
    setOriginalExpense(formData.expense);
    setOriginalSplits(formData.splits);

    Animated.parallel([
      Animated.timing(fadeAnim, {
        toValue: 1,
        duration: 400,
        useNativeDriver: true,
      }),
      Animated.timing(slideAnim, {
        toValue: 0,
        duration: 400,
        useNativeDriver: true,
      }),
    ]).start();
  }, [currentUserId, editFormQuery.data, fadeAnim, hydrate, slideAnim]);

  const loadData = useCallback(async () => {
    await editFormQuery.refetch();
  }, [editFormQuery]);

  const { total, split: splitDraft } = form;
  // An untouched split keeps the saved rows (and their rounding) instead of being recalculated.
  const unchangedSplit = !!originalExpense && total === originalExpense.amount &&
    hasSameAllocation(getSavedExpenseSplit(originalSplits), splitDraft);
  // Someone who only added the expense cannot see its split, so they can
  // rename or re-date it but not change the amount or who is in it.
  const splitLocked = !!originalExpense && !canChangeExpenseSplit(originalExpense, originalSplits, currentUserId);
  const splits = splitLocked || unchangedSplit ? originalSplits : form.resolvedSplits;
  const canSubmit = !!originalExpense && canSaveExpenseEdit({
    splitLocked,
    issues: form.issues,
    splitCount: splits?.length ?? 0,
  });
  const selectedGroup = groups.find(group => group.id === selectedGroupId);

  const handleSubmit = async () => {
    if (!canSubmit || !originalExpense || !splits || loading) return;
    const changes = {
      description: form.state.description.trim(),
      amount: splitLocked ? originalExpense.amount : total,
      paidBy: splitLocked ? originalExpense.paidBy : splitDraft.payerId,
      ...getExpenseDateUpdate(originalExpense, form.state.date),
    };
    try {
      await expenseMutations.update.mutateAsync({
        original: originalExpense,
        originalSplits,
        changes,
        splits,
        splitsChanged: !splitLocked && !unchangedSplit,
        group: selectedGroup,
        navigateBack: () => router.back(),
      });
      trackExpenseUpdated(analytics, {
        groupId: originalExpense.groupId,
        currency: originalExpense.currency,
      });
    } catch (error) {
      console.error('Error updating expense:', error);
      Alert.alert('Error', getExpenseSaveErrorMessage(error, 'Failed to update expense'));
    }
  };

  if (dataLoading) {
    return (
      <View style={styles.container}>
        <LinearGradient colors={gradients.screenBackground} style={StyleSheet.absoluteFill} />
        <NavigationHeader
          title="Edit Expense"
          onBack={() => router.back()}
        />
        <View style={styles.scrollContent}>
          {/* Amount Section Skeleton */}
          <View style={[styles.amountSection, { marginTop: 24, alignItems: 'center' }]}>
            <Skeleton width={120} height={18} style={{ marginBottom: 12 }} />
            <Skeleton width={180} height={48} borderRadius={16} />
          </View>

          {/* Description Section Skeleton */}
          <View style={[styles.inputSection, { marginTop: 24 }]}>
            <Skeleton width={100} height={16} style={{ marginBottom: 8 }} />
            <Skeleton height={50} borderRadius={12} />
          </View>

          {/* Date Section Skeleton */}
          <View style={[styles.inputSection, { marginTop: 24 }]}>
            <Skeleton width={80} height={16} style={{ marginBottom: 8 }} />
            <Skeleton height={50} borderRadius={12} />
          </View>
        </View>
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={styles.container}>
        <LinearGradient colors={gradients.screenBackground} style={StyleSheet.absoluteFill} />
        <NavigationHeader
          title="Edit Expense"
          onBack={() => router.back()}
        />
        <AsyncErrorState
          message={getFetchErrorMessage(loadError)}
          onRetry={() => void loadData()}
          title="Couldn't load expense"
        />
      </View>
    );
  }

  if (editFormQuery.data === null) {
    return (
      <View style={styles.container}>
        <LinearGradient colors={gradients.screenBackground} style={StyleSheet.absoluteFill} />
        <AsyncErrorState
          message="This expense is no longer available."
          onRetry={() => void loadData()}
          title="Couldn't load expense"
        />
      </View>
    );
  }

  return (
    <View style={styles.container}>
      <LinearGradient colors={gradients.screenBackground} style={StyleSheet.absoluteFill} />

      <NavigationHeader
        title="Edit Expense"
        onBack={() => router.back()}
      />

      <KeyboardAwareScroll
        contentContainerStyle={styles.scrollContent}
        footer={(
            <TouchableOpacity
              accessibilityRole="button"
              accessibilityState={{ disabled: !canSubmit || loading, busy: loading }}
              onPress={handleSubmit}
              disabled={!canSubmit || loading}
              testID="edit-expense-save-button"
              style={[
                styles.headerButton, styles.footerButton,
                {
                  backgroundColor: (canSubmit && !loading)
                    ? settle.buttonBackground
                    : (colors.border),
                },
              ]}>
              {loading ? (
                <ActivityIndicator size="small" color={settle.buttonText} />
              ) : (
                <ThemedText style={[styles.headerButtonText, { color: canSubmit ? settle.buttonText : (isDark ? '#bbcabf' : '#6B7280') }]}>
                  Save changes
                </ThemedText>
              )}
            </TouchableOpacity>
        )}>
        <Animated.View style={[styles.content, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
          {editFormQuery.data?.expense?.recurringRuleId && (
            <View
              testID="edit-expense-recurring-banner"
              style={[
                styles.recurringNoticeBanner,
                {
                  backgroundColor: recurring.noticeBackground,
                  borderColor: recurring.noticeBorder,
                },
              ]}
            >
              <View style={styles.recurringNoticeHeader}>
                <IconSymbol name="info.circle" size={16} color={recurring.noticeText} />
                <ThemedText style={[styles.recurringNoticeTitle, { color: recurring.noticeText }]}>
                  Changes to this expense only
                </ThemedText>
              </View>
              <ThemedText style={[styles.recurringNoticeText, { color: colors.textSecondary }]}>
                Changes made here only apply to this single expense. Future scheduled expenses and rule templates will not be affected.
              </ThemedText>
              {recurringRuleQuery.data?.ownerId === currentUserId && recurringRuleId && (
                <TouchableOpacity
                  testID="edit-future-rule-from-expense-button"
                  accessibilityRole="button"
                  accessibilityLabel="Edit future recurring expenses"
                  onPress={() => router.push(`/recurring-expenses/edit/${recurringRuleId}` as any)}
                  style={[
                    styles.recurringNoticeAction,
                    {
                      backgroundColor: recurring.buttonBackground,
                      borderColor: recurring.buttonBorder,
                    },
                  ]}
                >
                  <ThemedText style={[styles.recurringNoticeActionText, { color: colors.tint }]}>
                    Edit future expenses
                  </ThemedText>
                  <IconSymbol name="chevron.right" size={12} color={colors.tint} />
                </TouchableOpacity>
              )}
            </View>
          )}

          {!!selectedGroup && (
            <View style={[styles.context, { borderColor: colors.border, backgroundColor: colors.card }]}>
              <IconSymbol name="person.3.fill" size={16} color={colors.tint} />
              <ThemedText>{selectedGroup.name}</ThemedText>
            </View>
          )}

          <ExpenseAmountField
            value={form.state.amount}
            onChangeText={form.setAmount}
            currencySymbol={getCurrencySymbol(originalExpense?.currency ?? preferredCurrency)}
            onSubmitEditing={() => descriptionInputRef.current?.focus()}
            testID="edit-expense-amount-input"
            editable={!splitLocked}
          />

          <ExpenseDescriptionField
            inputRef={descriptionInputRef}
            value={form.state.description}
            onChangeText={form.setDescription}
            placeholder="e.g. Dinner, Groceries, Uber..."
            testID="edit-expense-description-input"
          />

          {selectedGroupId && groupMembersLoadError ? (
            <AsyncErrorState variant="compact" title="Couldn't load members"
              message={getFetchErrorMessage(groupMembersLoadError)} onRetry={() => void groupMembersQuery.refetch()} />
          ) : selectedGroupId && groupMembersQuery.isPending ? (
            <Skeleton height={64} borderRadius={12} />
          ) : splitLocked ? (
            <View
              testID="edit-expense-split-locked-notice"
              accessible
              accessibilityRole="text"
              style={[
                styles.recurringNoticeBanner,
                styles.splitSection,
                { backgroundColor: recurring.noticeBackground, borderColor: recurring.noticeBorder },
              ]}
            >
              <View style={styles.recurringNoticeHeader}>
                <IconSymbol name="info.circle" size={16} color={recurring.noticeText} />
                <ThemedText style={[styles.recurringNoticeTitle, { color: recurring.noticeText }]}>
                  Amount and people can&apos;t be changed here
                </ThemedText>
              </View>
              <ThemedText style={[styles.recurringNoticeText, { color: colors.textSecondary }]}>
                Only the people in this expense can change the amount or who&apos;s in it. You can still change the name and date, or delete it and add it again.
              </ThemedText>
            </View>
          ) : originalExpense && (
            <View style={styles.splitSection}>
            <ExpenseSplitField
              value={splitDraft}
              onApply={form.applySplit}
              canEditPayer={originalExpense.createdBy === currentUserId}
              savedSplits={unchangedSplit ? originalSplits : undefined}
              group={!!selectedGroupId}
              people={people}
              currentUserId={currentUserId}
              amount={total}
              currency={originalExpense.currency ?? preferredCurrency}
              description={form.state.description}
              previous={{ payerId: originalExpense.paidBy, splits: originalSplits }}
            />
            </View>
          )}

          <ExpenseDateField
            label="Date"
            value={form.state.date}
            onChange={form.setDate}
            accessibilityLabel="Expense date"
            pickerTestID="edit-expense-date-picker"
          />

        </Animated.View>
      </KeyboardAwareScroll>

    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  footerButton: { minHeight: 48, justifyContent: 'center' },
  context: { marginBottom: 22, alignSelf: 'flex-start', flexDirection: 'row', alignItems: 'center', gap: 8, borderWidth: 1, borderRadius: 16, padding: 10 },
  headerButton: {
    paddingHorizontal: 16,
    paddingVertical: 8,
    borderRadius: 12,
    minWidth: 60,
    alignItems: 'center',
    justifyContent: 'center',
  },
  headerButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  scrollContent: {
    paddingHorizontal: 20,
    paddingBottom: 115,
  },
  content: {},
  splitSection: { marginBottom: 24 },
  amountSection: {
    gap: 8,
  },
  inputSection: {
    gap: 8,
  },
  recurringNoticeBanner: {
    borderWidth: 1,
    borderRadius: 14,
    padding: 14,
    marginBottom: 22,
    gap: 8,
  },
  recurringNoticeHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
  },
  recurringNoticeTitle: {
    fontSize: 14,
    lineHeight: 18,
    fontWeight: '700',
  },
  recurringNoticeText: {
    fontSize: 13,
    lineHeight: 18,
  },
  recurringNoticeAction: {
    flexDirection: 'row',
    alignItems: 'center',
    alignSelf: 'flex-start',
    gap: 6,
    paddingHorizontal: 12,
    paddingVertical: 7,
    borderRadius: 8,
    borderWidth: 1,
    marginTop: 4,
  },
  recurringNoticeActionText: {
    fontSize: 13,
    fontWeight: '600',
  },
});

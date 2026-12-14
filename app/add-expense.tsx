import { ThemedText } from '@/components/themed-text';
import { AsyncErrorState } from '@/components/ui/async-error-state';
import { KeyboardAwareScroll } from '@/components/ui/keyboard-aware-scroll';
import { NavigationHeader } from '@/components/ui/screen-header';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context-otp';
import { useAnalytics } from '@/contexts/analytics-context';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { getFetchErrorMessage } from '@/lib/fetch-error-message';
import { expenseService } from '@/services/expense-service';
import { createRecurringExpenseSubmission, waitForRecurringOccurrence } from '@/services/recurring-expense-submission';
import { recurringExpenseService } from '@/services/recurring-expense-service';
import { groupService } from '@/services/group-service';
import {
  trackExpenseCreated,
  trackExpenseCreationFailed,
  trackExpenseStarted,
} from '@/lib/analytics/track';
import { queryKeys } from '@/services/query-keys';
import { userService } from '@/services/user-service';
import { useCurrency } from '@/contexts/currency-context';
import { useRecurringExpenseMutations } from '@/hooks/use-recurring-expense-mutations';
import { useRecurringExpenseRule } from '@/hooks/use-recurring-expense-queries';
import type { RecurringExpenseCadence, RecurringExpenseRuleInput } from '@/types/database';
import { formatDate } from '@/utils/date';
import { getGroupExpenseParticipant } from '@/utils/group-expense-participants';
import { getInitialPostingState } from '@/utils/recurring-schedule';
import { getRecurringSplitType } from '@/utils/recurring-edit-form';
import { getCurrencySymbol } from '@/utils/currency';
import {
  deriveRecentSplitTargets,
  describeSplitTarget,
  sameSplitTarget,
  type SplitTarget,
} from '@/utils/split-target';
import {
  ruleToExpenseDetails,
  toLocalDateString,
  toRecurringParticipants,
  validateRecurringSchedule,
} from '@/utils/expense-form';
import {
  ExpenseParticipant,
  SplitMethod,
  SplitType,
} from '@/components/expenses';
import {
  ExpenseAmountField,
  ExpenseDateField,
  ExpenseDescriptionField,
} from '@/components/expenses/expense-form-fields';
import { SplitWithCard } from '@/components/expenses/split-with-card';
import { SplitWithPicker, SplitWithPickerModal } from '@/components/expenses/split-with-picker';
import { useExpenseSplitSheet } from '@/components/expenses/expense-split-sheet-host';
import { ExpenseRepeatOptions, type RepeatCadence } from '@/components/expenses/expense-repeat-options';
import { ExpenseSplitField } from '@/components/expenses/expense-split-field';
import { RecurringReviewSheet } from '@/components/expenses/recurring-review-sheet';
import { RecurringSavedCard } from '@/components/expenses/recurring-saved-card';
import type { RecurringSaveResult } from '@/utils/recurring-save-summary';
import { useExpenseDetails } from '@/hooks/use-expense-details';
import { useExpenseMutations } from '@/hooks/use-expense-mutations';
import { getExpenseSaveErrorMessage } from '@/services/expense-write-error';
import NetInfo from '@react-native-community/netinfo';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Keyboard,
  Platform,
  StyleSheet,
  type TextInputInstance,
  TouchableOpacity,
  View,
} from 'react-native';

export default function AddExpenseScreen() {
  return <ExpenseForm />;
}

function ExpenseForm() {
  const { colors, settle, isDark } = useThemeColors();
  const { user } = useAuth();
  const { currency: preferredCurrency } = useCurrency();
  const { service: analytics } = useAnalytics();
  const { groupId: preselectedGroupId, friendId: preselectedFriendId, prefillRuleId } = useLocalSearchParams<{
    groupId?: string;
    friendId?: string;
    prefillRuleId?: string;
  }>();
  const currentUserId = user?.id || '';
  const recurringMutations = useRecurringExpenseMutations(currentUserId);
  const expenseMutations = useExpenseMutations(user);

  const prefillRuleQuery = useRecurringExpenseRule(currentUserId, prefillRuleId || '');
  const prefillAppliedRef = useRef(false);

  const [formCurrency, setFormCurrency] = useState<string>(preferredCurrency);
  const formCurrencySymbol = getCurrencySymbol(formCurrency);
  const [repeatCadence, setRepeatCadence] = useState<RepeatCadence>('none');
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [lastDueDate, setLastDueDate] = useState<Date | null>(null);
  const [showRecurringReview, setShowRecurringReview] = useState(false);
  const [recurringError, setRecurringError] = useState('');
  const [recurringSaving, setRecurringSaving] = useState(false);
  const [postingCheckMessage, setPostingCheckMessage] = useState('');
  const recurringSaveLockRef = useRef(false);
  const [recurringSuccess, setRecurringSuccess] = useState<RecurringSaveResult | null>(null);
  const [splitType, setSplitType] = useState<SplitType>(preselectedFriendId ? SplitType.FRIENDS : (preselectedGroupId ? SplitType.GROUP : SplitType.GROUP));
  const [selectedGroupId, setSelectedGroupId] = useState(preselectedGroupId || '');
  const groupsQuery = useQuery({
    queryKey: queryKeys.expenses.formGroups(currentUserId),
    enabled: !!currentUserId,
    queryFn: () => groupService.getUserGroups(currentUserId),
  });
  const friendsQuery = useQuery({
    queryKey: queryKeys.expenses.formFriends(currentUserId),
    enabled: !!currentUserId,
    queryFn: () => userService.getUserFriends(currentUserId),
  });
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
  const groups = useMemo(() => groupsQuery.data ?? [], [groupsQuery.data]);
  const friends = useMemo(() => friendsQuery.data ?? [], [friendsQuery.data]);
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>(preselectedFriendId ? [preselectedFriendId] : []);
  const dataLoading = groupsQuery.isLoading || friendsQuery.isLoading;
  const dataLoadError = groupsQuery.error || friendsQuery.error;
  const groupMemberIds = groupMembersQuery.data?.memberIds;
  const groupMembers = useMemo(() => groupMemberIds ?? [], [groupMemberIds]);
  const groupMemberUsers = useMemo(() => groupMembersQuery.data?.memberUsers ?? [], [groupMembersQuery.data?.memberUsers]);
  const groupMembersLoadError = groupMembersQuery.error;
  const splitPeopleIds = useMemo(
    () => splitType === SplitType.GROUP ? groupMembers : [currentUserId, ...selectedFriendIds],
    [currentUserId, groupMembers, selectedFriendIds, splitType],
  );
  const splitPeople = useMemo<ExpenseParticipant[]>(() => splitPeopleIds.map(id => {
    if (id === currentUserId) return { id, name: 'You', isCurrentUser: true };
    const person = getGroupExpenseParticipant(id, groupMemberUsers, friends);
    return { id, name: person?.name || 'Member' };
  }), [currentUserId, friends, groupMemberUsers, splitPeopleIds]);
  // Everyone in the group, or you and the chosen friends, shares the expense until the split picks people.
  const form = useExpenseDetails({ currentUserId, peopleIds: splitPeopleIds, defaultParticipantIds: splitPeopleIds });
  const { hydrate } = form;
  const { description, amount, date: expenseDate } = form.state;
  const { split, total, resolvedSplits } = form;
  const activeUserIds = split.participantIds;

  useEffect(() => {
    const rule = prefillRuleQuery.data;
    if (rule && !prefillAppliedRef.current) {
      prefillAppliedRef.current = true;
      const details = ruleToExpenseDetails(rule, currentUserId);
      const isGroupRule = rule.scopeType === 'group' && !!rule.groupId;
      // A friends rule shares between you and its friends, which the friend selection already expresses.
      hydrate(isGroupRule ? details : { ...details, split: { ...details.split, participantIds: null } });
      setShowMoreOptions(true);
      setFormCurrency(rule.currency);
      setRepeatCadence(rule.cadence);
      if (isGroupRule) {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- Query data prefills the form once the saved rule is available.
        setSplitType(SplitType.GROUP);
        setSelectedGroupId(rule.groupId!);
      } else {
        setSplitType(SplitType.FRIENDS);
        setSelectedFriendIds(rule.participants.map(p => p.userId).filter(id => id !== currentUserId));
      }
    }
  }, [prefillRuleQuery.data, currentUserId, hydrate]);

  const participants = activeUserIds
    .map(id => splitPeople.find(person => person.id === id))
    .filter((person): person is ExpenseParticipant => !!person);

  // Animations
  const [fadeAnim] = useState(() => new Animated.Value(0));
  const [slideAnim] = useState(() => new Animated.Value(30));

  // Input refs for focus management
  const descriptionInputRef = useRef<TextInputInstance>(null);

  useEffect(() => {
    if (dataLoading) return;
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
  }, [dataLoading, fadeAnim, slideAnim]);

  // One `expense started` per form attempt (mount): renders, focus changes,
  // validation retries, and picker returns do not start new attempts.
  const expenseStartedRef = useRef(false);
  useEffect(() => {
    if (dataLoading || dataLoadError || expenseStartedRef.current) return;
    expenseStartedRef.current = true;
    const groupId = splitType === SplitType.GROUP ? selectedGroupId || undefined : undefined;
    trackExpenseStarted(analytics, { groupId });
  }, [analytics, dataLoading, dataLoadError, selectedGroupId, splitType]);

  const loadData = useCallback(async () => {
    await Promise.all([groupsQuery.refetch(), friendsQuery.refetch()]);
  }, [friendsQuery, groupsQuery]);

  const splitTarget = useMemo<SplitTarget | null>(() => {
    if (splitType === SplitType.GROUP) return selectedGroupId ? { kind: 'group', groupId: selectedGroupId } : null;
    return selectedFriendIds.length > 0 ? { kind: 'friends', friendIds: selectedFriendIds } : null;
  }, [selectedFriendIds, selectedGroupId, splitType]);

  const applySplitTarget = useCallback((target: SplitTarget) => {
    if (sameSplitTarget(target, splitTarget)) return;
    if (target.kind === 'group') {
      setSplitType(SplitType.GROUP);
      setSelectedGroupId(target.groupId);
      setSelectedFriendIds([]);
    } else {
      setSplitType(SplitType.FRIENDS);
      setSelectedGroupId('');
      setSelectedFriendIds(target.friendIds);
    }
    form.resetParticipants();
  }, [form, splitTarget]);

  // Opened from a group, a friend, or a saved schedule: who it is with is already decided.
  const targetLocked = !!preselectedGroupId || !!preselectedFriendId;
  const suggestRecents = !targetLocked && !prefillRuleId;
  const recentSourceQuery = useQuery({
    queryKey: queryKeys.expenses.recentTargets(currentUserId),
    enabled: !!currentUserId && suggestRecents,
    queryFn: () => expenseService.getRecentSplitSource(currentUserId),
    // Only a suggestion: when it fails, start empty instead of waiting on retries.
    retry: false,
  });
  const recentTargets = useMemo(() => {
    if (!recentSourceQuery.data || !groupsQuery.data || !friendsQuery.data) return [];
    return deriveRecentSplitTargets({
      source: recentSourceQuery.data,
      currentUserId,
      groupIds: groupsQuery.data.map(group => group.id),
      friendIds: friendsQuery.data.map(friend => friend.id),
    });
  }, [currentUserId, friendsQuery.data, groupsQuery.data, recentSourceQuery.data]);
  const recentChips = useMemo(
    () => recentTargets.map(target => ({ target, label: describeSplitTarget(target, groups, friends) })),
    [friends, groups, recentTargets],
  );
  const recentsSettled = !suggestRecents || recentSourceQuery.isFetched;

  // Start with whoever the last expense was with; the user can change it in one tap.
  const defaultTargetAppliedRef = useRef(false);
  useEffect(() => {
    if (defaultTargetAppliedRef.current || !suggestRecents || dataLoading || !recentSourceQuery.isFetched) return;
    defaultTargetAppliedRef.current = true;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- Query data picks the starting target once, unless the user already chose one.
    if (!splitTarget && recentTargets[0]) applySplitTarget(recentTargets[0]);
  }, [applySplitTarget, dataLoading, recentSourceQuery.isFetched, recentTargets, splitTarget, suggestRecents]);

  const splitSheet = useExpenseSplitSheet();
  const [pickerVisible, setPickerVisible] = useState(false);
  const closePicker = () => {
    if (Platform.OS === 'ios') router.back();
    else setPickerVisible(false);
  };
  const pickerProps = {
    initialTarget: splitTarget,
    recents: recentTargets,
    groups,
    friends,
    loading: dataLoading,
    onApply: (target: SplitTarget) => {
      defaultTargetAppliedRef.current = true;
      applySplitTarget(target);
      closePicker();
    },
    onClose: closePicker,
    onAddFriend: () => {
      closePicker();
      router.push('/add-friend');
    },
  };
  const openPicker = () => {
    Keyboard.dismiss();
    if (Platform.OS === 'ios') splitSheet.open(<SplitWithPicker {...pickerProps} backgroundColor={colors.background} />, true);
    else setPickerVisible(true);
  };
  const selectRecent = (target: SplitTarget) => {
    defaultTargetAppliedRef.current = true;
    applySplitTarget(target);
  };

  const canContinue = !!splitTarget;
  const isRecurring = repeatCadence !== 'none';
  const selectedGroup = groups.find(group => group.id === selectedGroupId);
  const selectedFriendNames = selectedFriendIds
    .map(friendId => friends.find(friend => friend.id === friendId)?.name)
    .filter((name): name is string => !!name);
  const activePayerId = split.payerId;
  const loading = expenseMutations.create.isPending;
  const canSubmit = canContinue && form.issues.length === 0 &&
    (splitType !== SplitType.GROUP || groupMembersQuery.isSuccess);
  const formattedExpenseDate = formatDate(expenseDate);
  const firstDueOn = toLocalDateString(expenseDate);
  const todayLocal = toLocalDateString(new Date());
  const recurringIssues = validateRecurringSchedule({
    currentUserId,
    scopeType: splitType,
    payerId: activePayerId,
    participantIds: activeUserIds,
    eligibleIds: splitPeopleIds,
    firstDueOn,
    earliestFirstDueOn: todayLocal,
    lastDueOn: lastDueDate ? toLocalDateString(lastDueDate) : undefined,
    earliestLastDueOn: firstDueOn,
  });
  const canSaveRecurring = canSubmit && recurringIssues.length === 0 && !recurringSuccess && !loading && !recurringSaving && !recurringMutations.create.isPending;
  const resolvedTimeZone = Intl.DateTimeFormat().resolvedOptions().timeZone || 'UTC';
  const recurrencePostingState = isRecurring
    ? getInitialPostingState({ dueDate: firstDueOn, timeZone: resolvedTimeZone, createdAt: new Date() })
    : 'future';
  const splitMethod = split.method;
  const resolvedRecurringShares = toRecurringParticipants(activeUserIds, resolvedSplits ?? [], splitMethod);
  const recurringSplitLabel = splitMethod === SplitMethod.EQUAL ? 'Split evenly' : splitMethod === SplitMethod.UNEQUAL ? 'Custom amounts' : splitMethod === SplitMethod.PERCENTAGE ? 'Percentage split' : 'Share-based split';
  const recurringScopeLabel = splitType === SplitType.GROUP ? selectedGroup?.name || 'Selected group' : selectedFriendNames.join(', ');
  const [recurringSubmission] = useState(() => createRecurringExpenseSubmission({
    isOnline: async () => (await NetInfo.fetch()).isConnected !== false,
    create: (rule, confirmDuplicate) => recurringMutations.create.mutateAsync({ rule, confirmDuplicate }),
  }));

  const handleHeaderAction = () => {
    if (isRecurring) {
      if (canSaveRecurring) {
        Keyboard.dismiss();
        setShowRecurringReview(true);
      }
      return;
    }
    void handleSubmit();
  };

  const toRecurringRuleInput = (): RecurringExpenseRuleInput => ({
    scopeType: splitType === SplitType.GROUP ? 'group' : 'friends',
    ...(splitType === SplitType.GROUP ? { groupId: selectedGroupId } : {}),
    description: description.trim(),
    amount: total,
    currency: formCurrency,
    paidBy: currentUserId,
    splitMethod,
    splitType: getRecurringSplitType(splitMethod),
    cadence: repeatCadence as RecurringExpenseCadence,
    anchorDay: repeatCadence === 'weekly' ? expenseDate.getDay() : expenseDate.getDate(),
    timeZone: resolvedTimeZone,
    firstDueOn,
    ...(lastDueDate ? { lastDueOn: toLocalDateString(lastDueDate) } : {}),
    participants: resolvedRecurringShares,
  });

  const saveRecurring = async () => {
    if (recurringSaveLockRef.current) return;
    recurringSaveLockRef.current = true;
    setRecurringSaving(true);
    setRecurringError('');
    try {
      const outcome = await recurringSubmission.save(toRecurringRuleInput(), async () => new Promise(resolve => {
        Alert.alert(
          'Similar schedule found',
          'There is already a recurring expense with the same details and first due date. Inspect it before deciding whether to create another.',
          [
            { text: 'Inspect schedule', onPress: () => resolve('inspect') },
            { text: 'Create another', onPress: () => resolve('create_another') },
            { text: 'Cancel', style: 'cancel', onPress: () => resolve('cancel') },
          ],
          { cancelable: true, onDismiss: () => resolve('cancel') },
        );
      }));
      if (outcome.status === 'offline') {
        setRecurringError('You appear to be offline. Reconnect to save this schedule.');
        return;
      }
      if (outcome.status === 'inspect') {
        setShowRecurringReview(false);
        router.push(`/recurring-expenses/${outcome.existingRuleId}` as never);
        return;
      }
      if (outcome.status !== 'created') return;
      const result = outcome.result;
      setRecurringSuccess({ ruleId: result.ruleId, state: recurrencePostingState !== 'future' ? 'Waiting to post' : 'Scheduled', cadence: repeatCadence as RecurringExpenseCadence, nextDueOn: result.nextDueOn, scheduledFor: firstDueOn });
      setPostingCheckMessage('');
      setShowRecurringReview(false);
    } catch (error) {
      setRecurringError(error instanceof Error && 'userMessage' in error
        ? String((error as Error & { userMessage: string }).userMessage)
        : 'Could not save this recurring expense. Check your connection and try again.');
    } finally {
      recurringSaveLockRef.current = false;
      setRecurringSaving(false);
    }
  };

  useEffect(() => {
    if (recurringSuccess?.state !== 'Waiting to post') return;
    let active = true;
    void waitForRecurringOccurrence(() => expenseService.hasRecurringOccurrence(recurringSuccess.ruleId, recurringSuccess.scheduledFor))
      .then(async posted => {
        if (active && posted) {
          let nextDueOn: string | undefined;
          let scheduleRefreshed = false;
          try {
            nextDueOn = (await recurringExpenseService.get(recurringSuccess.ruleId))?.nextDueOn;
            scheduleRefreshed = true;
          } catch {
            setPostingCheckMessage('The expense posted. The next due date could not be refreshed yet.');
          }
          setRecurringSuccess(current => current?.ruleId === recurringSuccess.ruleId ? { ...current, state: 'Posted automatically', nextDueOn } : current);
          if (scheduleRefreshed) setPostingCheckMessage('');
        } else if (active) {
          setPostingCheckMessage('Still waiting for the server to confirm this expense.');
        }
      })
      .catch(() => {
        if (active) setPostingCheckMessage('Could not confirm posting right now. The schedule is saved; try again from Recurring expenses.');
      });
    return () => { active = false; };
  }, [recurringSuccess?.ruleId, recurringSuccess?.scheduledFor, recurringSuccess?.state]);

  const handleSubmit = async () => {
    if (!canSubmit || !resolvedSplits || loading) return;
    const isGroup = splitType === SplitType.GROUP;
    const participantIds = resolvedSplits.map(split => split.userId);
    try {
      await expenseMutations.create.mutateAsync({
        target: isGroup
          ? { kind: 'group', groupId: selectedGroupId, memberIds: participantIds }
          : { kind: 'friends', friendIds: selectedFriendIds },
        description: description.trim(),
        amount: total,
        currency: formCurrency,
        date: expenseDate.getTime(),
        payerId: activePayerId,
        splits: resolvedSplits,
        group: groups.find(item => item.id === selectedGroupId),
        navigateBack: () => router.back(),
      });
      trackExpenseCreated(analytics, {
        groupId: isGroup ? selectedGroupId : undefined,
        memberCount: participantIds.length || undefined,
        currency: formCurrency,
      });
    } catch (error) {
      console.error('Error creating expense:', error);
      trackExpenseCreationFailed(analytics, {
        groupId: isGroup ? selectedGroupId || undefined : undefined,
        error,
      });
      Alert.alert('Error', getExpenseSaveErrorMessage(error, 'Failed to create expense'));
    }
  };
  if (dataLoadError && !dataLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <NavigationHeader
          title="Add Expense"
          onBack={() => router.back()}
        />
        <AsyncErrorState
          message={getFetchErrorMessage(dataLoadError)}
          onRetry={() => void loadData()}
          title="Couldn't load"
        />
      </View>
    );
  }

  const actionDisabled = isRecurring ? !canSaveRecurring : !canSubmit || loading;
  const action = (
    <TouchableOpacity
      testID="add-expense-submit-button"
      accessibilityRole="button"
      accessibilityLabel={recurringSuccess ? 'Recurring expense saved' : isRecurring ? 'Review recurring expense' : 'Add expense'}
      accessibilityState={{ disabled: actionDisabled, busy: loading || recurringSaving || recurringMutations.create.isPending }}
      onPress={handleHeaderAction}
      disabled={actionDisabled}
      style={[
        styles.headerButton,
        styles.footerButton,
        {
          backgroundColor: !actionDisabled
            ? settle.buttonBackground
            : (colors.border),
        },
      ]}>
      {loading || recurringSaving || recurringMutations.create.isPending ? (
        <ActivityIndicator size="small" color={settle.buttonText} />
      ) : (
        <ThemedText style={[styles.headerButtonText, { color: !actionDisabled ? settle.buttonText : (isDark ? '#bbcabf' : '#6B7280') }]}>
          {recurringSuccess ? 'Saved' : isRecurring ? 'Review schedule' : 'Add expense'}
        </ThemedText>
      )}
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <NavigationHeader
        title="Add Expense"
        onBack={() => router.back()}
      />

      <KeyboardAwareScroll
        testID="expense-form-scroll"
        contentContainerStyle={styles.scrollContent}
        footerBackgroundColor={colors.background}
        footer={!recurringSuccess ? action : undefined}
      >
        <Animated.View style={[styles.content, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
          {recurringSuccess ? (
            <RecurringSavedCard
              result={recurringSuccess}
              postingCheckMessage={postingCheckMessage}
              onViewAll={() => router.push('/recurring-expenses' as never)}
            />
          ) : (
            <>
                <SplitWithCard
                  target={splitTarget}
                  label={splitTarget ? describeSplitTarget(splitTarget, groups, friends) : null}
                  loading={dataLoading || !recentsSettled}
                  locked={targetLocked}
                  onPress={openPicker}
                  recents={recentChips}
                  onSelectRecent={selectRecent}
                />
                <ExpenseAmountField
                  value={amount}
                  onChangeText={form.setAmount}
                  currencySymbol={formCurrencySymbol}
                  currency={formCurrency}
                  onCurrencyChange={setFormCurrency}
                  onSubmitEditing={() => descriptionInputRef.current?.focus()}
                  testID="expense-amount-input"
                />

                <ExpenseDescriptionField
                  inputRef={descriptionInputRef}
                  value={description}
                  onChangeText={form.setDescription}
                  placeholder="e.g. Dinner, Groceries, Uber..."
                  testID="expense-description-input"
                />

                {!splitTarget ? null : splitType === SplitType.GROUP && groupMembersLoadError ? (
                  <AsyncErrorState variant="compact" title="Couldn't load members"
                    message={getFetchErrorMessage(groupMembersLoadError)}
                    onRetry={() => void groupMembersQuery.refetch()} />
                ) : splitType === SplitType.GROUP && groupMembersQuery.isPending ? (
                  <Skeleton height={64} borderRadius={12} />
                ) : (
                  <View style={styles.splitSection}>
                    <ExpenseSplitField
                      value={split}
                      people={splitPeople}
                      group={splitType === SplitType.GROUP}
                      currentUserId={currentUserId}
                      amount={total}
                      currency={formCurrency}
                      description={description}
                      onApply={form.applySplit}
                    />
                  </View>
                )}

                <ExpenseDateField
                  label={isRecurring ? 'First expense date' : 'Date'}
                  accessibilityLabel={isRecurring ? 'First expense date' : 'Expense date'}
                  value={expenseDate}
                  onChange={form.setDate}
                  displayText={!isRecurring && firstDueOn === todayLocal ? 'Today' : undefined}
                  pickerTestID="expense-date-picker"
                />

                <ExpenseRepeatOptions
                  expanded={showMoreOptions}
                  onToggleExpanded={() => setShowMoreOptions(current => !current)}
                  cadence={repeatCadence}
                  onCadenceChange={cadence => { setRepeatCadence(cadence); setRecurringError(''); setRecurringSuccess(null); }}
                  firstExpenseLabel={formattedExpenseDate}
                  timeZone={resolvedTimeZone}
                  lastDueDate={lastDueDate}
                  onLastDueDateChange={setLastDueDate}
                  firstExpenseDate={expenseDate}
                  issues={recurringIssues}
                  error={recurringError}
                />
            </>
          )}
        </Animated.View>
      </KeyboardAwareScroll>

      <RecurringReviewSheet
        visible={showRecurringReview}
        onClose={() => setShowRecurringReview(false)}
        onSave={() => void saveRecurring()}
        canSave={canSaveRecurring}
        saving={recurringSaving || recurringMutations.create.isPending}
        description={description.trim()}
        amount={Number(amount || 0)}
        currencySymbol={formCurrencySymbol}
        scopeLabel={recurringScopeLabel}
        splitLabel={recurringSplitLabel}
        cadence={repeatCadence === 'weekly' ? 'weekly' : 'monthly'}
        startLabel={formattedExpenseDate}
        endLabel={lastDueDate ? formatDate(lastDueDate) : null}
        timeZone={resolvedTimeZone}
        shares={participants.map(participant => {
          const share = resolvedRecurringShares.find(item => item.userId === participant.id);
          return { id: participant.id, name: participant.name, shareAmount: share?.shareAmount || 0, percentage: share?.percentage };
        })}
        firstDueNow={recurrencePostingState !== 'future'}
        error={recurringError}
      />

      {Platform.OS !== 'ios' && <SplitWithPickerModal visible={pickerVisible} {...pickerProps} />}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  footerButton: { minHeight: 48, justifyContent: 'center' },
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
    // A fontWeight over the regular face clips the label on Android; use the semibold face itself.
    fontFamily: 'Manrope_600SemiBold',
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingBottom: 115,
  },
  content: {
    flex: 1,
    maxWidth: 600,
    width: '100%',
    alignSelf: 'center',
  },
  splitSection: {
    marginBottom: 24,
  },
});

import { ThemedText } from '@/components/themed-text';
import { AsyncErrorState } from '@/components/ui/async-error-state';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { KeyboardAwareScroll } from '@/components/ui/keyboard-aware-scroll';
import { NavigationHeader } from '@/components/ui/screen-header';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context-otp';
import { useAnalytics } from '@/contexts/analytics-context';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { getFetchErrorMessage } from '@/lib/fetch-error-message';
import { activityService } from '@/services/activity-service';
import { submitExpense } from '@/services/expense-intake';
import { expenseService } from '@/services/expense-service';
import { createRecurringExpenseSubmission, waitForRecurringOccurrence } from '@/services/recurring-expense-submission';
import { recurringExpenseService } from '@/services/recurring-expense-service';
import { groupService } from '@/services/group-service';
import {
  trackExpenseCreated,
  trackExpenseCreationFailed,
  trackExpenseStarted,
} from '@/lib/analytics/track';
import { createReactQueryCacheAdapter } from '@/services/query-cache-adapter';
import { queryKeys } from '@/services/query-keys';
import { userService } from '@/services/user-service';
import { useCurrency } from '@/contexts/currency-context';
import { useRecurringExpenseMutations } from '@/hooks/use-recurring-expense-mutations';
import { useRecurringExpenseRule } from '@/hooks/use-recurring-expense-queries';
import type { RecurringExpenseCadence, RecurringExpenseRuleInput } from '@/types/database';
import { formatDate } from '@/utils/date';
import { filterFriendsForExpenseSearch } from '@/utils/friend-search';
import { getGroupExpenseParticipant } from '@/utils/group-expense-participants';
import { getVisibleEmail } from '@/utils/validation';
import { getInitialPostingState } from '@/utils/recurring-schedule';
import { getRecurringSplitType } from '@/utils/recurring-edit-form';
import { getCurrencySymbol } from '@/utils/currency';
import {
  getRecurringScheduleIssueMessage,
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
  RecurringEndDateField,
  RecurringIssueBanner,
} from '@/components/expenses/expense-form-fields';
import { ExpenseSplitField } from '@/components/expenses/expense-split-field';
import { useExpenseDetails } from '@/hooks/use-expense-details';
import NetInfo from '@react-native-community/netinfo';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { webSafeAreaProps } from '@/utils/web-safe-area';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { ReactNode } from 'react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Animated,
  Keyboard,
  Modal,
  Platform,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  type TextInputInstance,
  type StyleProp,
  TouchableOpacity,
  View,
  type ViewStyle,
} from 'react-native';

type RecurringReviewSheetContainerProps = {
  children: ReactNode;
  style: StyleProp<ViewStyle>;
};

function RecurringReviewSheetContainer({ children, style }: RecurringReviewSheetContainerProps) {
  if (Platform.OS === 'web') {
    return (
      <View testID="recurring-expense-review-sheet" {...webSafeAreaProps('review-sheet')} style={style}>
        {children}
      </View>
    );
  }

  return (
    <SafeAreaView testID="recurring-expense-review-sheet" edges={['bottom']} style={style}>
      {children}
    </SafeAreaView>
  );
}

export default function AddExpenseScreen() {
  return <ExpenseForm />;
}

function ExpenseForm() {
  const { colors, recurring, settle, isDark } = useThemeColors();
  const { user } = useAuth();
  const { currency: preferredCurrency } = useCurrency();
  const { service: analytics } = useAnalytics();
  const { groupId: preselectedGroupId, friendId: preselectedFriendId, prefillRuleId } = useLocalSearchParams<{
    groupId?: string;
    friendId?: string;
    prefillRuleId?: string;
  }>();
  const currentUserId = user?.id || '';
  const queryClient = useQueryClient();
  const recurringMutations = useRecurringExpenseMutations(currentUserId);
  const friendsHomeQueryKey = useMemo(() => queryKeys.friends.home(currentUserId), [currentUserId]);

  const prefillRuleQuery = useRecurringExpenseRule(currentUserId, prefillRuleId || '');
  const prefillAppliedRef = useRef(false);

  const [formCurrency, setFormCurrency] = useState<string>(preferredCurrency);
  const formCurrencySymbol = getCurrencySymbol(formCurrency);
  const [repeatCadence, setRepeatCadence] = useState<'none' | RecurringExpenseCadence>('none');
  const [showMoreOptions, setShowMoreOptions] = useState(false);
  const [lastDueDate, setLastDueDate] = useState<Date | null>(null);
  const [showRecurringReview, setShowRecurringReview] = useState(false);
  const [recurringError, setRecurringError] = useState('');
  const [recurringSaving, setRecurringSaving] = useState(false);
  const [postingCheckMessage, setPostingCheckMessage] = useState('');
  const recurringSaveLockRef = useRef(false);
  const [recurringSuccess, setRecurringSuccess] = useState<{ ruleId: string; state: string; cadence: RecurringExpenseCadence; nextDueOn?: string; scheduledFor: string } | null>(null);
  const [expenseStep, setExpenseStep] = useState<1 | 2>(preselectedGroupId || preselectedFriendId ? 2 : 1);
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
  const groups = groupsQuery.data ?? [];
  const friends = useMemo(() => friendsQuery.data ?? [], [friendsQuery.data]);
  const [friendSearchQuery, setFriendSearchQuery] = useState('');
  const [selectedFriendIds, setSelectedFriendIds] = useState<string[]>(preselectedFriendId ? [preselectedFriendId] : []);
  const [loading, setLoading] = useState(false);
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
      setExpenseStep(2);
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

  const visibleFriends = useMemo(() => {
    if (preselectedFriendId) {
      return friends.filter(friend => friend.id === preselectedFriendId);
    }

    return filterFriendsForExpenseSearch(friends, friendSearchQuery);
  }, [friends, friendSearchQuery, preselectedFriendId]);

  const displayedFriends = useMemo(() => {
    const maxVisibleFriends = friendSearchQuery.trim() ? 40 : 20;
    if (preselectedFriendId) return visibleFriends;

    const selected = visibleFriends.filter(friend => selectedFriendIds.includes(friend.id));
    const remaining = visibleFriends.filter(friend => !selectedFriendIds.includes(friend.id));
    return [...selected, ...remaining].slice(0, maxVisibleFriends);
  }, [friendSearchQuery, preselectedFriendId, selectedFriendIds, visibleFriends]);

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

  const loadGroupMembersForSelection = useCallback(async () => {
    await groupMembersQuery.refetch();
  }, [groupMembersQuery]);

  const selectGroup = (groupId: string) => {
    if (groupId === selectedGroupId) return;
    setSelectedGroupId(groupId);
    form.resetParticipants();
  };

  const toggleFriend = (friendId: string) => {
    form.resetParticipants();
    if (selectedFriendIds.includes(friendId)) {
      setSelectedFriendIds(selectedFriendIds.filter(id => id !== friendId));
    } else {
      setSelectedFriendIds([...selectedFriendIds, friendId]);
    }
  };

  const canContinue = splitType === SplitType.GROUP ? !!selectedGroupId : selectedFriendIds.length > 0;
  const isRecurring = repeatCadence !== 'none';
  const selectedGroup = groups.find(group => group.id === selectedGroupId);
  const selectedFriendNames = selectedFriendIds
    .map(friendId => friends.find(friend => friend.id === friendId)?.name)
    .filter((name): name is string => !!name);
  const activePayerId = split.payerId;
  const canSubmit = canContinue && form.issues.length === 0 &&
    (splitType !== SplitType.GROUP || groupMembersQuery.isSuccess);
  const formattedExpenseDate = formatDate(expenseDate);
  const formattedLastDueDate = lastDueDate ? formatDate(lastDueDate) : 'No end date';
  const formatRecurringLocalDate = (date: string) => formatDate(new Date(`${date}T12:00:00`));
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

  const handleHeaderBack = () => {
    if (expenseStep === 2 && !preselectedGroupId && !preselectedFriendId) {
      setExpenseStep(1);
      return;
    }
    router.back();
  };

  const handleHeaderAction = () => {
    if (expenseStep === 1) {
      if (canContinue) setExpenseStep(2);
      return;
    }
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

    setLoading(true);
    try {
      const amountNum = total;
      const trimmedDescription = description.trim();
      const participantIds = resolvedSplits.map(split => split.userId);

      const isGroup = splitType === SplitType.GROUP;
      const group = groups.find(item => item.id === selectedGroupId);
      const friendDetailKeys = selectedFriendIds.map(friendId => queryKeys.friends.detail(currentUserId, friendId));
      const keys = {
        home: friendsHomeQueryKey,
        groupDetail: isGroup ? queryKeys.groups.detail(currentUserId, selectedGroupId) : undefined,
        groupPairTotals: isGroup ? queryKeys.groups.pairTotals(currentUserId, selectedGroupId) : undefined,
        friendDetails: isGroup ? [] : friendDetailKeys,
        groups: queryKeys.groups.list(currentUserId),
        expenses: queryKeys.expenses.list(currentUserId),
        activity: queryKeys.activity.list(currentUserId),
      };

      await submitExpense({
        target: isGroup
          ? { kind: 'group', groupId: selectedGroupId, memberIds: participantIds }
          : { kind: 'friends', friendIds: selectedFriendIds },
        description: trimmedDescription,
        amount: amountNum,
        currency: formCurrency,
        date: expenseDate.getTime(),
        payerId: activePayerId,
        currentUserId,
        currentUser: user!,
        splits: resolvedSplits,
        group,
        cache: createReactQueryCacheAdapter(queryClient),
        keys,
        save: (expense, expenseSplits) => expenseService.create(expense, expenseSplits),
        navigateBack: () => router.back(),
        logActivity: async ({ expense, userName, groupName }) => {
          await activityService.logExpenseCreated({
            expenseId: expense.id,
            userId: currentUserId,
            userName,
            description: expense.description,
            amount: expense.amount,
            groupId: expense.groupId,
            groupName,
          });
        },
        warn: error => console.warn('Expense follow-up failed:', error),
      });

      trackExpenseCreated(analytics, {
        groupId: isGroup ? selectedGroupId : undefined,
        memberCount: participantIds.length || undefined,
        currency: formCurrency,
      });
    } catch (error) {
      console.error('Error creating expense:', error);
      trackExpenseCreationFailed(analytics, {
        groupId: splitType === SplitType.GROUP ? selectedGroupId || undefined : undefined,
        error,
      });
      Alert.alert('Error', 'Failed to create expense');
    } finally {
      setLoading(false);
    }
  }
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

  const actionDisabled = expenseStep === 1 ? !canContinue : isRecurring ? !canSaveRecurring : !canSubmit || loading;
  const action = (
    <TouchableOpacity
      testID={expenseStep === 1 ? 'add-expense-next-button' : 'add-expense-submit-button'}
      accessibilityRole="button"
      accessibilityLabel={recurringSuccess ? 'Recurring expense saved' : expenseStep === 1 ? 'Continue to expense details' : isRecurring ? 'Review recurring expense' : 'Add expense'}
      accessibilityState={{ disabled: actionDisabled, busy: loading || recurringSaving || recurringMutations.create.isPending }}
      onPress={handleHeaderAction}
      disabled={actionDisabled}
      style={[
        styles.headerButton,
        expenseStep === 2 && styles.footerButton,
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
          {recurringSuccess ? 'Saved' : expenseStep === 1 ? 'Next' : isRecurring ? 'Review schedule' : 'Add expense'}
        </ThemedText>
      )}
    </TouchableOpacity>
  );

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <NavigationHeader
        title={expenseStep === 1 ? 'Choose people' : 'Add Expense'}
        onBack={handleHeaderBack}
        rightAction={expenseStep === 1 ? action : undefined}
      />

      <KeyboardAwareScroll
        testID="expense-form-scroll"
        contentContainerStyle={styles.scrollContent}
        footerBackgroundColor={colors.background}
        footer={expenseStep === 2 && !recurringSuccess ? action : undefined}
      >
        <Animated.View style={[styles.content, { opacity: fadeAnim, transform: [{ translateY: slideAnim }] }]}>
          {recurringSuccess ? (
            <View style={[styles.recurringSuccess, { backgroundColor: colors.card, borderColor: colors.border }]} accessibilityRole="summary">
              <ThemedText style={[styles.recurringSuccessTitle, { color: colors.text }]}>{recurringSuccess.state}</ThemedText>
              <ThemedText style={{ color: colors.textSecondary }}>
                {recurringSuccess.state === 'Posted automatically'
                  ? `First expense posted for ${formatRecurringLocalDate(recurringSuccess.scheduledFor)}. `
                  : recurringSuccess.state === 'Waiting to post'
                    ? `First expense is due ${formatRecurringLocalDate(recurringSuccess.scheduledFor)}. `
                    : recurringSuccess.nextDueOn ? `Next expense due ${formatRecurringLocalDate(recurringSuccess.nextDueOn)}. ` : ''}
                {recurringSuccess.state === 'Waiting to post' ? 'Waiting for the server to post it. ' : ''}
                {recurringSuccess.state === 'Posted automatically' && recurringSuccess.nextDueOn ? `Next expense due ${formatRecurringLocalDate(recurringSuccess.nextDueOn)}. ` : ''}
                Your {recurringSuccess.cadence} expense is saved.
              </ThemedText>
              {!!postingCheckMessage && <ThemedText accessibilityRole="alert" style={{ color: colors.textSecondary }}>{postingCheckMessage}</ThemedText>}
              <TouchableOpacity accessibilityRole="link" accessibilityLabel="View recurring expenses" onPress={() => router.push('/recurring-expenses' as never)} style={styles.recurringListLink}>
                <ThemedText style={{ color: colors.tint, fontWeight: '700' }}>View recurring expenses</ThemedText>
                <IconSymbol name="chevron.right" size={14} color={colors.tint} />
              </TouchableOpacity>
            </View>
          ) : (
            <>
          {expenseStep === 2 && (
            <>
              <View style={[styles.participantSummary, {
                backgroundColor: colors.card,
                borderColor: colors.border,
              }]}>
                <View style={[styles.participantSummaryIcon, { backgroundColor: isDark ? '#222a3d' : 'rgba(34, 197, 94, 0.1)' }]}>
                  <IconSymbol
                    name={splitType === SplitType.GROUP ? 'person.3.fill' : 'person.2.fill'}
                    size={18}
                    color={isDark ? '#4edea3' : colors.tint}
                  />
                </View>
                <View style={styles.participantSummaryCopy}>
                  <ThemedText style={[styles.participantSummaryLabel, { color: colors.textSecondary }]}>Splitting with</ThemedText>
                  <ThemedText style={[styles.participantSummaryNames, { color: colors.text }]} numberOfLines={2}>
                    {splitType === SplitType.GROUP
                      ? selectedGroup?.name || 'Selected group'
                      : selectedFriendNames.join(', ')}
                  </ThemedText>
                </View>
              </View>
              <ExpenseAmountField
                value={amount}
                onChangeText={form.setAmount}
                currencySymbol={formCurrencySymbol}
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

              {splitType === SplitType.GROUP && groupMembersLoadError ? (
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

              <TouchableOpacity testID="expense-more-options" accessibilityRole="button"
                accessibilityState={{ expanded: showMoreOptions }}
                onPress={() => setShowMoreOptions(current => !current)}
                style={[styles.inputContainer, { borderColor: colors.border, backgroundColor: colors.card }]}>
                <ThemedText style={styles.textInput}>
                  {isRecurring && !showMoreOptions ? (repeatCadence === 'weekly' ? 'Repeats weekly' : 'Repeats monthly') : 'More options'}
                </ThemedText>
                <IconSymbol name={showMoreOptions ? 'chevron.down' : 'chevron.right'} size={14} color={colors.textSecondary} />
              </TouchableOpacity>
              {showMoreOptions && (
              <View style={styles.inputSection}>
                <ThemedText style={[styles.inputLabel, { color: colors.textSecondary }]}>Repeat</ThemedText>
                <View style={[styles.repeatOptions, { backgroundColor: colors.card, borderColor: colors.border }]} accessibilityRole="radiogroup" accessibilityLabel="Repeat schedule">
                  {([
                    { value: 'none', label: 'Does not repeat' },
                    { value: 'weekly', label: 'Every week' },
                    { value: 'monthly', label: 'Every month' },
                  ] as const).map(option => {
                    const selected = repeatCadence === option.value;
                    return (
                      <TouchableOpacity
                        key={option.value}
                        accessibilityRole="radio"
                        accessibilityState={{ checked: selected }}
                        accessibilityLabel={option.label}
                        testID={`expense-repeat-${option.value}`}
                        onPress={() => { setRepeatCadence(option.value); setRecurringError(''); setRecurringSuccess(null); }}
                        style={[styles.repeatOption, { backgroundColor: selected ? settle.buttonBackground : 'transparent' }]}>
                        <ThemedText style={{ color: selected ? settle.buttonText : colors.text, fontWeight: selected ? '700' : '500' }}>
                          {option.label}
                        </ThemedText>
                      </TouchableOpacity>
                    );
                  })}
                </View>
                {isRecurring && (
                  <View style={[styles.recurringConfigCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
                    {/* Schedule Info Box */}
                    <View style={[styles.recurringInfoBanner, { backgroundColor: recurring.noticeBackground, borderColor: colors.border }]}>
                      <View style={[styles.recurringIconBadge, { backgroundColor: isDark ? 'rgba(0,0,0,0.4)' : '#FFFFFF' }]}>
                        <IconSymbol name="arrow.trianglehead.2.clockwise" size={16} color={colors.tint} />
                      </View>
                      <View style={styles.recurringInfoContent}>
                        <ThemedText style={[styles.recurringInfoTitle, { color: colors.text }]}>
                          {repeatCadence === 'weekly' ? 'Weekly schedule' : 'Monthly schedule'}
                        </ThemedText>
                        <ThemedText style={[styles.recurringInfoSubtext, { color: colors.textSecondary }]}>
                          First expense on {formattedExpenseDate} · Auto-added around 9:00 a.m. ({resolvedTimeZone})
                        </ThemedText>
                      </View>
                    </View>

                    <RecurringEndDateField
                      value={lastDueDate}
                      onChange={setLastDueDate}
                      minimumDate={expenseDate}
                      pickerTestID="expense-last-due-picker"
                    />

                    {recurringIssues.map(issue => issue === 'payer-must-be-you' ? (
                      <View key={issue} style={[styles.recurringAlertBanner, { backgroundColor: recurring.pausedBannerBackground, borderColor: recurring.pausedBannerBorder }]}>
                        <IconSymbol name="exclamationmark.triangle" size={16} color={recurring.paused} />
                        <ThemedText style={[styles.recurringAlertBannerText, { color: recurring.pausedText }]}>
                          {getRecurringScheduleIssueMessage(issue)}
                        </ThemedText>
                      </View>
                    ) : (
                      <RecurringIssueBanner key={issue} message={getRecurringScheduleIssueMessage(issue)} />
                    ))}
                    {!!recurringError && <RecurringIssueBanner message={recurringError} />}
                  </View>
                )}
              </View>

              )}
            </>
          )}

          {/* Split Type Toggle - only show if not pre-selected from friend/group screen */}
          {expenseStep === 1 && !preselectedGroupId && !preselectedFriendId && (
            <View style={styles.inputSection}>
              <ThemedText style={[styles.inputLabel, { color: colors.textSecondary }]}>
                Split with
              </ThemedText>
              <View
                style={[
                  styles.toggleContainer,
                  {
                    backgroundColor: colors.card,
                    borderColor: colors.border,
                  },
                ]}>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ selected: splitType === SplitType.GROUP }}
                  style={[
                    styles.toggleButton,
                    {
                      backgroundColor: splitType === SplitType.GROUP
                        ? (settle.buttonBackground)
                        : 'transparent',
                    },
                  ]}
                  onPress={() => {
                    setFriendSearchQuery('');
                    setSplitType(SplitType.GROUP);
                    form.resetParticipants();
                  }}>
                  <IconSymbol
                    name="person.3.fill"
                    size={17}
                    color={splitType === SplitType.GROUP ? settle.buttonText : (colors.textSecondary)}
                  />
                  <Text style={[
                    styles.toggleText,
                    { color: splitType === SplitType.GROUP ? settle.buttonText : (colors.textSecondary) },
                  ]}>
                    Group
                  </Text>
                </TouchableOpacity>
                <TouchableOpacity
                  accessibilityRole="button"
                  accessibilityState={{ selected: splitType === SplitType.FRIENDS }}
                  style={[
                    styles.toggleButton,
                    {
                      backgroundColor: splitType === SplitType.FRIENDS
                        ? (settle.buttonBackground)
                        : 'transparent',
                    },
                  ]}
                  onPress={() => {
                    setSplitType(SplitType.FRIENDS);
                    form.resetParticipants();
                  }}>
                  <IconSymbol
                    name="person.2.fill"
                    size={17}
                    color={splitType === SplitType.FRIENDS ? settle.buttonText : (colors.textSecondary)}
                  />
                  <Text style={[
                    styles.toggleText,
                    { color: splitType === SplitType.FRIENDS ? settle.buttonText : (colors.textSecondary) },
                  ]}>
                    Friends
                  </Text>
                </TouchableOpacity>
              </View>
            </View>
          )}

          {/* Selection List */}
          {expenseStep === 1 && (
            <View style={styles.selectionSection}>
              <ThemedText style={[styles.inputLabel, { color: colors.textSecondary }]}>
                {splitType === SplitType.GROUP ? 'Select a group' : 'Select friends'}
              </ThemedText>

              {splitType === SplitType.GROUP && selectedGroupId && groupMembersLoadError && !groupMembersQuery.isLoading && (
                <AsyncErrorState
                  variant="compact"
                  title="Couldn't load members"
                  message={getFetchErrorMessage(groupMembersLoadError)}
                  onRetry={() => void loadGroupMembersForSelection()}
                />
              )}

              {dataLoading ? (
                <View style={{ gap: 12 }}>
                  {Array.from({ length: 4 }).map((_, index) => (
                    <View key={index} style={{ flexDirection: 'row', alignItems: 'center', paddingVertical: 12, gap: 14 }}>
                      <Skeleton width={44} height={44} borderRadius={22} />
                      <Skeleton width={150} height={16} />
                    </View>
                  ))}
                </View>
              ) : splitType === SplitType.GROUP ? (
                <View style={styles.optionsList}>
                  {groups.length === 0 ? (
                    <View style={styles.emptyState}>
                      <IconSymbol name="person.3" size={32} color={colors.textSecondary} />
                      <ThemedText style={[styles.emptyText, { color: colors.textSecondary }]}>
                        No groups yet
                      </ThemedText>
                    </View>
                  ) : (
                    groups.map(group => {
                      // If preselected from group screen, only show that group and make it non-interactive
                      if (preselectedGroupId && group.id !== preselectedGroupId) return null;

                      return (
                        <TouchableOpacity
                          key={group.id}
                          accessibilityLabel={`Select group ${group.name}`}
                          style={[
                            styles.optionRow
                          ]}
                          onPress={() => !preselectedGroupId && selectGroup(group.id)}
                          disabled={!!preselectedGroupId}>
                          <View style={[styles.optionIcon, {
                            backgroundColor: selectedGroupId === group.id
                              ? (settle.buttonBackground)
                              : (settle.avatarUnselectedBackground),
                          }]}>
                            <IconSymbol
                              name="person.3.fill"
                              size={20}
                              color={selectedGroupId === group.id ? settle.buttonText : (colors.text)}
                            />
                          </View>
                          <View style={styles.optionTextContainer}>
                            <Text style={[styles.optionText, { color: selectedGroupId === group.id ? (settle.buttonBackground) : (colors.text) }]}>
                              {group.name}
                            </Text>
                          </View>
                          {selectedGroupId === group.id && (
                            <IconSymbol name="checkmark.circle.fill" size={22} color={settle.buttonBackground} />
                          )}
                        </TouchableOpacity>
                      );
                    })
                  )}
                </View>
              ) : (
                <View style={styles.optionsList}>
                  {friends.length === 0 ? (
                    <View style={styles.emptyState}>
                      <IconSymbol name="person.2" size={32} color={colors.textSecondary} />
                      <ThemedText style={[styles.emptyText, { color: colors.textSecondary }]}>
                        No friends yet
                      </ThemedText>
                    </View>
                  ) : (
                    <>
                      {!preselectedFriendId && (
                        <View style={[styles.searchContainer, {
                          backgroundColor: colors.card,
                          borderColor: colors.border,
                        }]}>
                          <IconSymbol name="magnifyingglass" size={18} color={colors.textSecondary} />
                          <TextInput
                            style={[styles.searchInput, { color: colors.text }]}
                            value={friendSearchQuery}
                            onChangeText={setFriendSearchQuery}
                            placeholder={`Search ${friends.length} friends`}
                            placeholderTextColor={colors.textSecondary}
                            autoCapitalize="none"
                            autoCorrect={false}
                            returnKeyType="search"
                          />
                          {friendSearchQuery.length > 0 && (
                            <TouchableOpacity
                              accessibilityLabel="Clear friend search"
                              onPress={() => setFriendSearchQuery('')}
                              style={styles.clearSearchButton}>
                              <IconSymbol name="xmark.circle.fill" size={18} color={colors.textSecondary} />
                            </TouchableOpacity>
                          )}
                        </View>
                      )}
                      {visibleFriends.length === 0 ? (
                        <View style={styles.emptyState}>
                          <IconSymbol name="magnifyingglass" size={32} color={colors.textSecondary} />
                          <ThemedText style={[styles.emptyText, { color: colors.textSecondary }]}>No matching friends</ThemedText>
                        </View>
                      ) : (
                        <>
                          {visibleFriends.length > displayedFriends.length && (
                            <ThemedText style={[styles.friendListHint, { color: colors.textSecondary }]}>
                              {friendSearchQuery.trim()
                                ? `Showing ${displayedFriends.length} matches. Refine your search to see fewer.`
                                : `Showing ${displayedFriends.length} of ${visibleFriends.length}. Search to find someone else.`}
                            </ThemedText>
                          )}
                          {displayedFriends.map(friend => {
                            const isSelected = selectedFriendIds.includes(friend.id);
                            return (
                              <TouchableOpacity
                                key={friend.id}
                                style={[
                                  styles.optionRow,
                                ]}
                                onPress={() => !preselectedFriendId && toggleFriend(friend.id)}
                                disabled={!!preselectedFriendId}>
                                <View style={[styles.optionAvatar, {
                                  backgroundColor: isSelected
                                    ? (settle.buttonBackground)
                                    : (settle.avatarUnselectedBackground),
                                }]}>
                                  <Text style={[styles.avatarText, {
                                    color: isSelected ? settle.buttonText : (colors.text),
                                  }]}>
                                    {friend.name.charAt(0).toUpperCase()}
                                  </Text>
                                </View>
                                <View style={styles.optionTextContainer}>
                                  <Text style={[styles.optionText, { color: isSelected ? (settle.buttonBackground) : (colors.text) }]}>
                                    {friend.name}
                                  </Text>
                                  {getVisibleEmail(friend.email) && (
                                    <Text style={[styles.optionSubtext, { color: isDark ? '#6B7280' : colors.textSecondary }]}>
                                      {getVisibleEmail(friend.email)}
                                    </Text>
                                  )}
                                </View>
                                {
                                  isSelected && (
                                    <IconSymbol name="checkmark.circle.fill" size={22} color={settle.buttonBackground} />
                                  )
                                }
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
          )}

            </>
          )}
        </Animated.View>
      </KeyboardAwareScroll>

      <Modal
        visible={showRecurringReview}
        animationType="slide"
        presentationStyle="overFullScreen"
        transparent
        onRequestClose={() => setShowRecurringReview(false)}>
        <View style={styles.reviewBackdrop}>
          <RecurringReviewSheetContainer style={[styles.reviewSheet, { backgroundColor: colors.modalBackground, borderColor: colors.border }]}>
            <ScrollView
              testID="recurring-review-scroll"
              style={styles.reviewBody}
              contentContainerStyle={styles.reviewBodyContent}
              showsVerticalScrollIndicator
              keyboardShouldPersistTaps="handled"
              keyboardDismissMode="on-drag">
              <View style={styles.reviewHandle} />
              <ThemedText style={[styles.reviewTitle, { color: colors.text }]}>Review recurring expense</ThemedText>
              <ThemedText style={[styles.reviewDescription, { color: colors.text }]}>{description.trim()} · {formCurrencySymbol}{Number(amount || 0).toFixed(2)}</ThemedText>
              <ThemedText style={[styles.reviewMeta, { color: colors.textSecondary }]}>{recurringScopeLabel} · {recurringSplitLabel}</ThemedText>
              <ThemedText style={[styles.reviewMeta, { color: colors.textSecondary }]}>{repeatCadence === 'weekly' ? 'Every week' : 'Every month'} · Start date {formattedExpenseDate}</ThemedText>
              <ThemedText style={[styles.reviewMeta, { color: colors.textSecondary }]}>{lastDueDate ? `End date ${formattedLastDueDate}` : 'End date: No end date'} · Paid by You</ThemedText>
              <ThemedText style={[styles.reviewMeta, { color: colors.textSecondary }]}>Around 9:00 a.m. in {resolvedTimeZone}</ThemedText>
              <ThemedText style={[styles.reviewSectionLabel, { color: colors.textSecondary }]}>Participants and shares</ThemedText>
              <View style={styles.reviewParticipants}>
                {participants.map(participant => {
                  const share = resolvedRecurringShares.find(item => item.userId === participant.id);
                  return <View key={participant.id} style={styles.reviewParticipantRow}>
                    <ThemedText style={{ color: colors.text, flex: 1 }}>{participant.name}</ThemedText>
                    <ThemedText style={{ color: colors.text, fontVariant: ['tabular-nums'], textAlign: 'right', flexShrink: 1 }}>{formCurrencySymbol}{(share?.shareAmount || 0).toFixed(2)}{share?.percentage !== undefined ? ` · ${share.percentage}%` : ''}</ThemedText>
                  </View>;
                })}
              </View>
              <View testID="recurring-payment-warning" style={[styles.automaticWarning, { backgroundColor: colors.infoSurface, borderColor: colors.border }]}>
                <ThemedText style={{ color: colors.text }}>Vasuli will add this expense automatically on each due date. It cannot verify that you paid the bill.</ThemedText>
              </View>
              {recurrencePostingState !== 'future' && <ThemedText style={[styles.recurrenceNotice, { color: colors.textSecondary }]}>This expense is due today and will show Waiting to post until the server confirms it.</ThemedText>}
              {!!recurringError && <ThemedText accessibilityRole="alert" style={[styles.recurrenceNotice, { color: colors.error }]}>{recurringError}</ThemedText>}
            </ScrollView>
            <View style={[styles.reviewActions, { backgroundColor: colors.modalBackground, borderTopColor: colors.border }]}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityState={{ disabled: !canSaveRecurring, busy: recurringSaving || recurringMutations.create.isPending }}
                testID="save-recurring-expense-button"
                disabled={!canSaveRecurring || recurringSaving || recurringMutations.create.isPending}
                onPress={() => void saveRecurring()}
                style={[styles.reviewPrimaryButton, { backgroundColor: canSaveRecurring ? settle.buttonBackground : colors.border }]}>
                {recurringSaving || recurringMutations.create.isPending ? <ActivityIndicator color={settle.buttonText} /> : <ThemedText style={{ color: canSaveRecurring ? settle.buttonText : colors.textSecondary, fontWeight: '700' }}>Save recurring expense</ThemedText>}
              </TouchableOpacity>
              <TouchableOpacity testID="recurring-review-cancel" accessibilityRole="button" onPress={() => setShowRecurringReview(false)} style={styles.reviewCancelButton}>
                <ThemedText style={{ color: colors.textSecondary, fontWeight: '600' }}>Back to expense</ThemedText>
              </TouchableOpacity>
            </View>
          </RecurringReviewSheetContainer>
        </View>
      </Modal>
    </View >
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
    fontWeight: '600',
  },
  participantSummary: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 14,
    borderWidth: 1,
    marginBottom: 22,
  },
  participantSummaryIcon: {
    width: 36,
    height: 36,
    borderRadius: 10,
    alignItems: 'center',
    justifyContent: 'center',
  },
  participantSummaryCopy: {
    flex: 1,
    gap: 2,
  },
  participantSummaryLabel: {
    fontSize: 12,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.4,
  },
  participantSummaryNames: {
    fontSize: 15,
    fontWeight: '700',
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
  inputSection: {
    marginBottom: 24,
  },
  inputLabel: {
    fontSize: 13,
    lineHeight: 18,
    fontWeight: '700',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 10,
  },
  inputContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingVertical: 14,
    borderRadius: 14,
    borderWidth: 1,
    gap: 12,
  },
  repeatOptions: {
    flexDirection: 'row',
    borderWidth: 1,
    borderRadius: 14,
    padding: 4,
    gap: 4,
  },
  repeatOption: {
    flex: 1,
    minHeight: 44,
    borderRadius: 10,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: 4,
  },
  recurringConfigCard: {
    marginTop: 12,
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    gap: 14,
  },
  recurringInfoBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    padding: 12,
    borderRadius: 12,
    borderWidth: 1,
  },
  recurringIconBadge: {
    width: 32,
    height: 32,
    borderRadius: 16,
    justifyContent: 'center',
    alignItems: 'center',
  },
  recurringInfoContent: {
    flex: 1,
    gap: 2,
  },
  recurringInfoTitle: {
    fontSize: 14,
    lineHeight: 19,
    fontWeight: '700',
  },
  recurringInfoSubtext: {
    fontSize: 12,
    lineHeight: 16,
  },
  recurringAlertBanner: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    padding: 10,
    borderRadius: 10,
    borderWidth: 1,
  },
  recurringAlertBannerText: {
    flex: 1,
    fontSize: 12,
    lineHeight: 16,
    fontWeight: '500',
  },
  recurrenceNotice: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 8,
  },
  recurringSuccess: {
    padding: 16,
    marginBottom: 20,
    borderWidth: 1,
    borderRadius: 16,
    gap: 6,
  },
  recurringSuccessTitle: {
    fontSize: 17,
    fontWeight: '700',
  },
  recurringListLink: {
    flexDirection: 'row',
    alignItems: 'center',
    minHeight: 44,
    gap: 4,
    marginTop: 2,
  },
  reviewBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
    backgroundColor: 'rgba(0,0,0,0.48)',
  },
  reviewSheet: {
    width: '100%',
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    borderWidth: 1,
    flexShrink: 1,
    maxHeight: '94%',
  },
  reviewBody: {
    flexGrow: 1,
    flexShrink: 1,
  },
  reviewBodyContent: {
    paddingHorizontal: 22,
    paddingTop: 10,
    paddingBottom: 16,
  },
  reviewActions: {
    flexShrink: 0,
    borderTopWidth: 1,
    paddingHorizontal: 22,
    paddingTop: 8,
    paddingBottom: 8,
    gap: 4,
  },
  reviewHandle: {
    alignSelf: 'center',
    width: 36,
    height: 4,
    borderRadius: 2,
    backgroundColor: 'rgba(128,128,128,0.5)',
    marginBottom: 14,
  },
  reviewTitle: {
    fontSize: 21,
    lineHeight: 28,
    fontWeight: '700',
    marginBottom: 12,
  },
  reviewDescription: {
    fontSize: 17,
    lineHeight: 24,
    fontWeight: '700',
  },
  reviewMeta: {
    fontSize: 14,
    lineHeight: 19,
    marginTop: 4,
  },
  reviewSectionLabel: {
    fontSize: 12,
    fontWeight: '700',
    letterSpacing: 0.5,
    textTransform: 'uppercase',
    marginTop: 18,
    marginBottom: 4,
  },
  reviewParticipants: {
    gap: 2,
  },
  reviewParticipantRow: {
    minHeight: 44,
    flexDirection: 'row',
    alignItems: 'flex-start',
    gap: 10,
    paddingVertical: 8,
  },
  automaticWarning: {
    borderWidth: 1,
    borderRadius: 12,
    padding: 12,
    marginTop: 14,
  },
  reviewPrimaryButton: {
    minHeight: 52,
    borderRadius: 14,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  reviewCancelButton: {
    minHeight: 48,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 12,
  },
  textInput: {
    flex: 1,
    fontSize: 16,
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
    color: '#fff',
  },
  selectionSection: {
    marginBottom: 24,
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
  optionAvatar: {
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

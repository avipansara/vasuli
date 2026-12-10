import { ThemedText } from '@/components/themed-text';
import { AsyncErrorState } from '@/components/ui/async-error-state';
import { KeyboardAwareScroll } from '@/components/ui/keyboard-aware-scroll';
import { NavigationHeader } from '@/components/ui/screen-header';
import { Skeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context-otp';
import { useExpenseDetails } from '@/hooks/use-expense-details';
import { useRecurringExpenseMutations } from '@/hooks/use-recurring-expense-mutations';
import { useRecurringExpenseRule } from '@/hooks/use-recurring-expense-queries';
import { useRefetchOnFocus } from '@/hooks/use-refetch-on-focus';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { getFetchErrorMessage } from '@/lib/fetch-error-message';
import { userService } from '@/services/user-service';
import { groupService } from '@/services/group-service';
import { queryKeys } from '@/services/query-keys';
import { getCurrencySymbol } from '@/utils/currency';
import type { RecurringExpenseRuleInput } from '@/types/database';
import type { ExpenseParticipant } from '@/components/expenses';
import {
  ExpenseAmountField,
  ExpenseDescriptionField,
  RecurringEndDateField,
  RecurringIssueBanner,
} from '@/components/expenses/expense-form-fields';
import { ExpenseSplitField } from '@/components/expenses/expense-split-field';
import { dateOnlyToLocalDate } from '@/utils/expense-date';
import {
  getRecurringScheduleIssueMessage,
  ruleToExpenseDetails,
  toLocalDateString,
  toRecurringParticipants,
  validateRecurringSchedule,
} from '@/utils/expense-form';
import {
  canManageRecurringRule,
  formatCadence,
  formatRecurringLocalDate,
} from '@/utils/recurring-management';
import { getRecurringSplitType } from '@/utils/recurring-edit-form';
import { useQuery } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  StyleSheet,
  TouchableOpacity,
  View,
} from 'react-native';

export default function EditRecurringExpenseScreen() {
  const { colors, recurring, settle } = useThemeColors();
  const { user } = useAuth();
  const currentUserId = user?.id || '';
  const { id } = useLocalSearchParams<{ id: string }>();

  const {
    data: rule,
    isLoading: isRuleLoading,
    isError: isRuleError,
    error: ruleError,
    refetch: refetchRule,
  } = useRecurringExpenseRule(currentUserId, id);

  const recurringMutations = useRecurringExpenseMutations(currentUserId);

  const [lastDueDate, setLastDueDate] = useState<Date | null>(null);
  const [saving, setSaving] = useState(false);
  const saveLockRef = useRef(false);
  const hydratedRuleId = useRef<string | null>(null);

  const ruleParticipantIds = useMemo(
    () => rule?.participants.map(p => p.userId) ?? [],
    [rule?.participants]
  );

  const eligibleQuery = useQuery({
    queryKey: rule?.scopeType === 'group'
      ? queryKeys.expenses.formMembers(rule.groupId ?? '')
      : queryKeys.expenses.formFriends(currentUserId),
    enabled: !!rule && !!currentUserId,
    staleTime: 0,
    queryFn: async () => {
      if (rule?.scopeType === 'group') {
        if (!rule.groupId) throw new Error('This recurring expense is missing its group.');
        const members = await groupService.getMembers(rule.groupId);
        const memberIds = members.map(member => member.userId);
        const memberUsers = await userService.getByIds(memberIds);
        return { memberIds, memberUsers };
      }
      return userService.getUserFriends(currentUserId);
    },
  });
  useRefetchOnFocus({
    enabled: !!rule && !!currentUserId,
    isFetching: eligibleQuery.isFetching,
    isStale: eligibleQuery.isStale,
    refetch: eligibleQuery.refetch,
  });

  const eligibleIds = useMemo(() => {
    const data = eligibleQuery.data;
    if (Array.isArray(data)) return (data as { id: string }[]).map(friend => friend.id);
    return (data as { memberIds: string[] } | undefined)?.memberIds ?? [];
  }, [eligibleQuery.data]);

  // Current participants come first (even ones no longer eligible, so they can be removed), then everyone who could be added.
  const peopleIds = useMemo(
    () => [...new Set([...ruleParticipantIds, currentUserId, ...eligibleIds])],
    [currentUserId, eligibleIds, ruleParticipantIds],
  );
  const defaultParticipantIds = useMemo(
    () => [...new Set([...ruleParticipantIds, currentUserId])],
    [currentUserId, ruleParticipantIds],
  );

  const usersQuery = useQuery({
    queryKey: queryKeys.users.byIds(peopleIds),
    enabled: peopleIds.length > 0,
    queryFn: () => userService.getByIds(peopleIds),
  });

  const people = useMemo<ExpenseParticipant[]>(() => {
    const names = new Map((usersQuery.data ?? []).map(person => [person.id, person.name]));
    return peopleIds.map(userId => ({
      id: userId,
      name: userId === currentUserId ? 'You' : names.get(userId) || 'Friend',
      isCurrentUser: userId === currentUserId,
    }));
  }, [currentUserId, peopleIds, usersQuery.data]);

  const form = useExpenseDetails({ currentUserId, peopleIds, defaultParticipantIds });
  const { hydrate } = form;

  useEffect(() => {
    if (!rule || !currentUserId || hydratedRuleId.current === rule.id) return;
    hydratedRuleId.current = rule.id;
    // The owner always shares the rule; repair a rule that no longer lists them.
    hydrate(ruleToExpenseDetails(rule, currentUserId, { ensureParticipantId: currentUserId }));
    setLastDueDate(rule.lastDueOn ? dateOnlyToLocalDate(rule.lastDueOn) : null);
  }, [currentUserId, hydrate, rule]);

  const { split, total, resolvedSplits } = form;
  const isOwner = rule ? canManageRecurringRule(rule, currentUserId) : false;
  const nextDueLabel = rule?.nextDueOn ? formatRecurringLocalDate(rule.nextDueOn) : undefined;
  const scheduleIssues = rule ? validateRecurringSchedule({
    currentUserId,
    scopeType: rule.scopeType,
    payerId: split.payerId,
    participantIds: split.participantIds,
    eligibleIds,
    firstDueOn: rule.firstDueOn,
    lastDueOn: lastDueDate ? toLocalDateString(lastDueDate) : undefined,
    earliestLastDueOn: rule.nextDueOn,
  }) : [];
  // Eligibility is only known once the eligible people load, so hide participant issues until then.
  const visibleScheduleIssues = eligibleQuery.isSuccess
    ? scheduleIssues
    : scheduleIssues.filter(issue => issue === 'end-too-early');
  const canSave = !!rule && form.issues.length === 0 && scheduleIssues.length === 0 &&
    eligibleQuery.isSuccess && !saving;

  const handleSave = async () => {
    if (!rule || !canSave || !resolvedSplits || saveLockRef.current) return;
    saveLockRef.current = true;
    setSaving(true);

    try {
      const ruleInput: RecurringExpenseRuleInput = {
        scopeType: rule.scopeType,
        groupId: rule.groupId,
        description: form.state.description.trim(),
        amount: total,
        currency: rule.currency,
        paidBy: currentUserId,
        splitMethod: split.method,
        splitType: getRecurringSplitType(split.method),
        cadence: rule.cadence,
        anchorDay: rule.anchorDay,
        timeZone: rule.timeZone,
        firstDueOn: rule.firstDueOn,
        lastDueOn: lastDueDate ? toLocalDateString(lastDueDate) : undefined,
        participants: toRecurringParticipants(split.participantIds, resolvedSplits, split.method),
      };

      const cmdResult = await recurringMutations.edit.mutateAsync({
        ruleId: rule.id,
        rule: ruleInput,
      });

      const firstUnpostedDate = cmdResult.appliesFrom || rule.nextDueOn;
      const formattedAppliesDate = firstUnpostedDate
        ? formatRecurringLocalDate(firstUnpostedDate)
        : 'the next scheduled date';

      Alert.alert(
        'Recurring expense updated',
        `New values will apply to future expenses starting on ${formattedAppliesDate}. Past expenses remain unchanged.`,
        [{ text: 'OK', onPress: () => router.back() }]
      );
    } catch (err) {
      Alert.alert('Could not update recurring expense', getFetchErrorMessage(err));
    } finally {
      saveLockRef.current = false;
      setSaving(false);
    }
  };

  if (isRuleLoading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <NavigationHeader title="Edit recurring expense" onBack={() => router.back()} />
        <View style={styles.loadingContainer}>
          <Skeleton height={60} borderRadius={12} style={{ marginBottom: 16 }} />
          <Skeleton height={80} borderRadius={12} style={{ marginBottom: 16 }} />
          <Skeleton height={120} borderRadius={12} />
        </View>
      </View>
    );
  }

  if (isRuleError || !rule) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <NavigationHeader title="Edit recurring expense" onBack={() => router.back()} />
        <View style={styles.errorContainer}>
          <AsyncErrorState
            message={ruleError ? getFetchErrorMessage(ruleError) : 'Recurring expense not found'}
            onRetry={refetchRule}
          />
        </View>
      </View>
    );
  }

  if (!isOwner) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <NavigationHeader title="Edit recurring expense" onBack={() => router.back()} />
        <View style={styles.errorContainer}>
          <ThemedText style={{ color: colors.text, textAlign: 'center', fontSize: 16 }}>
            Only the creator of this recurring expense can edit future expenses.
          </ThemedText>
        </View>
      </View>
    );
  }

  if (rule.status === 'stopped' || rule.status === 'ended') {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <NavigationHeader title="Recurring expense" onBack={() => router.back()} />
        <View style={styles.errorContainer}>
          <ThemedText style={{ color: colors.text, textAlign: 'center', fontSize: 16 }}>
            This recurring expense has {rule.status === 'ended' ? 'ended' : 'stopped'} and cannot be edited.
          </ThemedText>
          <TouchableOpacity
            accessibilityRole="button"
            accessibilityLabel="Create a new recurring expense from this rule"
            onPress={() => router.replace({ pathname: '/add-expense', params: { prefillRuleId: rule.id } } as never)}
            style={[styles.saveButton, { backgroundColor: colors.tint, marginTop: 16 }]}
          >
            <ThemedText style={[styles.saveButtonText, { color: settle.buttonText }]}>Create a new recurring expense</ThemedText>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  return (
    <View style={[styles.container, { backgroundColor: colors.background }]}>
      <NavigationHeader
        title="Edit recurring expense"
        onBack={() => router.back()}
      />

      <KeyboardAwareScroll
        testID="edit-recurring-scroll"
        contentContainerStyle={styles.scrollContent}
        footerBackgroundColor={colors.background}
        footer={
          <View style={[styles.footerContainer, { backgroundColor: colors.background, borderColor: colors.border }]}>
            <TouchableOpacity
              testID="save-recurring-edit-button"
              accessibilityRole="button"
              accessibilityLabel="Save recurring expense changes"
              accessibilityState={{ disabled: !canSave, busy: saving }}
              disabled={!canSave}
              onPress={handleSave}
              style={[
                styles.saveButton,
                {
                  backgroundColor: canSave ? colors.tint : recurring.secondaryActionBackground,
                },
              ]}
            >
              {saving ? (
                <ActivityIndicator size="small" color={settle.buttonText} />
              ) : (
                <ThemedText style={[styles.saveButtonText, { color: canSave ? settle.buttonText : colors.textSecondary }]}>
                  Save changes
                </ThemedText>
              )}
            </TouchableOpacity>
          </View>
        }
      >
        <View
          style={[
            styles.banner,
            {
              backgroundColor: recurring.noticeBackground,
              borderColor: colors.border,
            },
          ]}
        >
          <ThemedText style={[styles.bannerTitle, { color: colors.text }]}>
            Changes to future expenses only
          </ThemedText>
          <ThemedText style={[styles.bannerText, { color: colors.textSecondary }]}>
            Updated description, amounts, or shares will apply starting on{' '}
            <ThemedText style={{ fontWeight: '700', color: colors.text }}>
              {formatRecurringLocalDate(rule.nextDueOn || '')}
            </ThemedText>
            . Expenses that already posted are not modified.
          </ThemedText>
        </View>

        <ExpenseAmountField
          value={form.state.amount}
          onChangeText={form.setAmount}
          currencySymbol={getCurrencySymbol(rule.currency)}
          testID="edit-recurring-amount"
        />

        <ExpenseDescriptionField
          value={form.state.description}
          onChangeText={form.setDescription}
          placeholder="e.g. WiFi, Rent, Streaming"
          testID="edit-recurring-description"
        />

        <View style={styles.splitSection}>
          {rule.status === 'paused' && rule.pausedReason && (
            <ThemedText style={[styles.note, { color: colors.textSecondary }]}>
              Repair this paused rule by removing people who are no longer eligible or adding a current group member/friend. Resolve the split before saving.
            </ThemedText>
          )}
          {eligibleQuery.isError ? (
            <AsyncErrorState
              variant="compact"
              title="Couldn't load eligible people"
              message="Retry before saving changes."
              onRetry={() => void eligibleQuery.refetch()}
            />
          ) : eligibleQuery.isPending || usersQuery.isPending ? (
            <Skeleton height={64} borderRadius={12} />
          ) : (
            <ExpenseSplitField
              value={split}
              onApply={form.applySplit}
              people={people}
              group={rule.scopeType === 'group'}
              participantPicker
              canEditPayer={false}
              lockedParticipantIds={[currentUserId]}
              currentUserId={currentUserId}
              amount={total}
              currency={rule.currency}
              description={form.state.description}
            />
          )}
        </View>

        <View style={[styles.scheduleCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <RecurringEndDateField
            value={lastDueDate}
            onChange={setLastDueDate}
            minimumDate={rule.nextDueOn ? dateOnlyToLocalDate(rule.nextDueOn) : new Date()}
            buttonTestID="edit-recurring-last-date-button"
            pickerTestID="edit-recurring-last-date-picker"
          />
          {visibleScheduleIssues.map(issue => (
            <RecurringIssueBanner
              key={issue}
              message={getRecurringScheduleIssueMessage(issue, { earliestLastDueLabel: nextDueLabel })}
            />
          ))}
        </View>

        {/* Non-editable schedule parameters summary */}
        <View style={[styles.summaryCard, { backgroundColor: colors.card, borderColor: colors.border }]}>
          <ThemedText style={[styles.summaryTitle, { color: colors.textSecondary }]}>
            Fixed schedule details
          </ThemedText>
          <View style={styles.summaryRow}>
            <ThemedText style={[styles.summaryLabel, { color: colors.textSecondary }]}>Cadence</ThemedText>
            <ThemedText style={[styles.summaryValue, { color: colors.text }]}>
              {formatCadence(rule.cadence)}
            </ThemedText>
          </View>
          <View style={styles.summaryRow}>
            <ThemedText style={[styles.summaryLabel, { color: colors.textSecondary }]}>Time zone</ThemedText>
            <ThemedText style={[styles.summaryValue, { color: colors.text }]}>
              {rule.timeZone}
            </ThemedText>
          </View>
          <View style={styles.summaryRow}>
            <ThemedText style={[styles.summaryLabel, { color: colors.textSecondary }]}>Payer</ThemedText>
            <ThemedText style={[styles.summaryValue, { color: colors.text }]}>You</ThemedText>
          </View>
        </View>
      </KeyboardAwareScroll>
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: 18,
    paddingTop: 12,
    paddingBottom: 160,
  },
  loadingContainer: {
    paddingHorizontal: 20,
    paddingTop: 20,
  },
  errorContainer: {
    flex: 1,
    paddingHorizontal: 20,
    justifyContent: 'center',
  },
  banner: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    gap: 4,
    marginBottom: 22,
  },
  bannerTitle: {
    fontSize: 15,
    lineHeight: 20,
    fontWeight: '700',
  },
  bannerText: {
    fontSize: 13,
    lineHeight: 18,
  },
  splitSection: {
    gap: 8,
    marginBottom: 24,
  },
  note: {
    fontSize: 12,
    lineHeight: 16,
  },
  scheduleCard: {
    padding: 14,
    borderRadius: 16,
    borderWidth: 1,
    gap: 14,
    marginBottom: 16,
  },
  summaryCard: {
    padding: 14,
    borderRadius: 14,
    borderWidth: 1,
    gap: 8,
  },
  summaryTitle: {
    fontSize: 13,
    fontWeight: '600',
    textTransform: 'uppercase',
    letterSpacing: 0.5,
    marginBottom: 4,
  },
  summaryRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
  summaryLabel: {
    fontSize: 14,
  },
  summaryValue: {
    fontSize: 14,
    fontWeight: '600',
  },
  footerContainer: {
    paddingHorizontal: 20,
    paddingVertical: 12,
    borderTopWidth: 1,
  },
  saveButton: {
    height: 50,
    borderRadius: 14,
    justifyContent: 'center',
    alignItems: 'center',
  },
  saveButtonText: {
    fontSize: 16,
    lineHeight: 22,
    fontWeight: '700',
  },
});

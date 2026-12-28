import { SettlementReceipt, type SettlementReceiptProps } from '@/components/settlements/settlement-receipt';
import { SharedModal } from '@/components/ui/shared-modal';
import { ThemedText } from '@/components/themed-text';
import { AsyncErrorState } from '@/components/ui/async-error-state';
import { IconSymbol } from '@/components/ui/icon-symbol';
import { KeyboardAwareScroll } from '@/components/ui/keyboard-aware-scroll';
import { NavigationHeader } from '@/components/ui/screen-header';
import { GenericSkeleton } from '@/components/ui/skeleton';
import { useAuth } from '@/contexts/auth-context-otp';
import { useAnalytics } from '@/contexts/analytics-context';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { usePlatformSafeAreaInsets } from '@/hooks/use-platform-safe-area-insets';
import { getFetchErrorMessage } from '@/lib/fetch-error-message';
import { groupDetailService } from '@/services/group-detail-service';
import { friendDetailModule } from '@/services/friend-detail-module';
import { commitGroupSettlement } from '@/services/group-settlement-commit';
import { groupPairTotalsService } from '@/services/group-pair-totals-service';
import { queryKeys } from '@/services/query-keys';
import { CombinedSettlementError, createPaymentIntentId } from '@/services/settlement-service';
import { trackSettlementCancelled, trackSettlementCreated, trackSettlementCreationFailed, trackSettlementStarted } from '@/lib/analytics/track';
import type { GroupMember, User } from '@/types/database';
import {
  canSubmitGroupSettlement,
  getDefaultGroupSettleMember,
  getGroupSettleAmount,
  isSettleableGroupBalance,
} from '@/utils/group-settle-selection';
import { formatCurrencyInput, normalizeCurrencyInput } from '@/utils/validation';
import { formatCurrency, getCurrencySymbol } from '@/utils/currency';
import { webSafeAreaProps } from '@/utils/web-safe-area';
import { useCurrency } from '@/contexts/currency-context';
import { getGroupSettleRowKey, getGroupSettleRows, type GroupSettleRow } from '@/utils/group-settle-pairs';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  FlatList,
  Keyboard,
  Platform,
  StyleSheet,
  Text,
  TextInput,
  TouchableOpacity,
  TouchableWithoutFeedback,
  View,
} from 'react-native';

type SettleRow = GroupSettleRow<GroupMember & { user?: User }>;

interface SettleMemberRowProps {
  item: SettleRow;
  isSelected: boolean;
  onSelect: (item: SettleRow) => void;
}

function areSettleMemberRowEqual(prev: SettleMemberRowProps, next: SettleMemberRowProps): boolean {
  return (
    prev.onSelect === next.onSelect &&
    prev.isSelected === next.isSelected &&
    prev.item.key === next.item.key &&
    prev.item.balance === next.item.balance &&
    prev.item.member.user?.name === next.item.member.user?.name
  );
}

const SettleMemberRow = memo(function SettleMemberRow({ item, isSelected, onSelect }: SettleMemberRowProps) {
  const { colors, settle } = useThemeColors();
  const { balance, currency } = item;
  const name = item.member.user?.name;
  const amountText = formatCurrency(Math.abs(balance), currency);
  const owesYou = balance < 0;
  const directionText = owesYou ? `Owes you ${amountText}` : `You owe ${amountText}`;
  const isSettleable = isSettleableGroupBalance(balance);

  return (
    <TouchableOpacity
      accessible={true}
      accessibilityRole="radio"
      accessibilityLabel={`Select ${name || 'member'} to settle ${amountText}`}
      accessibilityHint={isSettleable ? directionText : undefined}
      accessibilityState={{ selected: isSelected, disabled: !isSettleable }}
      onPress={() => onSelect(item)}
      disabled={!isSettleable}
      style={[
        styles.memberCard,
        {
          backgroundColor: isSelected ? settle.selectedCardBackground : settle.cardBackground,
          borderColor: isSelected ? settle.selectedCardBorder : settle.cardBorder,
        },
        !isSettleable && styles.memberCardDisabled,
      ]}>
      <View style={styles.memberContent}>
        <View style={styles.memberLeft}>
          <View
            style={[
              styles.avatar,
              {
                backgroundColor: isSelected
                  ? settle.avatarSelectedBackground
                  : settle.avatarUnselectedBackground,
              },
            ]}>
            <Text style={[styles.avatarText, { color: isSelected ? settle.avatarText : colors.text }]}>
              {name?.charAt(0).toUpperCase() || 'U'}
            </Text>
          </View>
          <View style={styles.memberInfo}>
            <Text style={[styles.memberName, { color: isSelected ? settle.accentText : colors.text }]}>
              {name || 'Unknown'}
            </Text>
            {balance !== 0 && (
              <Text
                style={[
                  styles.balanceText,
                  {
                    color: owesYou ? settle.positiveText : settle.negativeText,
                  },
                ]}>
                {directionText}
              </Text>
            )}
          </View>
        </View>
        <View
          style={[
            styles.radioCircle,
            { borderColor: isSelected ? settle.accentText : settle.unselectedBorder },
          ]}
        >
          {isSelected ? <View style={[styles.radioDot, { backgroundColor: settle.accentText }]} /> : null}
        </View>
      </View>
    </TouchableOpacity>
  );
}, areSettleMemberRowEqual);

export default function GroupSettleScreen() {
  const { id, memberId, currency: requestedCurrency } = useLocalSearchParams<{ id: string; memberId?: string; currency?: string }>();
  const insets = usePlatformSafeAreaInsets();
  const { user } = useAuth();
  const { service: analytics } = useAnalytics();
  const { colors, settle, isDark } = useThemeColors();
  const currentUserId = user?.id || '';
  const queryClient = useQueryClient();

  const [selectedKey, setSelectedKey] = useState<string | null>(
    memberId && requestedCurrency ? getGroupSettleRowKey(memberId, requestedCurrency) : null,
  );
  // `null` until the user picks a balance or edits the amount, so it follows
  // the freshest balance of the selected row until then.
  const [amountInput, setAmountInput] = useState<string | null>(null);
  const [settling, setSettling] = useState(false);
  const [successReceipt, setSuccessReceipt] = useState<SettlementReceiptProps | null>(null);
  const { currency: preferredCurrency } = useCurrency();
  // One payment intent per submission chain so
  // retried taps return the original operation receipt (`reused: true`) instead
  // of recording a duplicate group payment. Cleared only after success.
  const paymentIntentIdRef = useRef<string | null>(null);
  const settlingRef = useRef(false);

  // Same cache entries as the Group screen, so arriving from it is instant and
  // every settlement invalidation path already refreshes this screen.
  const groupDetailQuery = useQuery({
    queryKey: queryKeys.groups.detail(currentUserId, id),
    enabled: !!currentUserId && !!id,
    staleTime: 0,
    queryFn: () => groupDetailService.getDetail(currentUserId, id),
  });
  const pairTotalsQuery = useQuery({
    queryKey: queryKeys.groups.pairTotals(currentUserId, id),
    enabled: !!currentUserId && !!id,
    staleTime: 0,
    queryFn: () => groupPairTotalsService.getByGroup(id),
  });
  const groupDetail = groupDetailQuery.data;
  const pairTotals = pairTotalsQuery.data;
  const group = groupDetail?.group ?? null;

  // Row balances are bilateral with the viewer (what the pair owes each
  // other) from the server pair totals, never global group nets.
  // One row per currency, so each balance is paid in the currency it is owed in.
  const rows = useMemo<SettleRow[]>(() => {
    if (!groupDetail || !pairTotals) return [];
    return getGroupSettleRows({
      members: groupDetail.members,
      pairTotals,
      viewerUserId: currentUserId,
      preferredCurrency,
    });
  }, [currentUserId, groupDetail, pairTotals, preferredCurrency]);

  const selectedRow = useMemo(
    () => (selectedKey === null
      ? getDefaultGroupSettleMember(rows)
      : rows.find(row => row.key === selectedKey) ?? null),
    [rows, selectedKey],
  );
  const selectedName = selectedRow?.member.user?.name;
  const currency = selectedRow?.currency ?? preferredCurrency;
  const currencySymbol = getCurrencySymbol(currency);
  const amount = amountInput ?? (selectedRow ? getGroupSettleAmount(selectedRow.balance) : '');

  const hasData = !!groupDetail && !!pairTotals;
  const loading = !hasData && (groupDetailQuery.isPending || pairTotalsQuery.isPending);
  const queryError = groupDetailQuery.error ?? pairTotalsQuery.error;
  const loadError = hasData
    ? null
    : queryError
      ? getFetchErrorMessage(queryError)
      : groupDetail === null
        ? 'This group is no longer available.'
        : null;

  const reload = useCallback(() => {
    setSelectedKey(null);
    setAmountInput(null);
    void groupDetailQuery.refetch();
    void pairTotalsQuery.refetch();
  }, [groupDetailQuery, pairTotalsQuery]);

  const memberCount = groupDetail?.members.length ?? 0;
  const analyticsContext = useMemo(
    () => ({ groupId: id, memberCount }),
    [id, memberCount],
  );

  // One `settlement started` per form attempt (mount) once the actionable
  // form is available. No raw group ID leaves the device.
  const settlementStartedRef = useRef(false);
  useEffect(() => {
    if (!hasData || settlementStartedRef.current) return;
    settlementStartedRef.current = true;
    trackSettlementStarted(analytics, analyticsContext);
  }, [analytics, analyticsContext, hasData]);

  const handleSelectRow = useCallback((row: SettleRow) => {
    setSelectedKey(row.key);
    setAmountInput(getGroupSettleAmount(row.balance));
  }, []);

  const handleAmountChange = useCallback((text: string) => {
    setAmountInput(normalizeCurrencyInput(text));
  }, []);

  const handleAmountBlur = useCallback(() => {
    setAmountInput(formatCurrencyInput(amount));
  }, [amount]);

  const handleQuickPercent = useCallback((percent: number) => {
    if (!selectedRow) return;
    setAmountInput((Math.abs(selectedRow.balance) * percent).toFixed(2));
  }, [selectedRow]);

  const handleSettle = async () => {
    // Pending double-taps share one submission: the button disables via
    // canSubmitGroupSettlement, and this ref guard covers the state-update gap.
    if (settlingRef.current) return;
    if (!selectedRow) {
      Alert.alert('Error', 'Please select a member to settle with');
      return;
    }

    if (!amount.trim()) {
      Alert.alert('Error', 'Please enter an amount');
      return;
    }

    const amountNum = parseFloat(amount);
    if (isNaN(amountNum) || amountNum <= 0) {
      Alert.alert('Error', 'Please enter a valid amount');
      return;
    }

    const amountCents = Math.round(amountNum * 100);
    const maxCents = Math.round(Math.abs(selectedRow.balance) * 100);
    if (amountCents > maxCents) {
      Alert.alert('Error', 'Settlement amount cannot exceed the outstanding balance.');
      return;
    }
    if (!user) {
      Alert.alert('Error', 'Please sign in again to record a settlement.');
      return;
    }

    const memberUserId = selectedRow.member.userId;
    const isReceiving = selectedRow.balance < 0;
    const fromUserId = isReceiving ? memberUserId : currentUserId;
    const toUserId = isReceiving ? currentUserId : memberUserId;

    const paymentIntentId = paymentIntentIdRef.current ?? createPaymentIntentId();
    paymentIntentIdRef.current = paymentIntentId;

    try {
      settlingRef.current = true;
      setSettling(true);

      // The group-mode commit still validates the full relationship balance,
      // so load it through the authorized Friend read. Never guess it from a
      // group-local row or an unrelated balance.
      const friendDetail = await friendDetailModule.getDetail(currentUserId, memberUserId);
      const expectedBalance = friendDetail?.relationship.totalsByCurrency
        .find(total => total.currency === currency)?.amount;
      if (friendDetail === null || expectedBalance === undefined || !Number.isFinite(expectedBalance)) {
        Alert.alert('Balance changed', 'Refresh and try again.', [
          { text: 'Refresh', onPress: reload },
          { text: 'Cancel', style: 'cancel' },
        ]);
        return;
      }

      const receipt = await commitGroupSettlement({
        paymentIntentId,
        friendId: memberUserId,
        groupId: id,
        amount: amountNum,
        currency,
        date: Date.now(),
        expectedBalance,
        fromUserId,
        toUserId,
        currentUserId,
        friend: {
          id: memberUserId,
          name: selectedName ?? 'Friend',
          isActive: true,
          createdAt: Date.now(),
        },
        currentUser: { id: currentUserId, name: user.name, isActive: true, createdAt: Date.now() },
        queryClient,
      });

      paymentIntentIdRef.current = null;
      trackSettlementCreated(analytics, {
        ...analyticsContext,
        currency,
      });
      if (!receipt.reused && (receipt.cancellations?.length ?? 0) > 0) {
        trackSettlementCancelled(analytics, {
          ...analyticsContext,
          currency: receipt.currency ?? currency,
        });
      }
      setSuccessReceipt({
        amount: receipt.totalAmount,
        currency: receipt.currency,
        friendName: selectedName ?? 'Friend',
        paidByYou: selectedRow.balance > 0,
        remainingAmount: Math.max(0, Math.abs(selectedRow.balance) - receipt.totalAmount),
        scopeName: group?.name,
        otherOutstanding: rows
          .filter(row => row.member.userId === memberUserId)
          .map(row => ({ currency: row.currency, amount: -row.balance })),
        reused: receipt.reused,
      });
    } catch (error) {
      trackSettlementCreationFailed(analytics, {
        ...analyticsContext,
        currency,
        error,
      });
      console.error('Error settling up:', error);
      if (error instanceof CombinedSettlementError && error.code === 'stale_balance') {
        Alert.alert('Balance changed', 'Refresh and try again.', [
          { text: 'Refresh', onPress: reload },
          { text: 'Cancel', style: 'cancel' },
        ]);
        return;
      }
      if (error instanceof CombinedSettlementError && error.code === 'unauthorized') {
        Alert.alert('Settlement unavailable', error.message);
        return;
      }
      if (error instanceof CombinedSettlementError && error.code === 'conflict') {
        Alert.alert('Already submitted', 'This payment was already submitted with different details. Refresh to see it.');
        return;
      }
      if (error instanceof CombinedSettlementError) {
        Alert.alert('Invalid settlement', error.message);
        return;
      }
      Alert.alert('Error', 'Failed to record settlement');
    } finally {
      settlingRef.current = false;
      setSettling(false);
    }
  };

  const renderMember = useCallback(
    ({ item }: { item: SettleRow }) => (
      <SettleMemberRow
        item={item}
        isSelected={selectedRow?.key === item.key}
        onSelect={handleSelectRow}
      />
    ),
    [handleSelectRow, selectedRow?.key]
  );

  const canSubmitSettlement = canSubmitGroupSettlement(selectedRow, amount, settling) && successReceipt === null;

  if (loading) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <NavigationHeader title="SETTLE UP" onBack={() => router.back()} />
        <View style={{ padding: 20 }}>
          <GenericSkeleton />
        </View>
      </View>
    );
  }

  if (loadError) {
    return (
      <View style={[styles.container, { backgroundColor: colors.background }]}>
        <NavigationHeader title="SETTLE UP" onBack={() => router.back()} />
        <AsyncErrorState
          message={loadError}
          onRetry={reload}
          title="Couldn't load group"
        />
      </View>
    );
  }

  return (
    <TouchableWithoutFeedback onPress={Keyboard.dismiss} accessible={false}>
      <View style={[styles.container, { backgroundColor: settle.background }]}>
        <NavigationHeader title="SETTLE UP" onBack={() => router.back()} />

        <KeyboardAwareScroll
          contentContainerStyle={styles.memberScrollContent}>
          <View
            style={[
              styles.groupCard,
              {
                backgroundColor: settle.cardBackground,
                borderColor: settle.cardBorder,
                shadowOpacity: isDark ? 0.32 : 0.12,
              },
            ]}
          >
            <ThemedText style={[styles.groupEyebrow, { color: settle.textSecondary }]}>Group</ThemedText>
            <ThemedText numberOfLines={2} style={[styles.groupName, { color: settle.textPrimary }]}>{group?.name}</ThemedText>
          </View>

          <View style={styles.membersSection}>
            <ThemedText style={[styles.sectionLabel, { color: settle.textSecondary }]}>Choose someone to settle with</ThemedText>
            <FlatList
              data={rows}
              renderItem={renderMember}
              keyExtractor={(item) => item.key}
              contentContainerStyle={styles.membersList}
              showsVerticalScrollIndicator={false}
              scrollEnabled={false}
              ListEmptyComponent={
                <View style={[styles.emptyState, { backgroundColor: settle.cardBackground, borderColor: settle.cardBorder }]}>
                  <IconSymbol size={40} name="person.2.slash" color={settle.textSecondary} />
                  <ThemedText style={[styles.emptyText, { color: settle.textSecondary }]}>No other members in this group</ThemedText>
                </View>
              }
            />
          </View>

          <View style={styles.amountForm}>
            <ThemedText style={[styles.sectionLabel, { color: settle.textSecondary }]}>Amount to settle</ThemedText>
            <View style={[styles.amountSection, { backgroundColor: settle.heroBackground, borderColor: settle.heroBorder }]}>
              <View style={styles.amountInputRow}>
                <Text style={[styles.currencySymbol, { color: settle.accentText }]}>{currencySymbol}</Text>
                <TextInput
                  style={[styles.amountInput, { color: settle.accentText }]}
                  value={amount}
                  onChangeText={handleAmountChange}
                  onBlur={handleAmountBlur}
                  placeholder="0.00"
                  placeholderTextColor={settle.textSecondary}
                  keyboardType="decimal-pad"
                  returnKeyType="done"
                  selectTextOnFocus
                  accessibilityLabel={`Group settlement amount in ${currencySymbol}`}
                  accessibilityHint={selectedRow ? `Enter up to ${formatCurrency(Math.abs(selectedRow.balance), currency)}` : undefined}
                  testID="group-settle-amount-input"
                  maxFontSizeMultiplier={1.4}
                  onSubmitEditing={() => Keyboard.dismiss()}
                />
              </View>
            </View>

            <View style={styles.quickSelectRow}>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Settle half the group balance"
                disabled={!selectedRow}
                onPress={() => handleQuickPercent(0.5)}
                style={[styles.quickSelectButton, { backgroundColor: settle.pillBackground, opacity: selectedRow ? 1 : 0.45 }]}
              >
                <Text style={[styles.quickSelectText, { color: settle.textPrimary }]}>50%</Text>
              </TouchableOpacity>
              <TouchableOpacity
                accessibilityRole="button"
                accessibilityLabel="Settle the full group balance"
                disabled={!selectedRow}
                onPress={() => handleQuickPercent(1)}
                style={[styles.quickSelectButton, { backgroundColor: settle.pillBackground, opacity: selectedRow ? 1 : 0.45 }]}
              >
                <Text style={[styles.quickSelectText, { color: settle.textPrimary }]}>Full Balance</Text>
              </TouchableOpacity>
            </View>
          </View>

          {selectedRow ? (
            <ThemedText style={[styles.helperText, { color: settle.textSecondary }]}>
              This records that {selectedRow.balance < 0 ? `${selectedName ?? 'this member'} paid you` : `you paid ${selectedName ?? 'this member'}`}{' '}
              <Text style={[styles.helperAmount, { color: settle.textPrimary }]}>{formatCurrency(Number.parseFloat(amount) || 0, currency)}</Text> in {group?.name}.
            </ThemedText>
          ) : null}

          <View
            {...webSafeAreaProps('group-settlement-actions')}
            style={[styles.bottomActionsContainer, Platform.OS === 'web' ? undefined : { paddingBottom: Math.max(insets.bottom, 16) }]}
          >
            <TouchableOpacity accessibilityRole="button" accessibilityLabel="Cancel settlement" onPress={() => router.back()} style={styles.cancelButton}>
              <Text style={[styles.cancelButtonText, { color: settle.textSecondary }]}>Cancel</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleSettle}
              disabled={!canSubmitSettlement}
              accessibilityRole="button"
              accessibilityLabel="Record settlement"
              accessibilityState={{ disabled: !canSubmitSettlement }}
              testID="group-record-settlement-button"
              style={[
                styles.settleButton,
                {
                  backgroundColor: canSubmitSettlement
                    ? settle.buttonBackground
                    : (isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.06)'),
                },
              ]}>
              {settling ? (
                <ActivityIndicator size="small" color={settle.buttonText} />
              ) : (
                <Text
                  style={[
                    styles.settleButtonText,
                    {
                      color: canSubmitSettlement ? settle.buttonText : settle.textSecondary,
                    },
                  ]}>
                  Record Settlement
                </Text>
              )}
            </TouchableOpacity>
          </View>
        </KeyboardAwareScroll>
        <SharedModal visible={successReceipt !== null} onClose={() => router.back()} title="Settlement recorded" subtitle="Your group payment has been recorded." icon="banknote">
          {successReceipt ? <SettlementReceipt {...successReceipt} /> : null}
          <TouchableOpacity testID="group-settlement-done-button" accessibilityRole="button" accessibilityLabel="Done" onPress={() => router.back()} style={[styles.settleButton, { backgroundColor: settle.buttonBackground }]}>
            <Text style={[styles.settleButtonText, { color: settle.buttonText }]}>Done</Text>
          </TouchableOpacity>
        </SharedModal>
      </View>
    </TouchableWithoutFeedback>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  memberScrollContent: {
    paddingHorizontal: 20,
    paddingTop: 12,
    paddingBottom: 16,
    gap: 16,
    maxWidth: 600,
    width: '100%',
    alignSelf: 'center',
  },
  groupCard: {
    padding: 16,
    borderRadius: 20,
    borderWidth: 1,
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 6 },
    shadowRadius: 16,
    elevation: 1,
  },
  groupEyebrow: {
    fontSize: 12,
    fontWeight: '500',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginBottom: 4,
  },
  groupName: {
    fontSize: 20,
    fontWeight: '700',
    lineHeight: 27,
  },
  amountForm: { gap: 10 },
  amountSection: {
    alignItems: 'center',
    justifyContent: 'center',
    borderRadius: 20,
    minHeight: 104,
    paddingHorizontal: 20,
    borderWidth: 1,
  },
  amountInputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    width: '100%',
  },
  currencySymbol: {
    fontSize: 22,
    fontWeight: '700',
  },
  amountInput: {
    fontSize: 40,
    fontWeight: '800',
    fontVariant: ['tabular-nums'],
    width: '72%',
    maxWidth: 260,
    flexShrink: 1,
    padding: 0,
    margin: 0,
    textAlignVertical: 'center',
    textAlign: 'left',
  },
  membersSection: {
    gap: 10,
  },
  sectionLabel: {
    fontSize: 12,
    fontWeight: '500',
    textTransform: 'uppercase',
    letterSpacing: 1,
    marginLeft: 4,
  },
  membersList: {
    gap: 8,
  },
  memberCard: {
    borderWidth: 1,
    borderRadius: 16,
    minHeight: 72,
    justifyContent: 'center',
  },
  memberCardDisabled: {
    opacity: 0.55,
  },
  memberContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    paddingHorizontal: 14,
    paddingVertical: 12,
  },
  memberLeft: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    flex: 1,
  },
  avatar: {
    width: 44,
    height: 44,
    borderRadius: 22,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#000000',
    shadowOffset: { width: 0, height: 1 },
    shadowOpacity: 0.05,
    shadowRadius: 2,
    elevation: 1,
  },
  avatarText: {
    fontSize: 20,
    fontWeight: '600',
  },
  memberInfo: {
    flex: 1,
  },
  memberName: {
    fontSize: 16,
    fontWeight: '600',
    marginBottom: 2,
  },
  balanceText: {
    fontSize: 13,
    fontWeight: '500',
  },
  radioDot: {
    width: 12,
    height: 12,
    borderRadius: 6,
  },
  radioCircle: {
    width: 24,
    height: 24,
    borderRadius: 12,
    borderWidth: 1.5,
    alignItems: 'center',
    justifyContent: 'center',
  },
  emptyState: {
    alignItems: 'center',
    justifyContent: 'center',
    minHeight: 120,
    borderRadius: 16,
    borderWidth: 1,
    padding: 20,
  },
  emptyText: {
    fontSize: 14,
    marginTop: 12,
  },
  bottomActionsContainer: {
    gap: 4,
    alignItems: 'center',
  },
  cancelButton: {
    minHeight: 44,
    justifyContent: 'center',
    paddingHorizontal: 16,
  },
  cancelButtonText: {
    fontSize: 15,
    fontWeight: '600',
  },
  settleButton: {
    width: '100%',
    minHeight: 52,
    borderRadius: 12,
    alignItems: 'center',
    justifyContent: 'center',
    shadowColor: '#003527',
    shadowOffset: { width: 0, height: 8 },
    shadowOpacity: 0.15,
    shadowRadius: 16,
    elevation: 1,
  },
  settleButtonText: {
    fontSize: 16,
    fontWeight: '600',
  },
  quickSelectRow: { flexDirection: 'row', gap: 10 },
  quickSelectButton: { flex: 1, minHeight: 44, borderRadius: 12, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 12 },
  quickSelectText: { fontSize: 15, fontWeight: '600' },
  helperText: { fontSize: 14, lineHeight: 20, textAlign: 'center', paddingHorizontal: 8 },
  helperAmount: { fontWeight: '700' },
});

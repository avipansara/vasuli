import type { AnalyticsService } from '@/services/analytics-service';
import {
  bucketGroupSize,
  normalizeCurrencyCode,
  type AnalyticsEventName,
  type ExpenseFailureCategory,
  type InviteType,
} from '@/lib/analytics/events';

/**
 * Small tracking helpers shared by screens. Every helper is best-effort:
 * failures are invisible to product operations and no caller awaits them in
 * a critical path.
 */

async function groupProps(
  service: AnalyticsService,
  groupId?: string | null,
  memberCount?: number | null,
): Promise<{ group_key?: string; group_size_bucket?: '2' | '3-5' | '6-10' | '11+' }> {
  const props: { group_key?: string; group_size_bucket?: '2' | '3-5' | '6-10' | '11+' } = {};
  if (groupId) {
    const key = await service.groupKey(groupId);
    if (key) props.group_key = key;
  }
  const bucket = bucketGroupSize(memberCount ?? undefined);
  if (bucket) props.group_size_bucket = bucket;
  return props;
}

function fire(promise: Promise<unknown>): void {
  promise.catch(() => undefined);
}

export function trackGroupCreated(
  service: AnalyticsService,
  params: { groupId: string; memberCount?: number | null },
): void {
  fire(
    (async () => {
      await service.track('group created', await groupProps(service, params.groupId, params.memberCount));
    })(),
  );
}

export function trackInviteSent(service: AnalyticsService, inviteType: InviteType): void {
  fire(service.track('invite sent', { invite_type: inviteType }));
}

export function trackInviteAccepted(service: AnalyticsService, inviteType: InviteType): void {
  fire(service.track('invite accepted', { invite_type: inviteType }));
}

export function trackExpenseStarted(
  service: AnalyticsService,
  params: {
    groupId?: string | null;
    memberCount?: number | null;
  } = {},
): void {
  fire(
    (async () => {
      await service.track('expense started', {
        ...(await groupProps(service, params.groupId, params.memberCount)),
        expense_input_method: 'manual',
      });
    })(),
  );
}

type ScopeParams = { groupId?: string | null; memberCount?: number | null };
type CurrencyScopeParams = ScopeParams & { currency?: string | null };

async function trackScoped(
  service: AnalyticsService,
  event: AnalyticsEventName,
  params: CurrencyScopeParams,
  extra: Record<string, unknown> = {},
): Promise<void> {
  const currency_code = normalizeCurrencyCode(params.currency);
  await service.track(event, {
    ...(await groupProps(service, params.groupId, params.memberCount)),
    ...(currency_code ? { currency_code } : {}),
    ...extra,
  });
}

async function failureCategory(error: unknown): Promise<ExpenseFailureCategory> {
  const { categorizeExpenseFailure } = await import('@/services/analytics-service');
  return categorizeExpenseFailure(error);
}

export function trackExpenseCreated(service: AnalyticsService, params: CurrencyScopeParams = {}): void {
  fire(trackScoped(service, 'expense created', params, { expense_input_method: 'manual' }));
}

export function trackExpenseCreationFailed(
  service: AnalyticsService,
  params: ScopeParams & { error?: unknown } = {},
): void {
  fire(
    (async () => {
      const failure_category = await failureCategory(params.error);
      await trackScoped(service, 'expense creation failed', params, {
        expense_input_method: 'manual',
        failure_category,
      });
    })(),
  );
}

export function trackExpenseUpdated(service: AnalyticsService, params: CurrencyScopeParams = {}): void {
  fire(trackScoped(service, 'expense updated', params, { expense_input_method: 'manual' }));
}

export function trackExpenseDeleted(service: AnalyticsService, params: CurrencyScopeParams = {}): void {
  fire(trackScoped(service, 'expense deleted', params));
}

export function trackSettlementStarted(service: AnalyticsService, params: CurrencyScopeParams = {}): void {
  fire(trackScoped(service, 'settlement started', params));
}

export function trackSettlementCreated(service: AnalyticsService, params: CurrencyScopeParams = {}): void {
  fire(trackScoped(service, 'settlement created', params));
}

export function trackSettlementCreationFailed(
  service: AnalyticsService,
  params: CurrencyScopeParams & { error?: unknown } = {},
): void {
  fire(
    (async () => {
      const failure_category = await failureCategory(params.error);
      await trackScoped(service, 'settlement creation failed', params, { failure_category });
    })(),
  );
}

export function trackSettlementReversed(service: AnalyticsService, params: CurrencyScopeParams = {}): void {
  fire(trackScoped(service, 'settlement reversed', params));
}

export function trackSettlementCancelled(service: AnalyticsService, params: CurrencyScopeParams = {}): void {
  fire(trackScoped(service, 'settlement cancelled', params));
}

export function trackGroupViewed(
  service: AnalyticsService,
  params: { groupId: string; memberCount?: number | null },
): void {
  fire(
    (async () => {
      await service.track('group viewed', await groupProps(service, params.groupId, params.memberCount));
    })(),
  );
}

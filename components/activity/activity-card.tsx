import { ActivityRowCard, type ActivityRowBadge, type ActivityRowIcon } from '@/components/activity/activity-row-card';
import { useCurrency } from '@/contexts/currency-context';
import { getActivityHref } from '@/lib/activity-link';
import type { Activity as DbActivity } from '@/types/database';
import { buildActivityCardView, type ActivityCardView } from '@/utils/activity-card-view';
import type { PersonLabels } from '@/utils/person-labels';
import { router } from 'expo-router';
import { memo, useMemo } from 'react';

interface ActivityCardProps {
  activity: DbActivity;
  currentUserId?: string;
  deletedExpenseTargetIds?: ReadonlySet<string>;
  /** Names that tell people with the same first name apart. */
  people?: PersonLabels;
}

function areActivityCardPropsEqual(prev: ActivityCardProps, next: ActivityCardProps): boolean {
  const a = prev.activity;
  const b = next.activity;
  return (
    a.id === b.id &&
    a.type === b.type &&
    a.description === b.description &&
    a.amount === b.amount &&
    a.createdAt === b.createdAt &&
    a.groupName === b.groupName &&
    a.userId === b.userId &&
    a.userName === b.userName &&
    a.metadata === b.metadata &&
    a.expenseDetails === b.expenseDetails &&
    prev.currentUserId === next.currentUserId &&
    prev.deletedExpenseTargetIds === next.deletedExpenseTargetIds &&
    prev.people === next.people
  );
}

function getIcon(view: ActivityCardView): ActivityRowIcon {
  if (view.status === 'deleted') return { kind: 'deleted' };
  if (view.kind === 'settlement') return { kind: 'settlement' };
  if (view.kind === 'group') return { kind: 'group' };
  return { kind: 'category', category: view.category, automatic: view.isAutomatic };
}

function getBadges(view: ActivityCardView): ActivityRowBadge[] {
  // "Updated by…" and "Deleted by…" are already the meta line, so only "Auto" needs a tag.
  return view.isAutomatic ? ['auto'] : [];
}

function ActivityCardInner({ activity, currentUserId, deletedExpenseTargetIds, people }: ActivityCardProps) {
  const { formatCurrency } = useCurrency();
  const view = useMemo(
    () => buildActivityCardView(activity, { currentUserId, formatCurrency, people }),
    [activity, currentUserId, formatCurrency, people],
  );
  const href = getActivityHref(activity, currentUserId, deletedExpenseTargetIds);

  return (
    <ActivityRowCard
      icon={getIcon(view)}
      title={view.title}
      headline={view.headline}
      badges={getBadges(view)}
      meta={view.meta}
      context={view.context}
      timeLabel={view.timeLabel}
      hasReceipt={view.hasReceipt}
      hasNotes={view.hasNotes}
      money={view.money}
      dimmed={view.status === 'deleted'}
      onPress={href ? () => router.push(href) : undefined}
      accessibilityLabel={view.accessibilityLabel}
      accessibilityHint={href ? 'Opens the related activity details' : undefined}
    />
  );
}

export const ActivityCard = memo(ActivityCardInner, areActivityCardPropsEqual);

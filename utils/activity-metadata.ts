import type { ExpenseActivityChange } from '@/types/database';

export type ActivityMetadata = {
  participantIds?: string[];
  recurring?: unknown;
  changes?: ExpenseActivityChange[];
};

/**
 * Reads Activity metadata as returned by the feed (`metadata::text`).
 * Older client writes stored the JSON as a jsonb string, so the text can be
 * JSON-encoded twice; both shapes read the same.
 */
export function parseActivityMetadata(raw: unknown): ActivityMetadata {
  let value = raw;
  for (let depth = 0; depth < 2 && typeof value === 'string'; depth += 1) {
    try {
      value = JSON.parse(value);
    } catch {
      return {};
    }
  }
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const record = value as Record<string, unknown>;
  return {
    participantIds: Array.isArray(record.participantIds)
      ? record.participantIds.filter((id): id is string => typeof id === 'string')
      : undefined,
    recurring: record.recurring,
    changes: parseActivityChanges(record.changes),
  };
}

/** The valid entries of a stored change list, or undefined when there is no list. */
export function parseActivityChanges(value: unknown): ExpenseActivityChange[] | undefined {
  return Array.isArray(value) ? value.filter(isExpenseActivityChange) : undefined;
}

function isExpenseActivityChange(value: unknown): value is ExpenseActivityChange {
  if (!value || typeof value !== 'object') return false;
  const change = value as Record<string, unknown>;
  switch (change.field) {
    case 'amount':
      return typeof change.from === 'number' && typeof change.to === 'number';
    case 'description':
      return typeof change.from === 'string' && typeof change.to === 'string';
    case 'payer':
    case 'date':
    case 'split':
      return true;
    default:
      return false;
  }
}

type EditedExpense = { description: string; amount: number; paidBy: string; date?: number; effectiveDate?: string };

/** Lists what an expense edit changed, in the order the Activity card shows them. */
export function getExpenseActivityChanges(
  original: EditedExpense,
  changes: Pick<EditedExpense, 'description' | 'amount' | 'paidBy'> & Partial<Pick<EditedExpense, 'date' | 'effectiveDate'>>,
  splitsChanged: boolean,
): ExpenseActivityChange[] {
  const result: ExpenseActivityChange[] = [];
  if (Math.round(original.amount * 100) !== Math.round(changes.amount * 100)) {
    result.push({ field: 'amount', from: original.amount, to: changes.amount });
  }
  if (original.description.trim() !== changes.description.trim()) {
    result.push({ field: 'description', from: original.description, to: changes.description });
  }
  if (original.paidBy !== changes.paidBy) result.push({ field: 'payer' });
  const dateChanged = (changes.date !== undefined && changes.date !== original.date)
    || (changes.effectiveDate !== undefined && changes.effectiveDate !== original.effectiveDate);
  if (dateChanged) result.push({ field: 'date' });
  if (splitsChanged) result.push({ field: 'split' });
  return result;
}

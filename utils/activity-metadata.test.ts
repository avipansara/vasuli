import { describe, expect, it } from 'vitest';
import { getExpenseActivityChanges, parseActivityMetadata } from '@/utils/activity-metadata';

describe('parseActivityMetadata', () => {
  it('reads metadata stored as a jsonb object', () => {
    expect(parseActivityMetadata('{"participantIds":["a","b"],"recurring":{"ruleId":"r"}}')).toEqual({
      participantIds: ['a', 'b'],
      recurring: { ruleId: 'r' },
      changes: undefined,
    });
  });

  it('reads older metadata that was stored as a JSON-encoded string', () => {
    const legacy = JSON.stringify(JSON.stringify({ participantIds: ['a'] }));
    expect(parseActivityMetadata(legacy).participantIds).toEqual(['a']);
  });

  it('keeps only well-formed change entries', () => {
    const metadata = parseActivityMetadata(JSON.stringify({
      changes: [
        { field: 'amount', from: 42, to: 48 },
        { field: 'amount', from: '42', to: 48 },
        { field: 'split' },
        { field: 'unknown' },
        null,
      ],
    }));
    expect(metadata.changes).toEqual([{ field: 'amount', from: 42, to: 48 }, { field: 'split' }]);
  });

  it('returns empty metadata for missing or malformed values', () => {
    expect(parseActivityMetadata(undefined)).toEqual({});
    expect(parseActivityMetadata('not json')).toEqual({});
    expect(parseActivityMetadata('[1,2]')).toEqual({});
  });
});

describe('getExpenseActivityChanges', () => {
  const original = { description: 'Groceries', amount: 42, paidBy: 'u1', date: 1000 };

  it('lists each edited field in card order', () => {
    expect(getExpenseActivityChanges(
      original,
      { description: 'Weekly groceries', amount: 48, paidBy: 'u2', date: 2000 },
      true,
    )).toEqual([
      { field: 'amount', from: 42, to: 48 },
      { field: 'description', from: 'Groceries', to: 'Weekly groceries' },
      { field: 'payer' },
      { field: 'date' },
      { field: 'split' },
    ]);
  });

  it('ignores sub-cent amount noise and whitespace-only renames', () => {
    expect(getExpenseActivityChanges(original, { description: ' Groceries ', amount: 42.001, paidBy: 'u1' }, false))
      .toEqual([]);
  });

  it('records an effective date change for recurring occurrences', () => {
    expect(getExpenseActivityChanges(
      { ...original, effectiveDate: '2026-12-01' },
      { description: 'Groceries', amount: 42, paidBy: 'u1', effectiveDate: '2026-12-02' },
      false,
    )).toEqual([{ field: 'date' }]);
  });
});

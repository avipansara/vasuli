import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { getExpenseDeletionInvalidationKeys } from '@/services/expense-deletion-invalidation';
import { getExpenseImpactKeys, type QueryKey } from '@/services/expense-impact-invalidation';
import { queryKeys } from '@/services/query-keys';

/**
 * Every queryKeys entry must be classified here. Adding a key without
 * classifying it fails, so each new cache is checked against the expense
 * add/edit/delete invalidation lists instead of relying on a call-site sweep.
 *
 * - 'impact': shows an expense or a balance it changes; getExpenseImpactKeys
 *   must cover it (add, edit, and delete all refresh it).
 * - 'deletion': only a deletion can make it stale; the deletion list must
 *   cover it.
 * - 'independent': an expense change never makes it stale. Say why.
 */
const CLASSIFICATION: Record<string, 'impact' | 'deletion' | { independent: string }> = {
  'friends.home': 'impact',
  'friends.detailScope': 'impact',
  'friends.detail': 'impact',
  'groups.list': 'impact',
  'groups.detailScope': 'deletion',
  'groups.pairTotalsScope': 'deletion',
  'groups.detail': 'impact',
  'groups.pairTotals': 'impact',
  'groups.record': { independent: 'group name and icon, not expenses' },
  'expenses.list': 'impact',
  'expenses.recentTargets': 'impact',
  'expenses.detail': 'impact',
  'expenses.detailScope': 'deletion',
  'expenses.formGroups': { independent: 'group membership, not expenses' },
  'expenses.formFriends': { independent: 'friend list, not expenses' },
  'expenses.formMembers': { independent: 'group members, not expenses' },
  'expenses.editForm': 'impact',
  'activity.list': 'impact',
  'activity.listScope': 'impact',
  'recurringExpenses.list': { independent: 'rule definitions; occurrences are separate keys' },
  'recurringExpenses.detailScope': { independent: 'scope prefix; the specific rule detail is covered' },
  'recurringExpenses.detail': 'impact',
  'recurringExpenses.occurrencesScope': { independent: 'scope prefix; the specific occurrences key is covered' },
  'recurringExpenses.occurrences': 'impact',
  'invitations.received': { independent: 'invitations' },
  'invitations.sent': { independent: 'invitations' },
  'invitations.friendRequests': { independent: 'invitations' },
  'invitations.sentRequests': { independent: 'invitations' },
  'invitations.pendingCount': { independent: 'invitations' },
  'invitations.myInviteCode': { independent: 'private invite code, not expenses' },
  'settlements.detail': { independent: 'settlement records are not edited by expense changes' },
  'users.byIds': { independent: 'profiles' },
};

const USER = 'user-1';
const sample = {
  userId: USER,
  friendId: 'friend-1',
  groupId: 'group-1',
  expenseId: 'expense-1',
  ruleId: 'rule-1',
  settlementId: 'settlement-1',
  email: 'a@example.com',
  search: 'coffee',
  userIds: [USER],
} as const;

type Factory = (...args: never[]) => QueryKey;

function leaves(): Map<string, Factory> {
  const out = new Map<string, Factory>();
  for (const [namespace, entries] of Object.entries(queryKeys)) {
    for (const [name, factory] of Object.entries(entries as Record<string, Factory>)) {
      out.set(`${namespace}.${name}`, factory);
    }
  }
  return out;
}

/** Calls a key factory with sample ids chosen by its parameter names. */
function build(factory: Factory): QueryKey {
  const params = factory
    .toString()
    .replace(/^[^(]*\(/, '')
    .replace(/\)[\s\S]*$/, '')
    .split(',')
    .map(param => param.split(/[:=]/)[0].trim())
    .filter(Boolean);
  const args = params.map(param => {
    if (!(param in sample)) throw new Error(`Add a sample value for key parameter "${param}"`);
    return sample[param as keyof typeof sample];
  });
  return (factory as (...a: unknown[]) => QueryKey)(...args);
}

const isPrefix = (prefix: QueryKey, key: QueryKey) =>
  prefix.length <= key.length && prefix.every((part, i) => JSON.stringify(part) === JSON.stringify(key[i]));

const covers = (list: readonly QueryKey[], key: QueryKey) => list.some(candidate => isPrefix(candidate, key));

describe('queryKeys expense invalidation coverage', () => {
  const impact = getExpenseImpactKeys(USER, {
    expenseId: sample.expenseId,
    recurringRuleId: sample.ruleId,
    groupIds: [sample.groupId],
  });
  const deletion = getExpenseDeletionInvalidationKeys(USER, {
    expenseId: sample.expenseId,
    recurringRuleId: sample.ruleId,
    groupId: sample.groupId,
  });
  const all = leaves();

  it('classifies every queryKeys entry', () => {
    const unclassified = [...all.keys()].filter(name => !(name in CLASSIFICATION));
    const stale = Object.keys(CLASSIFICATION).filter(name => !all.has(name));
    expect(unclassified, 'classify new queryKeys entries in CLASSIFICATION').toEqual([]);
    expect(stale, 'remove CLASSIFICATION entries for deleted queryKeys').toEqual([]);
  });

  for (const [name, kind] of Object.entries(CLASSIFICATION)) {
    if (kind === 'impact') {
      it(`getExpenseImpactKeys refreshes ${name}`, () => {
        expect(covers(impact, build(all.get(name)!)), `add ${name} to getExpenseImpactKeys`).toBe(true);
      });
    }
    if (kind === 'impact' || kind === 'deletion') {
      it(`getExpenseDeletionInvalidationKeys refreshes ${name}`, () => {
        expect(covers(deletion, build(all.get(name)!)), `add ${name} to getExpenseDeletionInvalidationKeys`).toBe(true);
      });
    }
  }
});

/**
 * A screen that deletes an expense refreshes through the shared deletion list.
 * Hand-picked invalidations here have shipped stale Activity, friend, group,
 * and recurring caches more than once.
 */
describe('expense delete call sites', () => {
  const root = path.resolve(__dirname, '..');
  const files = (dir: string): string[] =>
    fs.readdirSync(path.join(root, dir), { withFileTypes: true }).flatMap(entry => {
      const rel = path.join(dir, entry.name);
      return entry.isDirectory() ? files(rel) : /\.tsx?$/.test(entry.name) && !/\.test\./.test(entry.name) ? [rel] : [];
    });
  const deleters = ['app', 'hooks', 'components']
    .flatMap(files)
    .filter(file => /expenseService\.delete\(|\.deleteExpense\(/.test(fs.readFileSync(path.join(root, file), 'utf8')));

  it('finds the known delete screens', () => {
    expect(deleters.length).toBeGreaterThanOrEqual(3);
  });

  for (const file of deleters) {
    it(`${file} invalidates getExpenseDeletionInvalidationKeys`, () => {
      expect(fs.readFileSync(path.join(root, file), 'utf8')).toContain('getExpenseDeletionInvalidationKeys(');
    });
  }
});

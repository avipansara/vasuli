import { describe, expect, it } from 'vitest';
import { labelForPerson, PERSON_BADGE_COLOR_COUNT, personColorIndex, resolvePersonLabels } from '@/utils/person-labels';

const shortOf = (labels: ReturnType<typeof resolvePersonLabels>, id: string) => labels.get(id)?.short;

describe('resolvePersonLabels', () => {
  it('uses first names when nobody shares one', () => {
    const labels = resolvePersonLabels([
      { id: 'a', name: 'Jitendra Shah' },
      { id: 'b', name: 'Priya Rao' },
    ]);
    expect(shortOf(labels, 'a')).toBe('Jitendra');
    expect(shortOf(labels, 'b')).toBe('Priya');
    expect(labels.get('a')?.initial).toBe('J');
  });

  it('adds the last initial for everyone who shares a first name', () => {
    const labels = resolvePersonLabels([
      { id: 'a', name: 'Jitendra Shah' },
      { id: 'b', name: 'jitendra Patel' },
      { id: 'c', name: 'Priya Rao' },
    ]);
    expect(shortOf(labels, 'a')).toBe('Jitendra S.');
    expect(shortOf(labels, 'b')).toBe('jitendra P.');
    expect(shortOf(labels, 'c')).toBe('Priya');
  });

  it('falls back to the email handle, then the phone, when initials match', () => {
    const labels = resolvePersonLabels([
      { id: 'a', name: 'Jitendra Shah', email: 'jit.s@example.com' },
      { id: 'b', name: 'Jitendra Sharma', phone: '+1 (415) 555-0199' },
      { id: 'c', name: 'Jitendra' },
    ]);
    expect(shortOf(labels, 'a')).toBe('Jitendra (jit.s)');
    expect(shortOf(labels, 'b')).toBe('Jitendra (…0199)');
    expect(shortOf(labels, 'c')).toBe('Jitendra');
  });

  it('merges repeated entries for one person, keeping known contact details', () => {
    const labels = resolvePersonLabels([
      { id: 'a', name: 'Jitendra' },
      { id: 'a', name: 'Jitendra', email: 'jit@example.com' },
      { id: 'b', name: 'Jitendra', email: 'jitu@example.com' },
    ]);
    expect(labels.size).toBe(2);
    expect(shortOf(labels, 'a')).toBe('Jitendra (jit)');
    expect(shortOf(labels, 'b')).toBe('Jitendra (jitu)');
  });

  it('gives each person a stable color and a placeholder initial when unnamed', () => {
    const labels = resolvePersonLabels([{ id: 'a', name: 'Priya' }, { id: 'b' }]);
    expect(labels.get('a')?.colorIndex).toBe(personColorIndex('a'));
    expect(labels.get('b')?.initial).toBe('?');
  });
});

describe('personColorIndex', () => {
  it('stays in the palette and spreads ids across it', () => {
    const indexes = new Set(Array.from({ length: 60 }, (_, i) => personColorIndex(`user-${i}`)));
    for (const index of indexes) expect(index).toBeGreaterThanOrEqual(0);
    for (const index of indexes) expect(index).toBeLessThan(PERSON_BADGE_COLOR_COUNT);
    expect(indexes.size).toBe(PERSON_BADGE_COLOR_COUNT);
    expect(personColorIndex('user-1')).toBe(personColorIndex('user-1'));
  });
});

describe('labelForPerson', () => {
  it('uses the resolved label, or the first name for someone unknown', () => {
    const labels = resolvePersonLabels([{ id: 'a', name: 'Jitendra Shah' }, { id: 'b', name: 'Jitendra Patel' }]);
    expect(labelForPerson(labels, 'a', 'Jitendra Shah').short).toBe('Jitendra S.');
    expect(labelForPerson(labels, 'z', 'Meera Iyer')).toMatchObject({ short: 'Meera', initial: 'M' });
    expect(labelForPerson(undefined, undefined, undefined)).toMatchObject({ short: 'Someone', initial: '?' });
  });
});

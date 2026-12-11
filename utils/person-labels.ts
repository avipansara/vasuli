import { getFirstName } from '@/utils/validation';

/** Someone the viewer can see on a card, with whatever contact details are known. */
export type KnownPerson = {
  id: string;
  name?: string;
  email?: string;
  phone?: string;
};

export type PersonLabel = {
  /** "Priya", "Priya S." or "Priya (priya.s)": the shortest name no other known person shares. */
  short: string;
  /** One letter for the person's badge. */
  initial: string;
  /** Index into the badge palette, fixed for a person so their color never changes. */
  colorIndex: number;
};

export type PersonLabels = ReadonlyMap<string, PersonLabel>;

/** Number of badge colors in `ActivityCardTheme.personBadges`. */
export const PERSON_BADGE_COLOR_COUNT = 6;

/** A stable palette index for a user id (FNV-1a), so a person keeps one color everywhere. */
export function personColorIndex(key: string): number {
  let hash = 0x811c9dc5;
  for (let i = 0; i < key.length; i += 1) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0) % PERSON_BADGE_COLOR_COUNT;
}

function personInitial(name: string | undefined): string {
  if (!name?.trim()) return '?';
  const letter = Array.from(getFirstName(name).trim())[0];
  return letter ? letter.toLocaleUpperCase() : '?';
}

function lastNameInitial(name: string | undefined): string | null {
  if (!name || name.includes('@')) return null;
  const parts = name.trim().split(/\s+/);
  if (parts.length < 2) return null;
  const letter = Array.from(parts[parts.length - 1])[0];
  return letter ? letter.toLocaleUpperCase() : null;
}

function contactHint(person: KnownPerson): string | null {
  const emailHandle = person.email?.split('@')[0]?.trim();
  if (emailHandle) return emailHandle;
  const digits = person.phone?.replace(/\D/g, '') ?? '';
  if (digits.length >= 4) return `…${digits.slice(-4)}`;
  return null;
}

function mergePeople(people: Iterable<KnownPerson>): KnownPerson[] {
  const byId = new Map<string, KnownPerson>();
  for (const person of people) {
    if (!person.id) continue;
    const known = byId.get(person.id);
    byId.set(person.id, {
      id: person.id,
      name: known?.name?.trim() || person.name?.trim() || undefined,
      email: known?.email || person.email || undefined,
      phone: known?.phone || person.phone || undefined,
    });
  }
  return [...byId.values()];
}

/**
 * Labels everyone the viewer can see so two people never read the same:
 * first names when they are unique, then "First L." for people who share a
 * first name, then the email handle or the last digits of the phone number
 * when the last initial does not tell them apart either.
 */
export function resolvePersonLabels(people: Iterable<KnownPerson>): Map<string, PersonLabel> {
  const merged = mergePeople(people);
  const byFirstName = new Map<string, KnownPerson[]>();
  for (const person of merged) {
    const key = getFirstName(person.name).toLocaleLowerCase();
    byFirstName.set(key, [...(byFirstName.get(key) ?? []), person]);
  }

  const labels = new Map<string, PersonLabel>();
  for (const sameFirstName of byFirstName.values()) {
    const withInitial = sameFirstName.map((person) => {
      const initial = lastNameInitial(person.name);
      return initial ? `${getFirstName(person.name)} ${initial}.` : null;
    });
    const initialCounts = new Map<string, number>();
    for (const label of withInitial) {
      if (label) initialCounts.set(label.toLocaleLowerCase(), (initialCounts.get(label.toLocaleLowerCase()) ?? 0) + 1);
    }

    sameFirstName.forEach((person, index) => {
      const first = getFirstName(person.name);
      let short = first;
      if (sameFirstName.length > 1) {
        const initialLabel = withInitial[index];
        if (initialLabel && initialCounts.get(initialLabel.toLocaleLowerCase()) === 1) {
          short = initialLabel;
        } else {
          const hint = contactHint(person);
          short = hint ? `${first} (${hint})` : person.name?.trim() || first;
        }
      }
      labels.set(person.id, { short, initial: personInitial(person.name), colorIndex: personColorIndex(person.id) });
    });
  }
  return labels;
}

/** The label for a person, or their first name when they are not in `labels`. */
export function labelForPerson(labels: PersonLabels | undefined, id: string | undefined, name: string | undefined): PersonLabel {
  const known = id ? labels?.get(id) : undefined;
  if (known) return known;
  const first = getFirstName(name?.trim() || undefined);
  return { short: first, initial: personInitial(name), colorIndex: personColorIndex(id || first) };
}

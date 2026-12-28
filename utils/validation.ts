export function isEmailValid(email: string): boolean {
  if (!email || typeof email !== 'string') {
    return false;
  }
  
  // RFC 5322 compliant email regex (simplified version)
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  return emailRegex.test(email.trim());
}

/**
 * Canonical form for auth lookups and storage. Domain matching is case-insensitive per
 * RFC 5321; local parts may be case-sensitive in theory, but we lowercase the full
 * address so sign-in matches rows stored in lowercase (avoids "user not found" for
 * Varun@ vs varun@).
 */
export function normalizeEmail(email: string | undefined): string | undefined {
  if (email == null || typeof email !== 'string') {
    return undefined;
  }
  const trimmed = email.trim().toLowerCase();
  return trimmed.length === 0 ? undefined : trimmed;
}

export function isApplePrivateRelayEmail(email: string | null | undefined): boolean {
  const normalized = normalizeEmail(email ?? undefined);
  return !!normalized && normalized.endsWith('@privaterelay.appleid.com');
}

export function getVisibleEmail(email: string | null | undefined): string | undefined {
  const normalized = normalizeEmail(email ?? undefined);
  if (!normalized || isApplePrivateRelayEmail(normalized)) {
    return undefined;
  }
  return email?.trim();
}

/** Use the verified email as a useful identity cue when a profile has no real name. */
export function getDisplayName(name: string | undefined, email: string | undefined): string {
  const normalizedName = name?.trim();
  if (normalizedName && normalizedName.toLowerCase() !== 'user') return normalizedName;
  const normalizedEmail = normalizeEmail(email);
  if (isApplePrivateRelayEmail(normalizedEmail)) {
    return 'Vasuli user';
  }
  return normalizedEmail?.split('@')[0] || normalizedName || 'Unknown friend';
}

/** Robust first name helper that handles both spaces, dots, and email addresses */
export function getFirstName(name: string | undefined): string {
  if (!name) return 'Someone';
  const cleanName = name.split('@')[0];
  const parts = cleanName.split(/[ .]/); // split by space or dot
  return parts[0] || name;
}

export function normalizePersonName(name: string | undefined): string | null {
  if (name == null || typeof name !== 'string') {
    return null;
  }

  if (hasDisallowedNameCharacters(name)) {
    return null;
  }

  const normalized = name.trim().replace(/\s+/g, ' ');
  if (normalized.length < 2 || normalized.length > 50) {
    return null;
  }

  return normalized;
}

export function getPersonNameErrorMessage(name: string): string {
  if (!name || name.trim().length === 0) {
    return 'Please enter your name';
  }

  if (hasDisallowedNameCharacters(name)) {
    return 'Name cannot include line breaks or hidden characters';
  }

  const normalized = name.trim().replace(/\s+/g, ' ');
  if (normalized.length < 2) {
    return 'Name must be at least 2 characters';
  }

  if (normalized.length > 50) {
    return 'Name must be 50 characters or less';
  }

  return 'Please enter a valid name';
}

function hasDisallowedNameCharacters(name: string): boolean {
  for (const char of name) {
    const code = char.charCodeAt(0);
    const isAllowedWhitespace = char === '\t' || char === ' ';
    if ((code < 32 || code === 127) && !isAllowedWhitespace) {
      return true;
    }
  }

  return /\p{Cf}/u.test(name);
}

const GROUPED_WITH_COMMAS = /^\d{1,3}(,\d{3})+(\.\d*)?$/;
const GROUPED_WITH_DOTS = /^\d{1,3}(\.\d{3})+,\d*$/;

/**
 * Digits with at most one "." from typed or pasted text. Number pads in many
 * regions only offer a comma, so a comma is a decimal point unless the text
 * clearly uses it for thousands (1,234 or 1,234.50).
 */
export function normalizeDecimalInput(value: string): string {
  const text = value.replace(/[^\d.,]/g, '');
  if (GROUPED_WITH_COMMAS.test(text)) return text.replace(/,/g, '');
  if (GROUPED_WITH_DOTS.test(text)) return text.replace(/\./g, '').replace(',', '.');

  const [whole, ...rest] = text.split(/[.,]/);
  return rest.length > 0 ? `${whole}.${rest.join('')}` : whole;
}

export function normalizeCurrencyInput(value: string): string {
  const [whole, fractional] = normalizeDecimalInput(value).split('.');
  return fractional == null ? whole : `${whole}.${fractional.slice(0, 2)}`;
}

/** Formats a completed currency entry while permissive typing stays in normalizeCurrencyInput. */
export function formatCurrencyInput(value: string): string {
  const normalized = normalizeCurrencyInput(value);
  if (!normalized || normalized === '.') return '';

  const amount = Number(normalized);
  return Number.isFinite(amount) ? amount.toFixed(2) : '';
}

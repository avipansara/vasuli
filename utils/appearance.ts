export type ColorScheme = 'light' | 'dark';
export type AppearancePreference = 'system' | ColorScheme;

export const APPEARANCE_STORAGE_KEY = 'vasuli:appearance';

export const APPEARANCE_OPTIONS: { value: AppearancePreference; label: string }[] = [
  { value: 'system', label: 'System' },
  { value: 'light', label: 'Light' },
  { value: 'dark', label: 'Dark' },
];

export function parseAppearancePreference(value: unknown): AppearancePreference {
  return value === 'light' || value === 'dark' ? value : 'system';
}

/** The app is designed dark-first, so an unknown system appearance renders dark. */
export function resolveColorScheme(preference: AppearancePreference, system: string | null | undefined): ColorScheme {
  if (preference !== 'system') return preference;
  return system === 'light' ? 'light' : 'dark';
}

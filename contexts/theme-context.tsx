import {
  APPEARANCE_STORAGE_KEY,
  parseAppearancePreference,
  resolveColorScheme,
  type AppearancePreference,
  type ColorScheme,
} from '@/utils/appearance';
import AsyncStorage from '@react-native-async-storage/async-storage';
import React, { createContext, useContext, useEffect, useState } from 'react';
import { Appearance, useColorScheme as useSystemColorScheme } from 'react-native';

interface ThemeContextType {
  colorScheme: ColorScheme;
  isDark: boolean;
  /** What the person chose in Profile; `system` follows the device. */
  preference: AppearancePreference;
  setPreference: (preference: AppearancePreference) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemColorScheme = useSystemColorScheme();
  const [preference, setPreferenceState] = useState<AppearancePreference>('system');
  const colorScheme = resolveColorScheme(preference, systemColorScheme);

  useEffect(() => {
    let cancelled = false;
    AsyncStorage.getItem(APPEARANCE_STORAGE_KEY)
      .then(stored => { if (!cancelled && stored) setPreferenceState(parseAppearancePreference(stored)); })
      .catch(error => console.warn('Failed to load appearance preference:', error));
    return () => { cancelled = true; };
  }, []);

  function setPreference(next: AppearancePreference) {
    setPreferenceState(next);
    AsyncStorage.setItem(APPEARANCE_STORAGE_KEY, next).catch(error => console.warn('Failed to save appearance preference:', error));
  }

  useEffect(() => {
    // Native controls (pickers, alerts, keyboard) match a chosen appearance;
    // 'unspecified' hands appearance back to the system.
    Appearance?.setColorScheme?.(preference === 'system' ? 'unspecified' : preference);
  }, [preference]);

  const value: ThemeContextType = {
    colorScheme,
    isDark: colorScheme === 'dark',
    preference,
    setPreference,
  };

  return (
    <ThemeContext.Provider value={value}>
      {children}
    </ThemeContext.Provider>
  );
}

export function useTheme() {
  const context = useContext(ThemeContext);
  if (context === undefined) {
    throw new Error('useTheme must be used within a ThemeProvider');
  }
  return context;
}

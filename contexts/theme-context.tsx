import React, { createContext, useContext, useEffect, useState } from 'react';
import { Appearance, useColorScheme as useSystemColorScheme } from 'react-native';

type ColorScheme = 'light' | 'dark';

interface ThemeContextType {
  colorScheme: ColorScheme;
  isDark: boolean;
  toggleTheme: () => void;
  setTheme: (scheme: ColorScheme) => void;
}

const ThemeContext = createContext<ThemeContextType | undefined>(undefined);

export function ThemeProvider({ children }: { children: React.ReactNode }) {
  const systemColorScheme = useSystemColorScheme();
  // Follow the device appearance, including changes while the app runs, until the
  // person picks a theme in Profile for this session.
  const [override, setOverride] = useState<ColorScheme | null>(null);
  const colorScheme: ColorScheme = override ?? (systemColorScheme === 'light' ? 'light' : 'dark');

  function setTheme(scheme: ColorScheme) {
    setOverride(scheme);
  }

  function toggleTheme() {
    setTheme(colorScheme === 'dark' ? 'light' : 'dark');
  }

  useEffect(() => {
    // Native controls (pickers, alerts, keyboard) match an override; 'unspecified'
    // hands appearance back to the system instead of pinning the launch value.
    Appearance?.setColorScheme?.(override ?? 'unspecified');
  }, [override]);

  const value: ThemeContextType = {
    colorScheme,
    isDark: colorScheme === 'dark',
    toggleTheme,
    setTheme,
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

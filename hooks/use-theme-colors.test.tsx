// @vitest-environment happy-dom
import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { ThemeProvider, useTheme } from '@/contexts/theme-context';
import { APPEARANCE_STORAGE_KEY, resolveColorScheme } from '@/utils/appearance';

const appearance = vi.hoisted(() => ({ system: 'light' as 'light' | 'dark' | null, setColorScheme: vi.fn() }));
const storage = vi.hoisted(() => ({ values: new Map<string, string>() }));

vi.mock('react-native', () => ({
  Appearance: { setColorScheme: appearance.setColorScheme },
  useColorScheme: () => appearance.system,
}));
vi.mock('@react-native-async-storage/async-storage', () => ({
  default: {
    getItem: vi.fn(async (key: string) => storage.values.get(key) ?? null),
    setItem: vi.fn(async (key: string, value: string) => { storage.values.set(key, value); }),
  },
}));

function Probe() {
  const { colorScheme, preference, setPreference } = useTheme();
  return (
    <>
      <span data-testid="scheme">{colorScheme}</span>
      <span data-testid="preference">{preference}</span>
      <button onClick={() => setPreference('dark')}>dark</button>
      <button onClick={() => setPreference('system')}>system</button>
    </>
  );
}

afterEach(() => {
  cleanup();
  appearance.system = 'light';
  appearance.setColorScheme.mockClear();
  storage.values.clear();
});

describe('ThemeProvider', () => {
  it('follows device appearance changes while set to System', () => {
    const view = render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByTestId('scheme').textContent).toBe('light');
    expect(appearance.setColorScheme).toHaveBeenLastCalledWith('unspecified');

    appearance.system = 'dark';
    view.rerender(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByTestId('scheme').textContent).toBe('dark');
  });

  it('keeps a chosen appearance, saves it, and applies it to native controls', () => {
    const view = render(<ThemeProvider><Probe /></ThemeProvider>);
    act(() => screen.getByText('dark').click());
    expect(screen.getByTestId('scheme').textContent).toBe('dark');
    expect(appearance.setColorScheme).toHaveBeenLastCalledWith('dark');
    expect(storage.values.get(APPEARANCE_STORAGE_KEY)).toBe('dark');

    appearance.system = 'light';
    view.rerender(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByTestId('scheme').textContent).toBe('dark');

    act(() => screen.getByText('system').click());
    expect(screen.getByTestId('scheme').textContent).toBe('light');
    expect(appearance.setColorScheme).toHaveBeenLastCalledWith('unspecified');
  });

  it('restores the saved appearance on launch', async () => {
    storage.values.set(APPEARANCE_STORAGE_KEY, 'dark');
    render(<ThemeProvider><Probe /></ThemeProvider>);
    await waitFor(() => expect(screen.getByTestId('preference').textContent).toBe('dark'));
    expect(screen.getByTestId('scheme').textContent).toBe('dark');
  });
});

describe('resolveColorScheme', () => {
  it('renders dark when the system appearance is unknown', () => {
    expect(resolveColorScheme('system', null)).toBe('dark');
    expect(resolveColorScheme('light', 'dark')).toBe('light');
  });
});

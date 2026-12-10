// @vitest-environment happy-dom
import { act, cleanup, render, screen } from '@testing-library/react';
import React from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';

const appearance = vi.hoisted(() => ({ system: 'light' as 'light' | 'dark' | null, setColorScheme: vi.fn() }));

vi.mock('react-native', () => ({
  Appearance: { setColorScheme: appearance.setColorScheme },
  useColorScheme: () => appearance.system,
}));

import { ThemeProvider, useTheme } from '@/contexts/theme-context';

function Probe() {
  const { colorScheme, toggleTheme } = useTheme();
  return <button onClick={toggleTheme}>{colorScheme}</button>;
}

afterEach(() => {
  cleanup();
  appearance.system = 'light';
  appearance.setColorScheme.mockClear();
});

describe('ThemeProvider', () => {
  it('follows device appearance changes while the app runs', () => {
    const view = render(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByRole('button').textContent).toBe('light');
    expect(appearance.setColorScheme).toHaveBeenLastCalledWith('unspecified');

    appearance.system = 'dark';
    view.rerender(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByRole('button').textContent).toBe('dark');
  });

  it('keeps a theme chosen in Profile and applies it to native controls', () => {
    const view = render(<ThemeProvider><Probe /></ThemeProvider>);
    act(() => screen.getByRole('button').click());
    expect(screen.getByRole('button').textContent).toBe('dark');
    expect(appearance.setColorScheme).toHaveBeenLastCalledWith('dark');

    appearance.system = 'light';
    view.rerender(<ThemeProvider><Probe /></ThemeProvider>);
    expect(screen.getByRole('button').textContent).toBe('dark');
  });
});

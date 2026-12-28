import React from 'react';
import { vi } from 'vitest';

/** DOM stand-ins for the React Native exports that component tests render. */
const toDomProps = ({
  testID,
  accessibilityLabel,
  accessibilityHint,
  accessibilityRole,
  accessibilityState,
  ...rest
}: Record<string, unknown>) => {
  const dom: Record<string, unknown> = { ...rest };
  if (typeof testID === 'string') dom['data-testid'] = testID;
  if (typeof accessibilityLabel === 'string') dom['aria-label'] = accessibilityLabel;
  if (typeof accessibilityHint === 'string') dom['aria-description'] = accessibilityHint;
  if (typeof accessibilityRole === 'string') dom['role'] = accessibilityRole;
  const state = accessibilityState as { disabled?: boolean; busy?: boolean; expanded?: boolean } | undefined;
  if (state?.disabled !== undefined) dom['aria-disabled'] = state.disabled;
  if (state?.busy !== undefined) dom['aria-busy'] = state.busy;
  if (state?.expanded !== undefined) dom['aria-expanded'] = state.expanded;
  return dom;
};
export const View = ({ children, style: _style, ...props }: { children?: React.ReactNode; style?: unknown }) =>
  React.createElement('div', toDomProps(props), children);
export const Text = ({ children, style: _style, ...props }: { children?: React.ReactNode; style?: unknown }) =>
  React.createElement('span', toDomProps(props), children);
export const TouchableOpacity = ({
  children,
  onPress,
  disabled,
  style: _style,
  activeOpacity: _activeOpacity,
  ...props
}: {
  children?: React.ReactNode;
  onPress?: () => void;
  disabled?: boolean;
  style?: unknown;
  activeOpacity?: number;
}) =>
  React.createElement(
    'button',
    {
      type: 'button',
      ...toDomProps(props),
      onClick: disabled ? undefined : () => onPress?.(),
      disabled,
    },
    children,
  );
export const Modal = ({ children, visible }: { children?: React.ReactNode; visible?: boolean }) =>
  visible ? React.createElement('div', { 'data-testid': 'rn-modal' }, children) : null;
export const ScrollView = ({ children, ...props }: { children?: React.ReactNode }) =>
  React.createElement('div', toDomProps(props as Record<string, unknown>), children);
export const KeyboardAvoidingView = ({ children, ...props }: { children?: React.ReactNode }) =>
  React.createElement('div', toDomProps(props as Record<string, unknown>), children);
export const ActivityIndicator = () => React.createElement('div', { 'data-testid': 'activity-indicator' });
export const StyleSheet = {
  create: (styles: Record<string, unknown>) => styles,
};
export const Appearance = {
  setColorScheme: vi.fn(),
};
export const useColorScheme = () => 'light' as const;
export const Platform = {
  OS: 'web',
  select: (spec: { web?: unknown; default?: unknown }) => spec.web ?? spec.default,
};

const reactNative = {
  StyleSheet,
  View,
  Text,
  TouchableOpacity,
  Modal,
  ScrollView,
  KeyboardAvoidingView,
  ActivityIndicator,
  Appearance,
  useColorScheme,
  Platform,
};

export default reactNative;

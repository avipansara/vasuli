import { ThemedText } from '@/components/themed-text';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { useState } from 'react';
import {
  Image,
  StyleSheet,
  type StyleProp,
  type ViewStyle,
  View,
} from 'react-native';

export type UserAvatarVariant = 'circular' | 'rounded';

export interface UserAvatarProps {
  name?: string | null;
  initials?: string | null;
  avatarUrl?: string | null;
  size?: number;
  variant?: UserAvatarVariant;
  backgroundColor?: string;
  textColor?: string;
  style?: StyleProp<ViewStyle>;
}

export function UserAvatar({
  name,
  initials,
  avatarUrl,
  size = 44,
  variant = 'circular',
  backgroundColor,
  textColor,
  style,
}: UserAvatarProps) {
  const { colors, friends: friendsTheme, isDark } = useThemeColors();
  const [imageError, setImageError] = useState(false);

  const fontSize = Math.round(size * 0.42);
  const borderRadius = variant === 'circular' ? size / 2 : 10;

  const defaultBg = isDark ? '#064e3b' : (friendsTheme?.avatarSurface ?? 'rgba(34, 197, 94, 0.12)');
  const defaultTextColor = isDark ? '#10b981' : colors.tint;

  const bg = backgroundColor ?? defaultBg;
  const fg = textColor ?? defaultTextColor;

  const initial = initials?.trim() || (name?.trim()?.charAt(0) || 'U').toUpperCase();
  const effectiveFontSize = initial.length > 2
    ? Math.round(fontSize * 0.65)
    : initial.length > 1
      ? Math.round(fontSize * 0.85)
      : fontSize;

  return (
    <View
      testID="user-avatar"
      accessibilityRole="image"
      accessibilityLabel={name ? `${name}'s avatar` : 'User avatar'}
      style={[
        styles.container,
        {
          width: size,
          height: size,
          borderRadius,
          backgroundColor: bg,
        },
        style,
      ]}>
      {avatarUrl && !imageError ? (
        <Image
          source={{ uri: avatarUrl }}
          style={{ width: size, height: size, borderRadius }}
          resizeMode="cover"
          onError={() => setImageError(true)}
          testID="user-avatar-image"
        />
      ) : (
        <ThemedText
          testID="user-avatar-initials"
          style={[
            styles.initialText,
            {
              fontSize: effectiveFontSize,
              lineHeight: effectiveFontSize * 1.2,
              color: fg,
            },
          ]}>
          {initial}
        </ThemedText>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  container: {
    justifyContent: 'center',
    alignItems: 'center',
    overflow: 'hidden',
  },
  initialText: {
    fontWeight: '600',
    textAlign: 'center',
    includeFontPadding: false,
  },
});

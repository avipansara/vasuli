import { StyleSheet, Text, type TextProps } from 'react-native';

import { useThemeColors } from '@/hooks/use-theme-colors';

export type ThemedTextProps = TextProps & {
  type?: 'default' | 'title' | 'defaultSemiBold' | 'subtitle' | 'header';
};

export function ThemedText({
  style,
  type = 'default',
  ...rest
}: ThemedTextProps) {
  const { colors } = useThemeColors();

  return (
    <Text
      style={[
        styles.base,
        { color: colors.text },
        type === 'default' ? styles.default : undefined,
        type === 'title' ? styles.title : undefined,
        type === 'defaultSemiBold' ? styles.defaultSemiBold : undefined,
        type === 'subtitle' ? styles.subtitle : undefined,
        type === 'header' ? styles.header : undefined,
        style,
      ]}
      {...rest}
    />
  );
}

const styles = StyleSheet.create({
  base: {
    fontFamily: 'Manrope_400Regular',
  },
  default: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Manrope_400Regular',
  },
  defaultSemiBold: {
    fontSize: 14,
    lineHeight: 20,
    fontFamily: 'Manrope_600SemiBold',
  },
  header: {
    fontSize: 30,
    fontFamily: 'Manrope_700Bold',
    lineHeight: 36,
    letterSpacing: -0.5,
  },
  title: {
    fontSize: 24,
    fontFamily: 'Manrope_700Bold',
    lineHeight: 28,
    letterSpacing: -0.3,
  },
  subtitle: {
    fontSize: 16,
    fontFamily: 'Manrope_600SemiBold',
  },
});

import { useThemeColors } from '@/hooks/use-theme-colors';
import { useMemo } from 'react';

/**
 * Text colors and card surface shared by the friend and group list rows, so
 * each row does not repeat its own light/dark choices.
 */
export function useSurfacePalette() {
  const { colors, surface } = useThemeColors();
  return useMemo(() => ({
    /** Primary text on cards and section titles. */
    title: surface.title,
    /** Secondary text: dates, labels, placeholders. */
    secondary: surface.secondary,
    /** Flat list card: background and the subtle drop shadow used on both themes. */
    card: {
      backgroundColor: colors.card,
      shadowColor: surface.cardShadow,
      shadowOffset: { width: 0, height: surface.cardShadowOffsetY },
      shadowOpacity: surface.cardShadowOpacity,
      shadowRadius: surface.cardShadowRadius,
      elevation: 1,
    },
  }), [colors, surface]);
}

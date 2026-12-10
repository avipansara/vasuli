import { ThemedText } from '@/components/themed-text';
import { IconSymbol, type IconSymbolName } from '@/components/ui/icon-symbol';
import { useThemeColors } from '@/hooks/use-theme-colors';
import type { GroupSectionTab } from '@/utils/group-detail-view';
import { ScrollView, StyleSheet, TouchableOpacity } from 'react-native';

const TABS: { id: GroupSectionTab; label: string; icon: IconSymbolName }[] = [
  { id: 'all', label: 'All', icon: 'person.3.fill' },
  { id: 'expenses', label: 'Expenses', icon: 'dollarsign.circle.fill' },
  { id: 'balances', label: 'Balances', icon: 'list.bullet' },
];

type GroupSectionTabsProps = {
  selected: GroupSectionTab;
  onSelect: (tab: GroupSectionTab) => void;
  /** Stats opens its own screen rather than switching section. */
  onOpenStats: () => void;
};

/** All / Expenses / Balances section switcher, plus a Stats shortcut. */
export function GroupSectionTabs({ selected, onSelect, onOpenStats }: GroupSectionTabsProps) {
  const { colors, settle } = useThemeColors();
  const tiles = [
    ...TABS.map(tab => ({ ...tab, isSelected: tab.id === selected, onPress: () => onSelect(tab.id) })),
    { id: 'stats', label: 'Stats', icon: 'chart.bar.fill' as IconSymbolName, isSelected: false, onPress: onOpenStats },
  ];

  return (
    <ScrollView
      horizontal
      showsHorizontalScrollIndicator={false}
      contentContainerStyle={styles.row}
      style={styles.scroll}>
      {tiles.map(tile => (
        <TouchableOpacity
          key={tile.id}
          testID={`group-tab-${tile.id}`}
          accessibilityRole="button"
          accessibilityLabel={tile.label}
          accessibilityState={{ selected: tile.isSelected }}
          activeOpacity={0.78}
          hitSlop={{ top: 4, bottom: 4 }}
          onPress={tile.onPress}
          style={[styles.tile, { backgroundColor: tile.isSelected ? settle.pillBackground : colors.cardGlass }]}>
          <IconSymbol size={18} name={tile.icon} color={colors.text} />
          <ThemedText type="subtitle" style={styles.label}>{tile.label}</ThemedText>
        </TouchableOpacity>
      ))}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  scroll: {
    marginVertical: 12,
  },
  row: {
    flexDirection: 'row',
    paddingHorizontal: 16,
    paddingVertical: 8,
    gap: 10,
    alignItems: 'center',
  },
  tile: {
    flexDirection: 'row',
    height: 38,
    borderRadius: 18,
    justifyContent: 'center',
    alignItems: 'center',
    gap: 6,
    shadowOffset: { width: 0, height: 2 },
    shadowOpacity: 0.09,
    shadowRadius: 0,
    elevation: 1,
    paddingHorizontal: 14,
  },
  label: {
    fontSize: 12,
  },
});

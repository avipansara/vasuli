import { ThemedText } from '@/components/themed-text';
import { ThemedIconButton } from '@/components/ui/themed-icon-button';
import { useSurfacePalette } from '@/hooks/use-surface-palette';
import { useThemeColors } from '@/hooks/use-theme-colors';
import { router } from 'expo-router';
import { Platform, StyleSheet, View } from 'react-native';

type GroupDetailHeaderProps = {
  /** Shown centred once the group has loaded. */
  title?: string;
  /** The delete button; omitted while loading or after an error. */
  deleteAction?: {
    onPress: () => void;
    deleting: boolean;
    /** Whether the group can be deleted now, which changes the hint. */
    settled: boolean;
  };
};

/** Back button, group name, and delete button at the top of a group page. */
export function GroupDetailHeader({ title, deleteAction }: GroupDetailHeaderProps) {
  const { friendDetail } = useThemeColors();
  const palette = useSurfacePalette();

  return (
    <View style={styles.header}>
      <ThemedIconButton
        name="chevron.left"
        onPress={() => router.back()}
        size={20}
        shape="circle"
        accessibilityLabel="Go back"
        accessibilityHint="Returns to the previous screen"
        style={{ backgroundColor: friendDetail.actionSurface, borderColor: friendDetail.actionBorder }}
      />
      <View style={styles.titleContainer} pointerEvents="none">
        {title ? (
          <ThemedText style={[styles.title, { color: palette.title }]} numberOfLines={1}>
            {title}
          </ThemedText>
        ) : null}
      </View>
      {deleteAction && title ? (
        <ThemedIconButton
          name="trash.fill"
          onPress={deleteAction.onPress}
          disabled={deleteAction.deleting}
          loading={deleteAction.deleting}
          size={18}
          shape="square"
          variant="danger"
          accessibilityLabel={`Delete ${title}`}
          accessibilityHint={deleteAction.settled
            ? 'Deletes this group after confirmation'
            : 'Shows why this group needs settlement before deletion'}
          testID="delete-group-button"
          style={{ backgroundColor: friendDetail.dangerSurface, borderColor: friendDetail.dangerBorder }}
        />
      ) : (
        <View style={styles.spacer} />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: 16,
    paddingTop: Platform.OS === 'ios' ? 60 : 54,
    paddingBottom: 8,
  },
  titleContainer: {
    flex: 1,
    alignItems: 'center',
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
  },
  spacer: {
    width: 40,
  },
});

import { StyleSheet } from 'react-native';

/** Section spacing and headings shared by the group page's sections. */
export const groupSectionStyles = StyleSheet.create({
  section: {
    paddingHorizontal: 16,
    marginVertical: 18,
  },
  header: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 10,
  },
  title: {
    fontSize: 17,
    fontWeight: '600',
  },
});

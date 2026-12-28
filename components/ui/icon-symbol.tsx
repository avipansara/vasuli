// Fallback for using MaterialIcons on Android and web.

import MaterialIcons from '@expo/vector-icons/MaterialIcons';
import { SymbolViewProps } from 'expo-symbols';
import { ComponentProps } from 'react';
import { OpaqueColorValue, type StyleProp, type TextStyle } from 'react-native';

export type IconSymbolName = Extract<SymbolViewProps['name'], string>;
type IconMapping = Partial<Record<IconSymbolName, ComponentProps<typeof MaterialIcons>['name']>>;

/**
 * Add your SF Symbols to Material Icons mappings here.
 * - see Material Icons in the [Icons Directory](https://icons.expo.fyi).
 * - see SF Symbols in the [SF Symbols](https://developer.apple.com/sf-symbols/) app.
 */
const MAPPING: IconMapping = {
  // Navigation
  'house.fill': 'home',
  'chevron.right': 'chevron-right',
  'chevron.left': 'chevron-left',
  'chevron.up': 'expand-less',
  'chevron.down': 'expand-more',
  'xmark': 'close',
  'xmark.circle.fill': 'cancel',
  'arrow.right': 'arrow-forward',
  'arrow.down.circle.fill': 'download',
  'magnifyingglass': 'search',
  
  // Actions
  'plus': 'add',
  'plus.circle.fill': 'add-circle',
  'checkmark': 'check',
  'checkmark.circle.fill': 'check-circle',
  'checkmark.seal.fill': 'verified',
  'paperplane.fill': 'send',
  'paperplane': 'send',
  'trash': 'delete-outline',
  'trash.fill': 'delete',
  'pencil': 'edit',
  'pencil.circle.fill': 'edit',
  
  // People
  'person': 'person-outline',
  'person.fill': 'person',
  'person.2': 'people-outline',
  'person.2.fill': 'people',
  'person.3': 'groups',
  'person.3.fill': 'groups',
  'person.badge.plus': 'person-add',
  'person.circle': 'account-circle',
  'person.circle.fill': 'account-circle',
  
  // Communication
  'envelope': 'mail-outline',
  'envelope.badge': 'markunread-mailbox',
  'phone': 'phone',
  'message': 'chat-bubble-outline',
  'message.fill': 'chat-bubble',
  
  // Finance
  'dollarsign.circle': 'attach-money',
  'dollarsign.circle.fill': 'attach-money',
  'creditcard.fill': 'credit-card',
  'banknote': 'payments',
  'divide.circle': 'pie-chart',
  'plusminus': 'calculate',
  'percent': 'percent',
  'chart.pie': 'donut-large',
  'keyboard.chevron.compact.down': 'keyboard-hide',
  
  // Documents
  'doc.text': 'article',
  'doc.text.fill': 'article',
  'note.text': 'notes',
  'paperclip': 'attach-file',
  'list.bullet': 'list',
  
  // Settings & System
  'bell': 'notifications-none',
  'bell.fill': 'notifications',
  'lock.fill': 'lock',
  'lock.shield': 'security',
  'lock.shield.fill': 'security',
  'info.circle': 'info-outline',
  'info.circle.fill': 'info',
  'questionmark.circle': 'help-outline',
  'questionmark.circle.fill': 'help',
  'exclamationmark.triangle': 'warning',
  'exclamationmark.triangle.fill': 'warning',
  
  // Media
  'camera': 'camera-alt',
  'camera.fill': 'camera-alt',
  'qrcode': 'qr-code',
  'chart.bar.fill': 'bar-chart',
  'circle.lefthalf.filled': 'contrast',
  'qrcode.viewfinder': 'qr-code-scanner',
  
  // Objects
  'cart.fill': 'shopping-cart',
  'fork.knife': 'restaurant',
  
  // Places
  'airplane': 'flight',
  'car.fill': 'directions-car',
  
  // Buildings
  'briefcase.fill': 'work',
  
  // Nature & Misc
  'heart.fill': 'favorite',
  
  // Arrows & Indicators
  'arrow.clockwise': 'refresh',
  'arrow.trianglehead.2.clockwise': 'sync',
  
  // Misc
  'rectangle.portrait.and.arrow.right': 'logout',
  'gamecontroller.fill': 'sports-esports',
  'clock': 'schedule',
  'clock.fill': 'schedule',
  'calendar': 'calendar-today',
  'bolt.fill': 'flash-on',
};

/**
 * An icon component that uses native SF Symbols on iOS, and Material Icons on Android and web.
 * This ensures a consistent look across platforms, and optimal resource usage.
 * Icon `name`s are based on SF Symbols and require manual mapping to Material Icons.
 */
export function IconSymbol({
  name,
  size = 24,
  color,
  style,
}: {
  name: IconSymbolName;
  size?: number;
  color: string | OpaqueColorValue;
  style?: StyleProp<TextStyle>;
}) {
  const mappedName = MAPPING[name] || 'help-outline';
  return <MaterialIcons color={color} size={size} name={mappedName} style={style} />;
}

import React from 'react';

/**
 * Swipe actions render off-screen until swiped on device. Render them here so
 * tests cover the swipe-only Delete path (no inline button).
 */
export default function ReanimatedSwipeable({
  children,
  renderRightActions,
}: {
  children?: React.ReactNode;
  renderRightActions?: (_progress: unknown, translation: { get: () => number }) => React.ReactNode;
}) {
  return React.createElement('div', null, renderRightActions?.(null, { get: () => -100 }), children);
}

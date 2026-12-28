import React from 'react';

export const View = ({ children }: { children?: React.ReactNode }) => React.createElement('div', null, children);

export const useAnimatedStyle = () => ({});

// `Reanimated.View` is used by the swipe action; expose it on the default export.
const Reanimated = Object.assign(
  ({ children }: { children?: React.ReactNode }) => React.createElement('div', null, children),
  { View },
);

export default Reanimated;

import React from 'react';
import { extensionHostRenderer } from './index.renderer';

/**
 * What another extension's renderer `activate` returned, for a component:
 * undefined while that extension is not running, and the component renders
 * again when it is switched on or off. `api.extensions.getExports` gives the
 * same value, but only at the moment it is called.
 */
export const useExtensionExports = <T = unknown>(
  extensionId: string,
): T | undefined => {
  const getExports = React.useCallback(
    () => extensionHostRenderer.getExports<T>(extensionId),
    [extensionId],
  );
  return React.useSyncExternalStore(
    extensionHostRenderer.subscribe,
    getExports,
    getExports,
  );
};

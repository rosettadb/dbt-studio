import React from 'react';
import { useLocation } from 'react-router-dom';
import {
  isNavigationItemActive,
  navigationItems,
} from '../../extensionHost/renderer/contributions.renderer';
import { useRegistry } from '../../extensionHost/renderer/registry.renderer';
import { reportOpenTool } from '../services/telemetry.service';

/**
 * Tells which sidebar item is on screen, so the time spent in each tool can
 * be counted. `toolOverRoute` is a tool that covers the screen of the route.
 */
export const useReportOpenTool = (toolOverRoute: string | null) => {
  const { pathname } = useLocation();
  const items = useRegistry(navigationItems);
  const tool =
    toolOverRoute ??
    items.find((item) => isNavigationItemActive(item, pathname))?.id ??
    'other';

  React.useEffect(() => {
    reportOpenTool(tool);
  }, [tool]);

  React.useEffect(() => () => reportOpenTool(null), []);
};

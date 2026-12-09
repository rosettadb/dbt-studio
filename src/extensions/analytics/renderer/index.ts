import type {
  ExtensionRendererApi,
  ExtensionRendererModule,
} from '../../../extensionApi/renderer';
import AnalyticsScreen from './AnalyticsScreen';
import {
  analyticsDashboardCard,
  analyticsNavigationItem,
} from './contributions';
import { ipc } from './ipc';

/**
 * UI half of the Analytics extension: the Analytics screen with its sidebar
 * entry and Home card.
 */
const activate = (api: ExtensionRendererApi): void => {
  // The extension's own code reaches the main process through `api.ipc`.
  ipc.bind(api.ipc);

  api.navigation.addItem(analyticsNavigationItem);

  api.screens.add({
    id: 'analytics',
    paths: ['analytics'],
    Component: AnalyticsScreen,
    assistant: true,
  });

  api.dashboard.addCard(analyticsDashboardCard);
};

export const analyticsRenderer: ExtensionRendererModule = { activate };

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
import { analyticsChatScope } from './analyticsChat';
import { analyticsToolCalls } from './analyticsToolCalls';
import { analyticsPageChatWidget } from './analyticsChatWidget';
import { bindAnalyticsPageBridge } from './analyticsEditorBridge.service';
import { listenToAnalyticsAgentWork } from './agentAnalyticsWork';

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

  // The assistant of the screen: its badge and when it can be used.
  api.ai.chat.addScope(analyticsChatScope);
  // How the chat shows the calls of the Analytics page tools.
  analyticsToolCalls.forEach((renderer) =>
    api.ai.chat.renderers.addToolCall({
      ...renderer,
      navigationItemId: analyticsNavigationItem.id,
    }),
  );
  // In the full-window chat: the card of a page a call read, wrote or
  // ran, with the page rendered in the side panel.
  api.ai.chat.widgets.add(analyticsPageChatWidget);

  // The agent's way to a page that is open in this window: its tools ask
  // here first, and work on the stored page when it is not open.
  bindAnalyticsPageBridge(api);

  // A page the AI assistant created or worked on is where the sidebar entry
  // opens next, until the user opened it.
  listenToAnalyticsAgentWork();
};

export const analyticsRenderer: ExtensionRendererModule = { activate };

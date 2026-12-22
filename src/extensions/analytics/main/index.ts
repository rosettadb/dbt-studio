import type {
  ExtensionMainApi,
  ExtensionMainModule,
} from '../../../extensionApi/main';
import { toDisposable } from '../../../extensionApi/shared';
import AgentService from '../../../extensionApi/studioMain/agentService';
import { registerAnalyticsPagesHandlers } from './analyticsPagesHandlers';
import { registerStaticSiteHandlers } from './staticSiteHandlers';
import { createAnalyticsAgent } from './analyticsAgent';
import { bindAnalyticsBridge } from './analyticsAgentBridge';
import { clearStoredPageRuns } from './analyticsPageRun';
import { bindDbtTools } from './dbtTools';
import { analyticsPagesToolset } from './analyticsToolset';
import {
  analyticsLibraryRoot,
  stopWatchingLibraries,
} from './analyticsPages.service';

/**
 * Main-process half of the Analytics extension: the Analytics pages of each
 * connection, their export as a static site, and the AI agent of the
 * Analytics screen.
 */
const activate = (api: ExtensionMainApi): void => {
  // The dbt tools of a linked dbt project come from the dbt extension.
  bindDbtTools(api);
  // The agent reaches a page that is open in a window through `api.bridge`.
  bindAnalyticsBridge(api);

  registerAnalyticsPagesHandlers(api);
  registerStaticSiteHandlers(api);
  // The pages are files under userData/analytics: a factory reset deletes
  // them, and the folder watchers stop with the extension.
  api.subscriptions.push(
    api.factoryReset.addTargets(() => {
      stopWatchingLibraries();
      return [{ category: 'Analytics pages', target: analyticsLibraryRoot() }];
    }),
    toDisposable(stopWatchingLibraries),
  );

  // The assistant of the Analytics screen, and its tools for the pages
  // (which Studio's other agents can be given too).
  api.ai.tools.add(analyticsPagesToolset);
  api.ai.agents.add('analytics', (base, context) =>
    createAnalyticsAgent(base, {
      connectionMeta: context.connectionMeta,
      connectionId: context.connectionId,
      pageId: context.pageId,
      enabledTools: context.enabledTools,
      skills: context.skills,
      conversationId: context.conversationId,
      toolMode: context.toolMode,
    }),
  );
  // What the agent ran on stored pages is forgotten with the extension, and
  // with the data of a factory reset.
  api.subscriptions.push(
    toDisposable(clearStoredPageRuns),
    toDisposable(AgentService.onFactoryReset(clearStoredPageRuns)),
  );
};

export const analyticsMain: ExtensionMainModule = { activate };

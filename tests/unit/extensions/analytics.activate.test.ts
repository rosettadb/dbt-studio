import { ipcMain } from 'electron';
import { ExtensionHostRenderer } from '../../../src/extensionHost/renderer/ExtensionHost.renderer';
import { AnalyticsPagesService } from '../../../src/extensions/analytics/renderer/analyticsPages.service';
import { ExtensionHostMain } from '../../../src/extensionHost/main/ExtensionHost.main';
import {
  dashboardCards,
  navigationItems,
  screens,
  workspaceTabRegistry,
} from '../../../src/extensionHost/renderer/contributions.renderer';
import {
  chatScopes,
  chatToolWidgets,
} from '../../../src/renderer/components/chat/contributions/registry';
import { parseExtensionManifest } from '../../../src/extensionHost/shared/manifest.shared';
import { analyticsManifest } from '../../../src/extensions/analytics/manifest.shared';
import { analyticsRenderer } from '../../../src/extensions/analytics/renderer';
import { analyticsMain } from '../../../src/extensions/analytics/main';
import { registerAnalyticsEditorBridge } from '../../../src/extensions/analytics/renderer/analyticsEditorBridge.service';
import { clearStoredPageRuns } from '../../../src/extensions/analytics/main/analyticsPageRun';
import AgentService from '../../../src/main/services/agent.service';
import { createAnalyticsAgent } from '../../../src/extensions/analytics/main/analyticsAgent';
import { getScreenAgent } from '../../../src/main/services/ai/agents/screenAgents';
import { listAiToolsets } from '../../../src/main/services/ai/agents/aiToolsets';

// ESM-only packages somewhere below the Analytics components; not under test.
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-raw', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);
jest.mock('rehype-sanitize', () => () => undefined);
// The assistant pane has its own tests and does not load under jest as is.
jest.mock('../../../src/renderer/components/chat', () => ({
  ChatWindow: () => null,
}));
// The markdown text of a page builds on those packages at load.
jest.mock(
  '../../../src/extensions/analytics/renderer/bi/markdown/MarkdownText',
  () => jest.requireActual('../renderer/analytics/bi/markdownTextMock'),
);
// The agent itself is built from the AI SDK; not under test here.
jest.mock('../../../src/extensions/analytics/main/analyticsAgent', () => ({
  createAnalyticsAgent: jest.fn(async () => 'the analytics agent'),
}));
// Studio's agent runtime has its own tests; here only what the extension
// asks of it matters.
jest.mock('../../../src/main/services/agent.service', () => ({
  __esModule: true,
  default: {
    onFactoryReset: jest.fn(() => () => undefined),
    getAgentContext: jest.fn(),
  },
}));
// The Analytics pages store has its own tests.
jest.mock(
  '../../../src/extensions/analytics/main/analyticsPages.service',
  () => ({
    AnalyticsPagesService: {},
  }),
);
// Running the queries of a stored page has its own tests.
jest.mock('../../../src/extensions/analytics/main/analyticsPageRun', () => ({
  runStoredPage: jest.fn(),
  getStoredPageRun: jest.fn(),
  clearStoredPageRuns: jest.fn(),
}));
// The static site export has its own tests; here only its channels matter.
jest.mock('../../../src/extensions/analytics/main/staticSite.service', () => ({
  StaticSiteService: {},
}));
jest.mock(
  '../../../src/extensions/analytics/main/staticSitePublish.service',
  () => ({ StaticSitePublishService: {} }),
);

const description = (state: 'active' | 'disabled') => {
  const parsed = parseExtensionManifest(analyticsManifest);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return {
    id: 'rosetta.analytics',
    manifest: parsed.manifest,
    source: 'builtin' as const,
    enabled: state === 'active',
    state,
  };
};

describe('Analytics extension', () => {
  it('has a valid manifest', () => {
    expect(parseExtensionManifest(analyticsManifest)).toMatchObject({
      ok: true,
    });
  });

  it('adds its sidebar entry, screen and Home card, and takes them back', async () => {
    const host = new ExtensionHostRenderer();
    host.registerBuiltin(analyticsManifest, analyticsRenderer);

    await host.apply([description('active')]);

    expect(navigationItems.get('analytics')).toMatchObject({
      path: '/app/analytics',
      label: 'Analytics',
      testId: 'nav-item-analytics',
      // Right under Notebooks (400), before Object Explorer (500)
      order: 450,
    });
    expect(screens.get('analytics')).toMatchObject({
      paths: ['analytics'],
      // The top bar shows the AI assistant button on this screen
      assistant: true,
    });
    // Analytics is its own screen now, not a tab of the SQL Editor or
    // Notebooks screens.
    expect(workspaceTabRegistry('sql').get('analytics')).toBeUndefined();
    expect(workspaceTabRegistry('notebooks').get('analytics')).toBeUndefined();
    expect(dashboardCards.get('analytics')).toMatchObject({
      title: 'Analytics',
      category: 'BI & Viz',
      // Fourth: after the SQL Editor (300), before Data Lake (500)
      order: 400,
    });

    // How its assistant presents itself: it works on an open page of a
    // picked connection, under Studio's own empty-chat text.
    const chat = { scope: 'analytics', toolMode: 'agent', isStreaming: false };
    // The card of a page in the full-window chat
    expect(chatToolWidgets.list().map((widget) => widget.id)).toContain(
      'analytics.page-card',
    );

    const scope = chatScopes.get('analytics');
    expect(scope?.badge).toMatchObject({ label: 'ANALYTICS' });
    expect(scope?.badge?.tooltip({ ...chat } as never)).toBe(
      'Analytics — page + connection tools (no dbt project linked)',
    );
    expect(scope?.emptyState).toBeUndefined();
    expect(scope?.disabledReason?.({ ...chat } as never)).toBe(
      'Select a connection to start AI Agent',
    );
    expect(
      scope?.disabledReason?.({ ...chat, connectionId: 'c1' } as never),
    ).toBe('Select an analytics page to start AI Agent');
    expect(
      scope?.disabledReason?.({
        ...chat,
        connectionId: 'c1',
        pageId: 'p1',
      } as never),
    ).toBeNull();

    // Its own code reaches the main process through `api.ipc`, bound when
    // the extension is activated.
    const invoke = jest
      .spyOn(window.electron.ipcRenderer, 'invoke')
      .mockResolvedValue([] as never);
    await AnalyticsPagesService.list('c1');
    expect(invoke).toHaveBeenCalledWith('analyticsPages:list', 'c1');
    invoke.mockRestore();

    await host.apply([description('disabled')]);

    expect(navigationItems.get('analytics')).toBeUndefined();
    expect(screens.get('analytics')).toBeUndefined();
    expect(dashboardCards.get('analytics')).toBeUndefined();
    expect(chatScopes.get('analytics')).toBeUndefined();
    expect(chatToolWidgets.list().map((widget) => widget.id)).not.toContain(
      'analytics.page-card',
    );
  });

  it('answers the agent about the Analytics pages that are open in the window', async () => {
    const ipcRenderer = window.electron.ipcRenderer as unknown as {
      on: jest.Mock;
      invoke: jest.Mock;
    };
    ipcRenderer.on.mockClear();
    ipcRenderer.invoke.mockReset();
    ipcRenderer.invoke.mockResolvedValue([description('active')]);
    const host = new ExtensionHostRenderer();
    host.registerBuiltin(analyticsManifest, analyticsRenderer);
    await host.start();
    // What the main half asks over `api.bridge` arrives here.
    const onBridgeRequest = ipcRenderer.on.mock.calls.find(
      ([channel]) => channel === 'extensions:bridge:request',
    )[1];
    const ask = async (requestId: string, pageId: string) => {
      ipcRenderer.invoke.mockClear();
      await onBridgeRequest({
        requestId,
        extensionId: 'rosetta.analytics',
        operation: 'page',
        payload: { connectionId: 'c1', pageId, op: 'read' },
      });
      await Promise.resolve();
      return ipcRenderer.invoke.mock.calls;
    };

    // No page is open: it says so at once, so the agent's tools work on the
    // stored page instead of waiting.
    expect(await ask('r1', 'p1')).toEqual([
      [
        'extensions:bridge:response',
        { requestId: 'r1', success: true, data: { open: false } },
      ],
    ]);

    // The editor of a page that is open answers for that page.
    const unregister = registerAnalyticsEditorBridge(
      { connectionId: 'c1', pageId: 'p1' },
      {
        getContent: () => '# Live',
        setContent: jest.fn(),
        runQueries: jest.fn(),
        getResults: jest.fn(),
      },
    );
    expect(await ask('r2', 'p1')).toEqual([
      [
        'extensions:bridge:response',
        {
          requestId: 'r2',
          success: true,
          data: { open: true, data: { markdownContent: '# Live' } },
        },
      ],
    ]);
    unregister();

    // Switched off, the window has nothing to answer with.
    await host.apply([description('disabled')]);
    expect(await ask('r3', 'p1')).toEqual([]);
  });

  it('opens the Analytics screen from the Home card', async () => {
    const host = new ExtensionHostRenderer();
    host.registerBuiltin(analyticsManifest, analyticsRenderer);
    await host.apply([description('active')]);

    const navigate = jest.fn();
    const openSidebar = jest.fn();
    dashboardCards
      .get('analytics')
      ?.onSelect?.({ navigate, openSidebar, hasProjects: false });

    expect(openSidebar).toHaveBeenCalled();
    expect(navigate).toHaveBeenCalledWith('/app/analytics');

    await host.apply([description('disabled')]);
  });

  it('answers the Analytics page and static site channels from its main half', async () => {
    (ipcMain.handle as jest.Mock).mockClear();
    const host = new ExtensionHostMain({ studioVersion: '1.7.8' });
    host.registerBuiltin(analyticsManifest, analyticsMain);

    await host.start();

    expect(host.list()).toMatchObject([
      { id: 'rosetta.analytics', state: 'active' },
    ]);
    expect(
      (ipcMain.handle as jest.Mock).mock.calls.map(([channel]) => channel),
    ).toEqual([
      'analyticsPages:list',
      'analyticsPages:get',
      'analyticsPages:create',
      'analyticsPages:update',
      'analyticsPages:delete',
      'analyticsPages:listFolders',
      'analyticsPages:createFolder',
      'analyticsPages:renameFolder',
      'analyticsPages:deleteFolder',
      'analyticsPages:storageInfo',
      'analyticsPages:revealLibrary',
      'analytics:static-site:build',
      'analytics:static-site:open-folder',
      'analytics:static-site:open-preview',
      'analytics:static-site:get-state',
      'analytics:static-site:pick-folder',
      'analytics:static-site:get-default-path',
      'analytics:static-site:folder-exists',
      'analytics:static-site:delete-build',
      'analytics:static-site:get-published',
      'analytics:static-site:publish',
      'analytics:static-site:open-published',
      // Nothing for the agent: it reaches an open page through `api.bridge`
    ]);

    // The AI agent of the Analytics screen
    const base: any = { model: 'm' };
    const context: any = {
      conversationId: 3,
      toolMode: 'agent',
      connectionMeta: { name: 'c', type: 'duckdb' },
      connectionId: 'c1',
      pageId: 'p1',
      notebookId: undefined,
      enabledTools: {},
      disabledTools: [],
      skills: '',
    };
    await expect(getScreenAgent('analytics')?.(base, context)).resolves.toBe(
      'the analytics agent',
    );
    expect(createAnalyticsAgent).toHaveBeenCalledWith(base, {
      connectionMeta: context.connectionMeta,
      connectionId: 'c1',
      pageId: 'p1',
      enabledTools: {},
      skills: '',
      conversationId: 3,
      toolMode: 'agent',
    });

    // Its tools for the Analytics pages, which any agent of Studio can be
    // given.
    const [toolset] = listAiToolsets();
    expect(toolset.id).toBe('analytics.pages');
    expect(
      toolset.tools.filter((info) => info.readOnly).map((info) => info.name),
    ).toEqual([
      'analytics_active_page_read',
      'analytics_active_page_get_results',
      'analytics_pages_list',
      'analytics_page_db_read',
    ]);
    // Every tool it names is one it builds, and the other way round.
    expect(
      Object.keys(
        await toolset.createTools({ conversationId: 3, studioAgent: true }),
      ).sort(),
    ).toEqual(toolset.tools.map((info) => info.name).sort());

    // What it ran on stored pages for the agent is forgotten on a factory
    // reset, and when the extension is switched off.
    expect(AgentService.onFactoryReset).toHaveBeenCalledWith(
      clearStoredPageRuns,
    );
    expect(clearStoredPageRuns).not.toHaveBeenCalled();

    await host.deactivateAll();
    expect(clearStoredPageRuns).toHaveBeenCalledTimes(1);
    expect(getScreenAgent('analytics')).toBeUndefined();
    expect(listAiToolsets()).toEqual([]);
  });
});

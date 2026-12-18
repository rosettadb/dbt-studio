import { ipcMain } from 'electron';
import { ExtensionHostRenderer } from '../../../src/extensionHost/renderer/ExtensionHost.renderer';
import { SavedQueriesService } from '../../../src/extensions/sql/renderer/savedQueries.service';
import { ExtensionHostMain } from '../../../src/extensionHost/main/ExtensionHost.main';
import {
  dashboardCards,
  navigationItems,
  screens,
  slotRegistry,
} from '../../../src/extensionHost/renderer/contributions.renderer';
import {
  chatCodeBlockRenderers,
  chatScopes,
  chatToolCallRenderers,
  chatToolWidgets,
  findCodeBlockRenderer,
  findToolWidget,
} from '../../../src/renderer/components/chat/contributions/registry';
import { STUDIO_SLOTS } from '../../../src/extensionApi/renderer';
import type { SqlRendererExports } from '../../../src/extensionApi/sql';
import { listTerminalPanels } from '../../../src/renderer/components/terminal/panels/registry';
import {
  registerFallbackFileView,
  resolveFileView,
} from '../../../src/renderer/components/fileViews/registry';
import { parseExtensionManifest } from '../../../src/extensionHost/shared/manifest.shared';
import { sqlManifest } from '../../../src/extensions/sql/manifest.shared';
import { sqlRenderer } from '../../../src/extensions/sql/renderer';
import { sqlMain } from '../../../src/extensions/sql/main';
import { createSqlAgent } from '../../../src/extensions/sql/main/sqlAgent';
import { getScreenAgent } from '../../../src/main/services/ai/agents/screenAgents';
import { listAiToolsets } from '../../../src/main/services/ai/agents/aiToolsets';
import { getSqlEditorLink } from '../../../src/main/services/ai/tools/studio/sqlEditorLink';
import { AgentQueryRunsService } from '../../../src/main/services/ai/agentQueryRuns.service';
import AgentService from '../../../src/main/services/agent.service';
import { registerSqlEditorBridge } from '../../../src/extensions/sql/renderer/editorBridge.service';

// ESM-only packages somewhere below Studio's components; not under test.
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-raw', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);
jest.mock('rehype-sanitize', () => () => undefined);
// The assistant pane has its own tests and does not load under jest as is.
jest.mock('../../../src/renderer/components/chat', () => ({
  ChatWindow: () => null,
}));
// The agent itself is built from the AI SDK; not under test here.
jest.mock('../../../src/extensions/sql/main/sqlAgent', () => ({
  createSqlAgent: jest.fn(async () => 'the sql agent'),
}));
// Nor are the tools of the open editor: only that Studio knows about them.
jest.mock('../../../src/extensions/sql/main/monaco.tools', () => ({
  createStudioMonacoTools: jest.fn(
    (conversationId: number, defaults: { connectionId?: string }) => ({
      studio_monaco_read: `read for conversation ${conversationId} on ${defaults.connectionId}`,
    }),
  ),
}));
// The running chats are Studio's; here only the window of one is asked for.
jest.mock('../../../src/main/services/agent.service', () => ({
  __esModule: true,
  default: { getAgentContext: jest.fn() },
}));
// The saved queries are kept in Studio's JSON store.
jest.mock('../../../src/main/database', () => ({
  __esModule: true,
  default: { getField: jest.fn(), updateField: jest.fn() },
}));

// Studio's plain editor, which takes what no other view does.
registerFallbackFileView({
  id: 'plain',
  matches: () => true,
  Component: () => null,
});

const description = (state: 'active' | 'disabled') => {
  const parsed = parseExtensionManifest(sqlManifest);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return {
    id: 'rosetta.sql',
    manifest: parsed.manifest,
    source: 'builtin' as const,
    enabled: state === 'active',
    state,
  };
};

describe('SQL Editor extension', () => {
  it('has a valid manifest', () => {
    expect(parseExtensionManifest(sqlManifest)).toMatchObject({ ok: true });
  });

  it('adds its sidebar entry, screen and Home card, and takes them back', async () => {
    const host = new ExtensionHostRenderer();
    host.registerBuiltin(sqlManifest, sqlRenderer);

    await host.apply([description('active')]);

    expect(navigationItems.get('sql')).toMatchObject({
      path: '/app/sql',
      label: 'SQL Editor',
      testId: 'nav-item-sql',
      // Third: after Project (200), before Notebooks (400)
      order: 300,
    });
    expect(screens.get('sql')).toMatchObject({
      paths: ['sql'],
      // The top bar shows the AI assistant button on this screen
      assistant: true,
      redirects: [{ from: 'data-lake/history', to: '/app/sql' }],
    });
    expect(dashboardCards.get('sql-editor')).toMatchObject({
      title: 'SQL Editor',
      path: '/app/sql',
      order: 300,
    });

    // How its assistant presents itself, and how the chat shows the tool
    // that writes into the open editor.
    expect(chatScopes.get('sql')).toMatchObject({
      badge: { label: 'SQL' },
      emptyState: { title: 'SQL Agent Ready' },
    });
    expect(chatScopes.get('sql')?.disabledReason).toBeUndefined();
    expect(chatToolCallRenderers.get('sql.editor-update')?.tools).toEqual([
      'studio_monaco_update',
    ]);
    expect(chatToolCallRenderers.get('sql.editor-read')?.tools).toEqual([
      'studio_monaco_read',
    ]);
    // Their icon in the sidebar gets the dot of new work: writing into the
    // editor is news, reading it is not.
    expect(chatToolCallRenderers.get('sql.editor-update')?.kind).toBe('write');
    expect(chatToolCallRenderers.get('sql.editor-read')?.kind).toBe('read');
    expect(
      chatToolCallRenderers.get('sql.editor-update')?.navigationItemId,
    ).toBe('sql');
    expect(chatToolCallRenderers.get('sql.editor-read')?.navigationItemId).toBe(
      'sql',
    );

    // In the full-window chat a query is a card with Run and "Open in SQL
    // Editor": under the calls of the query tools, and for the SQL an
    // answer shows in a code block.
    const workspaceChat = {
      scope: 'studio',
      toolMode: 'agent' as const,
      isStreaming: false,
    };
    const sqlChat = { ...workspaceChat, scope: 'sql' };
    expect(chatToolWidgets.get('sql.query-card')?.tools).toEqual([
      'studio_sql_query',
      'studio_ducklake_query',
      'studio_monaco_update',
    ]);
    expect(
      findToolWidget(chatToolWidgets.list(), 'studio_sql_query', workspaceChat)
        ?.id,
    ).toBe('sql.query-card');
    expect(
      findToolWidget(chatToolWidgets.list(), 'studio_monaco_update', sqlChat),
    ).toBeUndefined();
    expect(
      findCodeBlockRenderer(chatCodeBlockRenderers.list(), 'sql', workspaceChat)
        ?.id,
    ).toBe('sql.code-block');
    expect(
      findCodeBlockRenderer(chatCodeBlockRenderers.list(), 'sql', sqlChat),
    ).toBeUndefined();

    // Its own code reaches the main process through `api.ipc`, bound when
    // the extension is activated.
    const invoke = jest
      .spyOn(window.electron.ipcRenderer, 'invoke')
      .mockResolvedValue([] as never);
    await SavedQueriesService.list('c1');
    expect(invoke).toHaveBeenCalledWith('savedQueries:list', 'c1');
    invoke.mockRestore();

    await host.apply([description('disabled')]);

    expect(navigationItems.get('sql')).toBeUndefined();
    expect(screens.get('sql')).toBeUndefined();
    expect(dashboardCards.get('sql-editor')).toBeUndefined();
    expect(chatScopes.get('sql')).toBeUndefined();
    expect(chatToolCallRenderers.get('sql.editor-update')).toBeUndefined();
    expect(chatToolCallRenderers.get('sql.editor-read')).toBeUndefined();
    expect(chatToolWidgets.get('sql.query-card')).toBeUndefined();
    expect(chatCodeBlockRenderers.get('sql.code-block')).toBeUndefined();
  });

  it('takes the .sql files of a project, with the Data section and the SQL RESULTS tab, and gives them back', async () => {
    const host = new ExtensionHostRenderer();
    host.registerBuiltin(sqlManifest, sqlRenderer);
    const sqlTab = { path: '/projects/shop/queries/top.sql' } as any;
    const context = { project: { type: 'analytics' } as any };
    const dataSection = () =>
      slotRegistry(STUDIO_SLOTS.projectExplorerFooter).get(
        'dbt.project-data-section',
      );
    const resultsPanel = () =>
      listTerminalPanels().find((panel) => panel.id === 'dbt.plainSqlResults');

    await host.apply([description('active')]);

    // A .sql file opens in the SQL Editor's view; any other file does not.
    expect(resolveFileView(sqlTab, context).id).toBe('sql.file');
    expect(
      resolveFileView({ path: '/projects/shop/README.md' } as any, context).id,
    ).toBe('plain');
    // The connection picker under the file tree, in every kind of project,
    // and the results right after Studio's Query Results (500). Their ids
    // are from when the dbt extension had them.
    expect(dataSection()).toMatchObject({ order: 100 });
    expect(dataSection()?.when).toBeUndefined();
    expect(resultsPanel()).toMatchObject({ label: 'SQL RESULTS', order: 550 });

    // What other extensions build on: its editor of a .sql file.
    const sql = host.getExports<SqlRendererExports>('rosetta.sql');
    expect(sql?.apiVersion).toBe(1);
    expect(typeof sql?.FileEditor).toBe('function');

    await host.apply([description('disabled')]);

    // Without it a .sql file is plain text again.
    expect(resolveFileView(sqlTab, context).id).toBe('plain');
    expect(dataSection()).toBeUndefined();
    expect(resultsPanel()).toBeUndefined();
    expect(host.getExports('rosetta.sql')).toBeUndefined();
  });

  it('answers the saved-query channels from its main half', async () => {
    (ipcMain.handle as jest.Mock).mockClear();
    const host = new ExtensionHostMain({ studioVersion: '1.7.8' });
    host.registerBuiltin(sqlManifest, sqlMain);

    await host.start();

    expect(host.list()).toMatchObject([{ id: 'rosetta.sql', state: 'active' }]);
    expect(
      (ipcMain.handle as jest.Mock).mock.calls.map(([channel]) => channel),
    ).toEqual([
      // Where the editor pushes the outcome of a run, for the agents.
      'sql:agent:query-run-result',
      'savedQueries:list',
      'savedQueries:create',
      'savedQueries:update',
      'savedQueries:delete',
    ]);

    await host.deactivateAll();
  });

  it('links the open editor of the chat window to the query tools of Studio, and takes the link back', async () => {
    (ipcMain.handle as jest.Mock).mockClear();
    const host = new ExtensionHostMain({ studioVersion: '1.7.8' });
    host.registerBuiltin(sqlManifest, sqlMain);
    await host.start();

    const link = getSqlEditorLink();
    expect(link).toBeDefined();

    // The window of the chat is the one that is asked, over `api.bridge`.
    const chatWindow = { send: jest.fn(), isDestroyed: () => false };
    (AgentService.getAgentContext as jest.Mock).mockReturnValue({
      event: { sender: chatWindow },
    });
    const answerWith = (data: unknown) => {
      const [, request] = chatWindow.send.mock.calls.at(-1) as [string, any];
      host.resolveBridgeResponse({
        requestId: request.requestId,
        success: true,
        data,
      });
      return request;
    };

    const shown = link!.show({
      conversationId: 7,
      connectionId: 'c1',
      sql: 'select 1',
    });
    expect(chatWindow.send).toHaveBeenCalledWith(
      'extensions:bridge:request',
      expect.objectContaining({
        extensionId: 'rosetta.sql',
        operation: 'editor',
        payload: { op: 'show', connectionId: 'c1', args: { sql: 'select 1' } },
      }),
    );
    answerWith({ open: true, data: { applied: true } });
    await expect(shown).resolves.toBe(true);

    // No editor open for the connection: the tool runs the SQL itself.
    const ran = link!.run({
      conversationId: 7,
      connectionId: 'c2',
      sql: 'select 1',
    });
    expect(answerWith({ open: false }).payload).toEqual({
      op: 'run',
      connectionId: 'c2',
      args: { sql: 'select 1' },
    });
    await expect(ran).resolves.toBe(false);

    const snapshot = {
      status: 'empty',
      columns: ['id'],
      rows: [],
      totalRowCount: 0,
    };
    const results = link!.results({ conversationId: 7, maxRows: 5 });
    expect(answerWith({ open: true, data: snapshot }).payload).toEqual({
      op: 'results',
      args: { tabId: undefined, maxRows: 5 },
    });
    await expect(results).resolves.toEqual(snapshot);

    // A chat without a window has no editor: nothing is asked.
    chatWindow.send.mockClear();
    (AgentService.getAgentContext as jest.Mock).mockReturnValue(null);
    await expect(
      link!.show({ conversationId: 8, connectionId: 'c1', sql: 'select 1' }),
    ).resolves.toBe(false);
    await expect(
      link!.results({ conversationId: 8, maxRows: 5 }),
    ).resolves.toBeUndefined();
    expect(chatWindow.send).not.toHaveBeenCalled();

    // What the editor pushes after a run is kept for the agent's result tool.
    const store = jest
      .spyOn(AgentQueryRunsService, 'storeRunResult')
      .mockImplementation(() => undefined);
    const pushHandler = (ipcMain.handle as jest.Mock).mock.calls.find(
      ([channel]) => channel === 'sql:agent:query-run-result',
    )?.[1];
    await pushHandler({}, { snapshot, pushedAt: 42 });
    expect(store).toHaveBeenCalledWith(snapshot, 42);
    store.mockRestore();

    await host.deactivateAll();
    expect(getSqlEditorLink()).toBeUndefined();
  });

  it('answers for the editor that is open in its window, and says so when none is', async () => {
    const host = new ExtensionHostRenderer();
    host.registerBuiltin(sqlManifest, sqlRenderer);
    await host.apply([description('active')]);

    const invoke = jest
      .spyOn(window.electron.ipcRenderer, 'invoke')
      .mockResolvedValue(undefined as never);
    const ask = async (payload: unknown) => {
      invoke.mockClear();
      await (host as any).answerBridge({
        requestId: 'r1',
        extensionId: 'rosetta.sql',
        operation: 'editor',
        payload,
      });
      return invoke.mock.calls.find(
        ([channel]) => channel === 'extensions:bridge:response',
      )?.[1];
    };

    // No editor mounted for the connection: answered at once.
    expect(await ask({ op: 'read', connectionId: 'c1' })).toEqual({
      requestId: 'r1',
      success: true,
      data: { open: false },
    });

    let content = 'select 1;';
    const unregister = registerSqlEditorBridge('c1', {
      getContent: () => content,
      setContent: (next) => {
        content = next;
      },
    });
    expect(await ask({ op: 'read', connectionId: 'c1' })).toMatchObject({
      success: true,
      data: { open: true, data: { content: 'select 1;' } },
    });
    // The editor of another connection is not this one.
    expect(await ask({ op: 'read', connectionId: 'c2' })).toMatchObject({
      data: { open: false },
    });
    unregister();

    await host.apply([description('disabled')]);
    invoke.mockRestore();
  });

  it('provides the AI agent of the SQL Editor screen, and takes it back', async () => {
    const host = new ExtensionHostMain({ studioVersion: '1.7.8' });
    host.registerBuiltin(sqlManifest, sqlMain);
    await host.start();
    expect(host.list()).toMatchObject([{ id: 'rosetta.sql', state: 'active' }]);

    const base: any = { model: 'm' };
    const context: any = {
      conversationId: 7,
      toolMode: 'chat',
      connectionMeta: { name: 'c', type: 'postgres' },
      connectionId: 'c1',
      enabledTools: { readFile: true },
      disabledTools: [],
      skills: 'skills',
    };
    await expect(getScreenAgent('sql')?.(base, context)).resolves.toBe(
      'the sql agent',
    );
    expect(createSqlAgent).toHaveBeenCalledWith(base, {
      connectionMeta: context.connectionMeta,
      enabledTools: context.enabledTools,
      skills: 'skills',
      conversationId: 7,
      toolMode: 'chat',
    });

    // Its tools for the open editor, which any agent of Studio can be given.
    const [toolset] = listAiToolsets();
    expect(toolset.id).toBe('sql.editor');
    expect(toolset.tools.map((info) => [info.name, info.readOnly])).toEqual([
      ['studio_monaco_read', true],
      ['studio_monaco_update', false],
    ]);
    expect(
      await toolset.createTools({ conversationId: 7, connectionId: 'c1' }),
    ).toEqual({
      studio_monaco_read: 'read for conversation 7 on c1',
    });

    await host.deactivateAll();
    expect(getScreenAgent('sql')).toBeUndefined();
    expect(listAiToolsets()).toEqual([]);
  });
});

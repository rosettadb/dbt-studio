import { ipcMain } from 'electron';
import { ExtensionHostRenderer } from '../../../src/extensionHost/renderer/ExtensionHost.renderer';
import { notebooksService } from '../../../src/extensions/notebooks/renderer/notebooks.service';
import { ExtensionHostMain } from '../../../src/extensionHost/main/ExtensionHost.main';
import {
  dashboardCards,
  navigationItems,
  screens,
} from '../../../src/extensionHost/renderer/contributions.renderer';
import {
  chatScopes,
  chatToolCallRenderers,
  chatToolWidgets,
  findToolCallRenderer,
} from '../../../src/renderer/components/chat/contributions/registry';
import { parseExtensionManifest } from '../../../src/extensionHost/shared/manifest.shared';
import { notebooksManifest } from '../../../src/extensions/notebooks/manifest.shared';
import { notebooksRenderer } from '../../../src/extensions/notebooks/renderer';
import { notebooksMain } from '../../../src/extensions/notebooks/main';
import { createNotebooksAgent } from '../../../src/extensions/notebooks/main/notebooksAgent';
import { createStudioNotebooksTools } from '../../../src/extensions/notebooks/main/notebooks.tools';
import { createPythonNotebookTools } from '../../../src/extensions/notebooks/main/pythonNotebook.tools';
import { getScreenAgent } from '../../../src/main/services/ai/agents/screenAgents';
import { listAiToolsets } from '../../../src/main/services/ai/agents/aiToolsets';
import { emitWillDeleteConnection } from '../../../src/main/services/connectionEvents';
import { listNotebooksOfConnection } from '../../../src/main/services/notebookCatalog';

const mockShutdownAll = jest.fn(async () => undefined);
const mockArchive = jest.fn(async (..._args: unknown[]) => undefined);
const mockListNotebooks = jest.fn(async (..._args: unknown[]) => [
  { id: 'n1' },
]);

// ESM-only packages somewhere below Studio's components; not under test.
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-raw', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);
jest.mock('rehype-sanitize', () => () => undefined);
// The notebooks guide reads hints from the connection registry, which pulls
// in the AWS SDK that jest cannot load; not under test here.
jest.mock('../../../src/extensionApi/studioMain/connectionsRegistry', () => ({
  agentHintFor: jest.fn(() => ''),
}));
// The assistant pane has its own tests and does not load under jest as is.
jest.mock('../../../src/renderer/components/chat', () => ({
  ChatWindow: () => null,
}));
// The notebook stores, environments and kernels are Studio services with
// their own tests; here only the channels and the shutdown matter.
jest.mock('../../../src/extensions/notebooks/main/notebooks.service', () => ({
  NotebooksService: {
    archiveConnectionNotebooks: (...args: unknown[]) => mockArchive(...args),
    listNotebooks: (...args: unknown[]) => mockListNotebooks(...args),
  },
}));
jest.mock(
  '../../../src/extensions/notebooks/main/pythonNotebooks.service',
  () => ({
    __esModule: true,
    // Python notebooks are the ones whose id starts with `py-` here.
    default: {
      notebookExists: jest.fn(async (_connectionId: string, id: string) =>
        id.startsWith('py-'),
      ),
    },
  }),
);
jest.mock('../../../src/extensions/notebooks/main/notebookEnv.service', () => ({
  __esModule: true,
  default: {},
}));
jest.mock(
  '../../../src/extensions/notebooks/main/notebookKernel.service',
  () => ({
    __esModule: true,
    default: { shutdownAll: () => mockShutdownAll() },
  }),
);
jest.mock('../../../src/main/services/pythonRuntimes.service', () => ({
  __esModule: true,
  default: {},
}));

// The agent itself is built from the AI SDK; not under test here.
jest.mock('../../../src/extensions/notebooks/main/notebooksAgent', () => ({
  createNotebooksAgent: jest.fn(async () => 'the notebooks agent'),
}));
// Nor are the tools of a notebook (notebooks.tools.test.ts): only that
// Studio knows about them and gets the ones of the notebook's kind.
jest.mock('../../../src/extensions/notebooks/main/notebooks.tools', () => ({
  createStudioNotebooksTools: jest.fn(() => ({
    notebooks_get_state: { kind: 'sql', execute: jest.fn() },
  })),
}));
jest.mock(
  '../../../src/extensions/notebooks/main/pythonNotebook.tools',
  () => ({
    createPythonNotebookTools: jest.fn(() => ({
      notebooks_get_state: { kind: 'python', execute: jest.fn() },
    })),
  }),
);
// Listing and creating notebooks has its own tests
// (notebookLibrary.tools.test.ts).
jest.mock(
  '../../../src/extensions/notebooks/main/notebookLibrary.tools',
  () => ({
    createNotebookLibraryTools: jest.fn(() => ({
      notebooks_list: { execute: jest.fn() },
      notebooks_create: { execute: jest.fn() },
    })),
  }),
);
// Studio's agent runtime has its own tests; here only what the extension
// asks of it matters.
jest.mock('../../../src/main/services/agent.service', () => ({
  __esModule: true,
  default: {
    onFactoryReset: jest.fn(() => () => undefined),
    getAgentContext: jest.fn(),
  },
}));

const description = (state: 'active' | 'disabled') => {
  const parsed = parseExtensionManifest(notebooksManifest);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return {
    id: 'rosetta.notebooks',
    manifest: parsed.manifest,
    source: 'builtin' as const,
    enabled: state === 'active',
    state,
  };
};

describe('Notebooks extension', () => {
  it('has a valid manifest', () => {
    expect(parseExtensionManifest(notebooksManifest)).toMatchObject({
      ok: true,
    });
  });

  it('adds its sidebar entry, screen and Home card, and takes them back', async () => {
    const host = new ExtensionHostRenderer();
    host.registerBuiltin(notebooksManifest, notebooksRenderer);

    await host.apply([description('active')]);

    expect(navigationItems.get('notebooks')).toMatchObject({
      path: '/app/notebooks',
      label: 'Notebooks',
      testId: 'nav-item-notebooks',
      // Fourth: after the SQL Editor (300), before Object Explorer (500)
      order: 400,
    });
    expect(screens.get('notebooks')).toMatchObject({
      paths: ['notebooks'],
      // The top bar shows the AI assistant button on this screen
      assistant: true,
    });
    expect(dashboardCards.get('notebook')).toMatchObject({
      title: 'Notebook',
      category: 'Analytics',
      path: '/app/notebooks',
      // Second: after Projects (100), before the SQL Editor (300)
      order: 200,
    });

    // How its assistant presents itself: it works on an open notebook of
    // a picked connection.
    const chat = { scope: 'notebooks', toolMode: 'agent', isStreaming: false };
    // How the chat shows the calls of the notebook tools, and the card of a
    // cell under them in the full-window chat.
    expect(
      findToolCallRenderer(chatToolCallRenderers.list(), 'notebooks_cell_run')
        ?.id,
    ).toMatch(/^notebooks\./u);
    // When an answer ends, their icon in the sidebar shows what they did
    expect(
      findToolCallRenderer(chatToolCallRenderers.list(), 'notebooks_cell_run')
        ?.navigationItemId,
    ).toBe('notebooks');
    expect(chatToolWidgets.get('notebooks.cell-card')?.tools).toEqual([
      'notebooks_cell_add',
      'notebooks_cell_update',
      'notebooks_cell_run',
      'notebooks_cell_result',
    ]);

    const scope = chatScopes.get('notebooks');
    expect(scope).toMatchObject({
      badge: { label: 'NOTEBOOKS' },
      emptyState: { title: 'Notebook Agent Ready' },
    });
    expect(scope?.disabledReason?.({ ...chat } as never)).toBe(
      'Select a connection to start AI Agent',
    );
    expect(
      scope?.disabledReason?.({ ...chat, connectionId: 'c1' } as never),
    ).toBe('Select a notebook to start AI Agent');
    expect(
      scope?.disabledReason?.({
        ...chat,
        connectionId: 'c1',
        notebookId: 'n1',
      } as never),
    ).toBeNull();

    // Its own code reaches the main process through `api.ipc`, bound when
    // the extension is activated.
    const invoke = jest
      .spyOn(window.electron.ipcRenderer, 'invoke')
      .mockResolvedValue([] as never);
    await notebooksService.listNotebooks('c1');
    expect(invoke).toHaveBeenCalledWith('notebooks:list', 'c1');
    invoke.mockRestore();

    // What the agent asks a notebook that is open in this window comes in
    // over `api.bridge`: one operation per kind of notebook. A notebook
    // that is not open here is answered at once, so the main half goes on
    // with the stored notebook.
    // (What the host does with an `extensions:bridge:request` once started.)
    const onBridgeRequest = (request: unknown): Promise<void> =>
      (
        host as unknown as { answerBridge(request: unknown): Promise<void> }
      ).answerBridge(request);
    const answers = jest
      .spyOn(window.electron.ipcRenderer, 'invoke')
      .mockResolvedValue(undefined as never);
    await onBridgeRequest({
      requestId: 'r1',
      extensionId: 'rosetta.notebooks',
      operation: 'notebook',
      payload: { notebookId: 'nb1', op: 'state', args: {} },
    });
    await onBridgeRequest({
      requestId: 'r2',
      extensionId: 'rosetta.notebooks',
      operation: 'pythonNotebook',
      payload: { notebookId: 'py-1', op: 'state', args: {} },
    });
    expect(answers.mock.calls).toEqual([
      [
        'extensions:bridge:response',
        { requestId: 'r1', success: true, data: { open: false } },
      ],
      [
        'extensions:bridge:response',
        { requestId: 'r2', success: true, data: { open: false } },
      ],
    ]);
    answers.mockClear();

    await host.apply([description('disabled')]);

    // Switched off, the window has nothing to answer with
    await onBridgeRequest({
      requestId: 'r3',
      extensionId: 'rosetta.notebooks',
      operation: 'notebook',
      payload: { notebookId: 'nb1', op: 'state', args: {} },
    });
    expect(answers).not.toHaveBeenCalled();
    answers.mockRestore();

    expect(navigationItems.get('notebooks')).toBeUndefined();
    expect(screens.get('notebooks')).toBeUndefined();
    expect(dashboardCards.get('notebook')).toBeUndefined();
    expect(chatScopes.get('notebooks')).toBeUndefined();
    expect(
      findToolCallRenderer(chatToolCallRenderers.list(), 'notebooks_cell_run'),
    ).toBeUndefined();
    expect(chatToolWidgets.get('notebooks.cell-card')).toBeUndefined();
  });

  it('answers the notebook channels from its main half and stops the kernels with it', async () => {
    (ipcMain.handle as jest.Mock).mockClear();
    const host = new ExtensionHostMain({ studioVersion: '1.7.8' });
    host.registerBuiltin(notebooksManifest, notebooksMain);

    await host.start();

    expect(host.list()).toMatchObject([
      { id: 'rosetta.notebooks', state: 'active' },
    ]);
    const channels = (ipcMain.handle as jest.Mock).mock.calls.map(
      ([channel]) => channel as string,
    );
    // 18 SQL notebook channels, the 2 of a cell's card in the chat, 2
    // interpreter channels, 22 Python notebook ones. The agent has no
    // channel of its own: it reaches an open notebook through `api.bridge`.
    expect(channels).toHaveLength(44);
    expect(channels.filter((c) => c.startsWith('notebooks:'))).toHaveLength(20);
    expect(channels.filter((c) => c.startsWith('notebooks:chat:'))).toEqual([
      'notebooks:chat:cell-run',
      'notebooks:chat:cell-result',
    ]);
    expect(channels.filter((c) => c.startsWith('pythonRuntimes:'))).toEqual([
      'pythonRuntimes:list',
      'pythonRuntimes:install',
    ]);
    expect(
      channels.filter((c) => c.startsWith('pythonNotebooks:')),
    ).toHaveLength(22);

    expect(channels.filter((c) => c.startsWith('agent:'))).toEqual([]);

    // The AI agent of the Notebooks screen
    const base: any = { model: 'm' };
    const context: any = {
      conversationId: 5,
      toolMode: 'agent',
      connectionMeta: { name: 'c', type: 'duckdb' },
      connectionId: 'c1',
      notebookId: 'nb1',
      enabledTools: {},
      disabledTools: ['writeFile'],
      skills: '',
    };
    await expect(getScreenAgent('notebooks')?.(base, context)).resolves.toBe(
      'the notebooks agent',
    );
    expect(createNotebooksAgent).toHaveBeenCalledWith(base, {
      connectionMeta: context.connectionMeta,
      notebookId: 'nb1',
      connectionId: 'c1',
      enabledTools: {},
      disabledTools: ['writeFile'],
      skills: '',
      conversationId: 5,
      toolMode: 'agent',
    });

    // Its tools for notebooks and the cells of one, which any agent of
    // Studio can be given.
    const [toolset] = listAiToolsets();
    expect(toolset.id).toBe('notebooks.cells');
    // What the chat calls it: "Using Notebooks"
    expect(toolset.title).toBe('Notebooks');
    expect(
      toolset.tools.filter((info) => info.readOnly).map((info) => info.name),
    ).toEqual([
      'notebooks_list',
      'notebooks_get_state',
      'notebooks_cell_read',
      'notebooks_cell_result',
      'notebooks_variables',
      'notebooks_packages_list',
    ]);
    expect(
      toolset.tools.filter((info) => !info.readOnly).map((info) => info.name),
    ).toEqual([
      'notebooks_create',
      'notebooks_cell_add',
      'notebooks_cell_update',
      'notebooks_cell_run',
      'notebooks_packages_install',
    ]);
    // The model is shown the inputs of the kind of notebook the run is
    // about, and the tools work on that notebook unless a call names another.
    const run = { conversationId: 5, connectionId: 'c1' };
    // Listing and creating notebooks comes with either kind.
    expect(
      Object.keys(await toolset.createTools({ ...run, notebookId: 'nb1' })),
    ).toEqual(['notebooks_list', 'notebooks_create', 'notebooks_get_state']);
    const shownKind = async (
      context: Parameters<typeof toolset.createTools>[0],
    ) => (await toolset.createTools(context)).notebooks_get_state.kind;
    expect(await shownKind({ ...run, notebookId: 'py-1' })).toBe('python');
    expect(createPythonNotebookTools).toHaveBeenLastCalledWith(5, {
      connectionId: 'c1',
      notebookId: 'py-1',
    });
    expect(await shownKind({ ...run, notebookId: 'nb1' })).toBe('sql');
    expect(createStudioNotebooksTools).toHaveBeenLastCalledWith(5, {
      connectionId: 'c1',
      notebookId: 'nb1',
    });
    // With no notebook to go by: the Python inputs, which cover every tool
    expect(await shownKind({ conversationId: 5 })).toBe('python');

    // Deleting a connection archives its notebooks first, and stops when
    // that fails
    await emitWillDeleteConnection('c1');
    expect(mockArchive).toHaveBeenCalledWith('c1');
    mockArchive.mockRejectedValueOnce(new Error('disk full'));
    await expect(emitWillDeleteConnection('ducklake-9')).rejects.toThrow(
      'disk full',
    );

    // Studio's second brain can list a connection's notebooks
    await expect(listNotebooksOfConnection('c1')).resolves.toEqual([
      { id: 'n1' },
    ]);

    expect(mockShutdownAll).not.toHaveBeenCalled();
    await host.deactivateAll();
    expect(mockShutdownAll).toHaveBeenCalledTimes(1);

    // With the extension stopped, Studio's links to it are gone
    expect(getScreenAgent('notebooks')).toBeUndefined();
    expect(listAiToolsets()).toEqual([]);
    mockArchive.mockClear();
    await emitWillDeleteConnection('c2');
    expect(mockArchive).not.toHaveBeenCalled();
    await expect(listNotebooksOfConnection('c1')).resolves.toEqual([]);
  });
});

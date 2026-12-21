import { createStudioNotebooksTools } from '../../../src/extensions/notebooks/main/notebooks.tools';
import {
  createPythonNotebookTools,
  type PythonNotebookToolDeps,
} from '../../../src/extensions/notebooks/main/pythonNotebook.tools';
import {
  bindNotebookWorkEvents,
  createNotebookTools,
  NOTEBOOK_AGENT_WORK_CHANNEL,
} from '../../../src/extensions/notebooks/main/notebooksToolset';
import { ENV_CREATING_REASON } from '../../../src/extensions/notebooks/shared/pythonCells';
import {
  NO_CONNECTION,
  NO_NOTEBOOK,
  resolveNotebookIds,
} from '../../../src/extensions/notebooks/main/notebookTarget';

// The notebook tools work on the notebook a call names, else on the one the
// tools were built for, else on the one the chat has open. Whether that
// notebook is open in a window is the bridge's business, not theirs.

type AnyRecord = Record<string, any>;

const mockGetAgentContext = jest.fn((..._args: unknown[]): unknown => null);
jest.mock('../../../src/main/services/agent.service', () => ({
  __esModule: true,
  default: {
    getAgentContext: (...args: unknown[]) => mockGetAgentContext(...args),
  },
}));

const mockRequestSql = jest.fn();
const mockRequestPython = jest.fn();
jest.mock('../../../src/extensions/notebooks/main/notebookAgentBridge', () => ({
  NotebookAgentBridge: {
    requestSqlNotebook: (...args: unknown[]) => mockRequestSql(...args),
    requestPythonNotebook: (...args: unknown[]) => mockRequestPython(...args),
  },
}));

// The notebooks guide reads hints from the connection registry, which pulls
// in the AWS SDK that jest cannot load; not under test here.
jest.mock('../../../src/extensionApi/studioMain/connectionsRegistry', () => ({
  agentHintFor: jest.fn(() => ''),
}));

const mockConfirm = jest.fn(async (..._args: unknown[]) => true);
jest.mock('../../../src/main/services/ai/tools/terminalConfirmGate', () => ({
  TerminalConfirmGate: {
    request: (...args: unknown[]) => mockConfirm(...args),
  },
}));

// Studio's SQL checks have their own tests; simple stand-ins here.
jest.mock('../../../src/main/services/ai/tools/studio/sql.tools', () => ({
  isMutationSql: (sql: string) => /^\s*(insert|update|delete|drop)/i.test(sql),
  isReadOnlySql: (sql: string) => /^\s*select/i.test(sql),
}));

// Python notebooks are the ones whose id starts with `py-` here.
const mockNotebookExists = jest.fn(async (_connectionId: string, id: string) =>
  id.startsWith('py-'),
);
jest.mock(
  '../../../src/extensions/notebooks/main/pythonNotebooks.service',
  () => ({
    __esModule: true,
    default: {
      notebookExists: (connectionId: string, id: string) =>
        mockNotebookExists(connectionId, id),
    },
  }),
);
jest.mock(
  '../../../src/extensions/notebooks/main/notebookKernel.service',
  () => ({ __esModule: true, default: {} }),
);
jest.mock('../../../src/extensions/notebooks/main/notebookEnv.service', () => ({
  __esModule: true,
  default: {},
}));
// Listing and creating notebooks has its own tests
// (notebookLibrary.tools.test.ts); here only that both kinds come with it,
// and what a create tells the windows.
const mockCreateNotebook = jest.fn(
  async (..._args: unknown[]): Promise<unknown> => undefined,
);
jest.mock(
  '../../../src/extensions/notebooks/main/notebookLibrary.tools',
  () => ({
    createNotebookLibraryTools: () => ({
      notebooks_list: { execute: jest.fn() },
      notebooks_create: {
        execute: (...args: unknown[]) => mockCreateNotebook(...args),
      },
    }),
  }),
);

const run = (tools: AnyRecord, name: string, input: AnyRecord = {}) =>
  tools[name].execute(input, { toolCallId: 't1', messages: [] });

const chatEvent = { sender: { id: 'window' } };
/** The chat is attached to a notebook, as on the Notebooks screen. */
const attachChat = (ids: AnyRecord = {}) =>
  mockGetAgentContext.mockReturnValue({
    event: chatEvent,
    connectionId: 'ctx-conn',
    notebookId: 'ctx-nb',
    ...ids,
  });

beforeEach(() => {
  jest.clearAllMocks();
  mockGetAgentContext.mockReturnValue(null);
  mockConfirm.mockResolvedValue(true);
});

describe('which notebook a call works on', () => {
  it('is the one the call names, else the one the tools were built for, else the chat’s', () => {
    attachChat();
    const defaults = { connectionId: 'def-conn', notebookId: 'def-nb' };

    expect(
      resolveNotebookIds(1, defaults, {
        connectionId: 'in-conn',
        notebookId: 'in-nb',
      }),
    ).toEqual({ connectionId: 'in-conn', notebookId: 'in-nb' });
    // A notebook of the same connection needs only its own id
    expect(resolveNotebookIds(1, defaults, { notebookId: 'in-nb' })).toEqual({
      connectionId: 'def-conn',
      notebookId: 'in-nb',
    });
    expect(resolveNotebookIds(1, defaults, {})).toEqual(defaults);
    expect(resolveNotebookIds(1, {}, { notebookId: ' ' })).toEqual({
      connectionId: 'ctx-conn',
      notebookId: 'ctx-nb',
    });

    mockGetAgentContext.mockReturnValue(null);
    expect(resolveNotebookIds(1)).toEqual({
      connectionId: undefined,
      notebookId: undefined,
    });
  });
});

describe('the tools of a SQL notebook', () => {
  const defaults = { connectionId: 'c1', notebookId: 'nb1' };
  const target = defaults;

  it('take the ids of the notebook as optional inputs', () => {
    const tools: AnyRecord = createStudioNotebooksTools(1, defaults);
    Object.values(tools).forEach((tool) => {
      expect(Object.keys(tool.inputSchema.shape)).toEqual(
        expect.arrayContaining(['connectionId', 'notebookId']),
      );
    });
    expect(
      tools.notebooks_cell_read.inputSchema.safeParse({ cellId: 'c1' }).success,
    ).toBe(true);
  });

  it('read the state, a cell and a result of their notebook', async () => {
    const tools = createStudioNotebooksTools(1, defaults);

    mockRequestSql.mockResolvedValueOnce({ notebookName: 'Sales', cells: [] });
    await expect(run(tools, 'notebooks_get_state')).resolves.toMatchObject({
      ok: true,
      data: { notebookName: 'Sales', cells: [] },
    });
    expect(mockRequestSql).toHaveBeenLastCalledWith(1, target, 'state', {});

    mockRequestSql.mockResolvedValueOnce({ content: 'select 1' });
    await expect(
      run(tools, 'notebooks_cell_read', { cellId: 'a' }),
    ).resolves.toMatchObject({
      ok: true,
      data: { content: 'select 1', length: 8 },
    });
    expect(mockRequestSql).toHaveBeenLastCalledWith(1, target, 'cell-read', {
      cellId: 'a',
    });

    mockRequestSql.mockResolvedValueOnce({ result: { type: 'empty' } });
    await expect(
      run(tools, 'notebooks_cell_result', { cellId: 'a' }),
    ).resolves.toMatchObject({ ok: true, data: { type: 'empty' } });
    expect(mockRequestSql).toHaveBeenLastCalledWith(1, target, 'cell-result', {
      cellId: 'a',
    });
  });

  it('add and change cells of their notebook', async () => {
    const tools = createStudioNotebooksTools(1, defaults);

    mockRequestSql.mockResolvedValueOnce({ cellId: 'new' });
    await expect(
      run(tools, 'notebooks_cell_add', { content: 'select 1' }),
    ).resolves.toMatchObject({ ok: true, data: { cellId: 'new' } });
    expect(mockRequestSql).toHaveBeenLastCalledWith(1, target, 'cell-add', {
      content: 'select 1',
    });

    mockRequestSql.mockResolvedValueOnce({ applied: true });
    await expect(
      run(tools, 'notebooks_cell_update', { cellId: 'a', content: 'select 2' }),
    ).resolves.toMatchObject({ ok: true, data: { applied: true } });
    expect(mockRequestSql).toHaveBeenLastCalledWith(1, target, 'cell-update', {
      cellId: 'a',
      content: 'select 2',
    });
  });

  it('work on the notebook a call names instead', async () => {
    attachChat();
    const tools = createStudioNotebooksTools(1, defaults);
    mockRequestSql.mockResolvedValue({ content: '' });

    await run(tools, 'notebooks_cell_read', {
      cellId: 'a',
      connectionId: 'c9',
      notebookId: 'nb9',
    });
    expect(mockRequestSql).toHaveBeenLastCalledWith(
      1,
      { connectionId: 'c9', notebookId: 'nb9' },
      'cell-read',
      { cellId: 'a' },
    );

    // Built for no notebook, on a chat that has one open
    await run(createStudioNotebooksTools(1), 'notebooks_cell_read', {
      cellId: 'a',
    });
    expect(mockRequestSql).toHaveBeenLastCalledWith(
      1,
      { connectionId: 'ctx-conn', notebookId: 'ctx-nb' },
      'cell-read',
      { cellId: 'a' },
    );
  });

  it('say which id they need when the notebook is not known', async () => {
    const tools = createStudioNotebooksTools(1);

    await expect(run(tools, 'notebooks_get_state')).resolves.toMatchObject({
      ok: false,
      error: NO_NOTEBOOK,
    });
    await expect(
      run(tools, 'notebooks_cell_add', { content: 'x', notebookId: 'nb1' }),
    ).resolves.toMatchObject({ ok: false, error: NO_CONNECTION });
    expect(mockRequestSql).not.toHaveBeenCalled();
  });

  it('run a cell, and report whether it was started or ran to its end', async () => {
    attachChat({ connectionId: 'c1', notebookId: 'nb1' });
    const tools = createStudioNotebooksTools(1, defaults);
    const cellRun = (status: string) =>
      mockRequestSql
        .mockResolvedValueOnce({ content: 'select 1' })
        .mockResolvedValueOnce({ status });

    cellRun('triggered');
    await expect(
      run(tools, 'notebooks_cell_run', { cellId: 'a' }),
    ).resolves.toMatchObject({ ok: true, data: { status: 'triggered' } });
    expect(mockRequestSql).toHaveBeenLastCalledWith(1, target, 'cell-run', {
      cellId: 'a',
    });
    expect(mockConfirm).not.toHaveBeenCalled();

    cellRun('completed');
    await expect(
      run(tools, 'notebooks_cell_run', { cellId: 'a' }),
    ).resolves.toMatchObject({ ok: true, data: { status: 'completed' } });
  });

  it('ask before a cell that changes data runs, wherever the notebook is', async () => {
    attachChat();
    const tools = createStudioNotebooksTools(1, defaults);
    const other = { connectionId: 'c9', notebookId: 'nb9' };

    mockRequestSql
      .mockResolvedValueOnce({ content: 'DELETE FROM orders' })
      .mockResolvedValueOnce({ status: 'completed' });
    await expect(
      run(tools, 'notebooks_cell_run', { cellId: 'a', ...other }),
    ).resolves.toMatchObject({ ok: true });
    expect(mockConfirm).toHaveBeenCalledWith(
      expect.objectContaining({
        event: chatEvent,
        conversationId: 1,
        toolName: 'notebooks_cell_run',
        command: expect.stringContaining('DELETE FROM orders'),
        cwd: 'connection:c9',
      }),
    );

    mockConfirm.mockResolvedValueOnce(false);
    mockRequestSql.mockReset();
    mockRequestSql.mockResolvedValueOnce({ content: 'drop table orders' });
    await expect(
      run(tools, 'notebooks_cell_run', { cellId: 'a' }),
    ).resolves.toMatchObject({
      ok: false,
      error: 'Query denied by user',
      meta: { requiresApproval: true },
    });
    // Read, but never run
    expect(mockRequestSql).toHaveBeenCalledTimes(1);
  });

  it('do not run a cell for a chat that is gone', async () => {
    const tools = createStudioNotebooksTools(1, defaults);
    await expect(
      run(tools, 'notebooks_cell_run', { cellId: 'a' }),
    ).resolves.toMatchObject({
      ok: false,
      error: 'No active connection found',
    });
    expect(mockRequestSql).not.toHaveBeenCalled();
  });
});

describe('the tools of a Python notebook', () => {
  const makeDeps = (ids: AnyRecord = {}) => {
    const deps = {
      request: jest.fn(),
      confirm: jest.fn(async () => true),
      ids: jest.fn((input: AnyRecord) => ({
        connectionId: input.connectionId ?? ids.connectionId,
        notebookId: input.notebookId ?? ids.notebookId,
      })),
      kernel: {
        inspect: jest.fn(async () => ({
          kernelRunning: true,
          data: { variables: [] },
        })),
        getStatus: jest.fn(() => ({ queue: [] as string[] })),
        interrupt: jest.fn(),
      },
      env: {
        listPackages: jest.fn(async () => [{ name: 'pandas', version: '2.2' }]),
        installPackages: jest.fn(async () => 'installed'),
      },
    };
    return deps;
  };
  const toolsWith = (deps: ReturnType<typeof makeDeps>) =>
    createPythonNotebookTools(
      1,
      {},
      deps as unknown as PythonNotebookToolDeps,
    ) as AnyRecord;
  const target = { connectionId: 'c1', notebookId: 'py-1' };

  it('take the ids of the notebook as optional inputs', () => {
    const tools = toolsWith(makeDeps());
    Object.values(tools).forEach((tool) => {
      expect(Object.keys(tool.inputSchema.shape)).toEqual(
        expect.arrayContaining(['connectionId', 'notebookId']),
      );
    });
  });

  it('read and change the cells of their notebook', async () => {
    const deps = makeDeps(target);
    const tools = toolsWith(deps);
    deps.request.mockResolvedValue({ answered: true });

    await run(tools, 'notebooks_get_state');
    expect(deps.request).toHaveBeenLastCalledWith(target, 'state', {});
    await run(tools, 'notebooks_cell_read', { cellId: 'a' });
    expect(deps.request).toHaveBeenLastCalledWith(target, 'cell-read', {
      cellId: 'a',
    });
    await run(tools, 'notebooks_cell_result', { cellId: 'a' });
    expect(deps.request).toHaveBeenLastCalledWith(target, 'cell-result', {
      cellId: 'a',
    });
    // The ids name the notebook; they are not part of the cell
    await run(tools, 'notebooks_cell_add', {
      cellType: 'code',
      source: 'x = 1',
      ...target,
    });
    expect(deps.request).toHaveBeenLastCalledWith(target, 'cell-add', {
      cellType: 'code',
      source: 'x = 1',
    });
    await run(tools, 'notebooks_cell_update', { cellId: 'a', source: 'x = 2' });
    expect(deps.request).toHaveBeenLastCalledWith(target, 'cell-update', {
      cellId: 'a',
      source: 'x = 2',
    });
  });

  it('work on the notebook a call names instead', async () => {
    const deps = makeDeps(target);
    const tools = toolsWith(deps);
    deps.request.mockResolvedValue({});
    const other = { connectionId: 'c9', notebookId: 'py-9' };

    await run(tools, 'notebooks_cell_read', { cellId: 'a', ...other });
    expect(deps.request).toHaveBeenLastCalledWith(other, 'cell-read', {
      cellId: 'a',
    });

    await run(tools, 'notebooks_variables', { name: 'df', ...other });
    expect(deps.kernel.inspect).toHaveBeenCalledWith('py-9', 'df');
    await run(tools, 'notebooks_packages_list', other);
    expect(deps.env.listPackages).toHaveBeenCalledWith('py-9');
  });

  it('say which id they need when the notebook is not known', async () => {
    const deps = makeDeps();
    const tools = toolsWith(deps);

    await expect(run(tools, 'notebooks_get_state')).resolves.toMatchObject({
      ok: false,
      error: NO_NOTEBOOK,
    });
    await expect(
      run(tools, 'notebooks_cell_read', { cellId: 'a', notebookId: 'py-1' }),
    ).resolves.toMatchObject({ ok: false, error: NO_CONNECTION });
    await expect(run(tools, 'notebooks_variables')).resolves.toMatchObject({
      ok: false,
      error: NO_NOTEBOOK,
    });
    await expect(
      run(tools, 'notebooks_packages_install', { packages: ['pandas'] }),
    ).resolves.toMatchObject({ ok: false, error: NO_NOTEBOOK });
    expect(deps.request).not.toHaveBeenCalled();
    expect(deps.confirm).not.toHaveBeenCalled();
  });

  it('run a cell of the named notebook after asking, on that notebook’s kernel', async () => {
    const deps = makeDeps(target);
    const tools = toolsWith(deps);
    const other = { connectionId: 'c9', notebookId: 'py-9' };
    deps.request
      .mockResolvedValueOnce({
        cellId: 'a',
        index: 1,
        type: 'code',
        source: 'print(1)',
        notebookName: 'Churn',
      })
      .mockResolvedValueOnce({ cellId: 'a', status: 'ok', finished: true });

    await expect(
      run(tools, 'notebooks_cell_run', { cellId: 'a', ...other }),
    ).resolves.toMatchObject({ ok: true, data: { finished: true } });

    expect(deps.confirm).toHaveBeenCalledWith(
      expect.objectContaining({
        toolName: 'notebooks_cell_run',
        cwd: 'notebook:Churn',
        allowScope: 'notebook-python',
      }),
    );
    expect(deps.kernel.getStatus).toHaveBeenCalledWith('py-9');
    expect(deps.request).toHaveBeenLastCalledWith(
      other,
      'cell-run',
      {
        cellId: 'a',
        expectedSource: 'print(1)',
        expectedType: 'code',
        waitMs: 120_000,
      },
      135_000,
    );
  });

  it('do not run a cell the user said no to', async () => {
    const deps = makeDeps(target);
    const tools = toolsWith(deps);
    deps.confirm.mockResolvedValueOnce(false);
    deps.request.mockResolvedValueOnce({
      cellId: 'a',
      index: 1,
      type: 'sql',
      source: 'DELETE FROM orders',
      notebookName: 'Churn',
    });

    await expect(
      run(tools, 'notebooks_cell_run', { cellId: 'a' }),
    ).resolves.toMatchObject({
      ok: false,
      error: 'The user denied running this cell.',
    });
    expect(deps.request).toHaveBeenCalledTimes(1);
  });

  describe('in a new notebook whose environment is still being built', () => {
    const codeCell = {
      cellId: 'a',
      index: 1,
      type: 'code',
      source: 'print(1)',
      notebookName: 'Churn',
    };
    const building = { ...codeCell, blocked: ENV_CREATING_REASON };
    beforeEach(() => jest.useFakeTimers());
    afterEach(() => jest.useRealTimers());

    it('wait for it, then run the cell in the time that is left', async () => {
      const deps = makeDeps(target);
      const tools = toolsWith(deps);
      deps.request
        .mockResolvedValueOnce(building)
        .mockResolvedValueOnce(building)
        .mockResolvedValueOnce(codeCell)
        .mockResolvedValueOnce({ cellId: 'a', status: 'ok', finished: true });

      const answer = run(tools, 'notebooks_cell_run', {
        cellId: 'a',
        waitSeconds: 60,
      });
      await jest.advanceTimersByTimeAsync(2_000);

      await expect(answer).resolves.toMatchObject({
        ok: true,
        data: { finished: true },
      });
      // Two seconds of the 60 went to the environment
      expect(deps.request).toHaveBeenLastCalledWith(
        target,
        'cell-run',
        expect.objectContaining({ waitMs: 58_000 }),
        73_000,
      );
    });

    it('stop waiting when the chat is stopped, without running the cell', async () => {
      const deps = makeDeps(target);
      const tools = toolsWith(deps);
      deps.request.mockResolvedValue(building);
      const stop = new AbortController();

      const answer = tools.notebooks_cell_run.execute(
        { cellId: 'a' },
        { toolCallId: 't1', messages: [], abortSignal: stop.signal },
      );
      await jest.advanceTimersByTimeAsync(1_500);
      stop.abort();

      await expect(answer).resolves.toMatchObject({
        ok: false,
        error: "Stopped. The cell didn't start.",
      });
      expect(deps.confirm).not.toHaveBeenCalled();
      expect(deps.request).not.toHaveBeenCalledWith(
        target,
        'cell-run',
        expect.anything(),
        expect.anything(),
      );
    });

    it('not run the cell when the chat is stopped while the cell is read again', async () => {
      const deps = makeDeps(target);
      const tools = toolsWith(deps);
      let answerRead: (cell: unknown) => void = () => undefined;
      deps.request.mockResolvedValueOnce(building).mockReturnValueOnce(
        new Promise((resolve) => {
          answerRead = resolve;
        }),
      );
      const stop = new AbortController();

      const answer = tools.notebooks_cell_run.execute(
        { cellId: 'a' },
        { toolCallId: 't1', messages: [], abortSignal: stop.signal },
      );
      await jest.advanceTimersByTimeAsync(1_000);
      // Stop while the second read is on its way; it then says the cell
      // can run.
      stop.abort();
      answerRead(codeCell);

      await expect(answer).resolves.toMatchObject({
        ok: false,
        error: "Stopped. The cell didn't start.",
      });
      expect(deps.request).not.toHaveBeenCalledWith(
        target,
        'cell-run',
        expect.anything(),
        expect.anything(),
      );
    });

    it('not start the cell when the chat was stopped while the user was asked', async () => {
      const deps = makeDeps(target);
      const tools = toolsWith(deps);
      deps.request.mockResolvedValueOnce(codeCell);
      const stop = new AbortController();
      deps.confirm.mockImplementation(async () => {
        stop.abort();
        return true;
      });

      const answer = tools.notebooks_cell_run.execute(
        { cellId: 'a' },
        { toolCallId: 't1', messages: [], abortSignal: stop.signal },
      );

      await expect(answer).resolves.toMatchObject({
        ok: false,
        error: "Stopped. The cell didn't start.",
      });
      expect(deps.confirm).toHaveBeenCalled();
      expect(deps.request).not.toHaveBeenCalledWith(
        target,
        'cell-run',
        expect.anything(),
        expect.anything(),
      );
    });

    it('not read the cell again once waitSeconds is used up', async () => {
      const deps = makeDeps(target);
      const tools = toolsWith(deps);
      deps.request.mockResolvedValue(building);

      const answer = run(tools, 'notebooks_cell_run', {
        cellId: 'a',
        waitSeconds: 1,
      });
      await jest.advanceTimersByTimeAsync(1_000);

      await expect(answer).resolves.toMatchObject({
        ok: false,
        error: ENV_CREATING_REASON,
      });
      expect(deps.request).toHaveBeenCalledTimes(1);
    });

    it('say the environment is not ready when waitSeconds runs out', async () => {
      const deps = makeDeps(target);
      const tools = toolsWith(deps);
      deps.request.mockResolvedValue(building);

      const answer = run(tools, 'notebooks_cell_run', {
        cellId: 'a',
        waitSeconds: 3,
      });
      await jest.advanceTimersByTimeAsync(3_000);

      await expect(answer).resolves.toMatchObject({
        ok: false,
        error: ENV_CREATING_REASON,
        meta: { blocked: true },
      });
      expect(deps.confirm).not.toHaveBeenCalled();
    });
  });

  it('install packages into the named notebook’s environment after asking', async () => {
    const deps = makeDeps(target);
    const tools = toolsWith(deps);
    deps.request.mockResolvedValueOnce({ name: 'Churn' });

    await expect(
      run(tools, 'notebooks_packages_install', { packages: ['plotly>=5'] }),
    ).resolves.toMatchObject({ ok: true, data: { installed: ['plotly>=5'] } });
    expect(deps.confirm).toHaveBeenCalledWith({
      toolName: 'notebooks_packages_install',
      command: 'pip install plotly>=5',
      cwd: 'notebook env: Churn',
    });
    expect(deps.env.installPackages).toHaveBeenCalledWith('py-1', [
      'plotly>=5',
    ]);
  });
});

describe('a call that names a notebook of the other kind', () => {
  const sqlNotebook = { connectionId: 'c1', notebookId: 'nb1' };
  const pythonNotebook = { connectionId: 'c1', notebookId: 'py-1' };

  it('stays with its own tools for the notebook they were built for', async () => {
    const tools = createNotebookTools(1, false, sqlNotebook);
    mockRequestSql.mockResolvedValue({ content: 'select 1' });

    await run(tools, 'notebooks_cell_read', { cellId: 'a' });

    expect(mockRequestSql).toHaveBeenCalledWith(1, sqlNotebook, 'cell-read', {
      cellId: 'a',
    });
    // Its kind is known: no look at the files
    expect(mockNotebookExists).not.toHaveBeenCalled();
    // Only the tools of a SQL notebook are shown, after the two that list
    // and create notebooks
    expect(Object.keys(tools)).toEqual([
      'notebooks_list',
      'notebooks_create',
      'notebooks_get_state',
      'notebooks_cell_read',
      'notebooks_cell_add',
      'notebooks_cell_update',
      'notebooks_cell_run',
      'notebooks_cell_result',
    ]);
  });

  it('says in its result which notebook it worked on, for the card of the cell in the chat', async () => {
    const tools = createNotebookTools(1, false, sqlNotebook);

    // The notebook the tools were built for: the call named none
    mockRequestSql.mockResolvedValue({ cellId: 'new' });
    await expect(
      run(tools, 'notebooks_cell_add', { content: 'select 1' }),
    ).resolves.toMatchObject({
      ok: true,
      data: { cellId: 'new' },
      meta: sqlNotebook,
    });

    // The notebook the call names, of the other kind
    mockRequestPython.mockResolvedValue({ cellId: 'new', index: 1 });
    await expect(
      run(tools, 'notebooks_cell_add', {
        content: 'select 1',
        notebookId: 'py-1',
      }),
    ).resolves.toMatchObject({ ok: true, meta: pythonNotebook });

    // No notebook to go by: nothing to say
    const unknown = await run(
      createNotebookTools(1, false),
      'notebooks_cell_add',
      { content: 'select 1' },
    );
    expect(unknown.ok).toBe(false);
    expect(unknown.meta?.notebookId).toBeUndefined();
  });

  it('is handed to the Python tool when a SQL notebook’s tool names a Python notebook', async () => {
    const tools = createNotebookTools(1, false, sqlNotebook);
    mockRequestPython.mockResolvedValue({ cellId: 'new', index: 1 });

    await expect(
      run(tools, 'notebooks_cell_add', {
        content: 'select 1',
        notebookId: 'py-1',
      }),
    ).resolves.toMatchObject({ ok: true, data: { cellId: 'new' } });
    expect(mockRequestPython).toHaveBeenLastCalledWith(
      1,
      pythonNotebook,
      'cell-add',
      { cellType: 'sql', source: 'select 1' },
      undefined,
    );

    await run(tools, 'notebooks_cell_update', {
      cellId: 'a',
      content: 'select 2',
      notebookId: 'py-1',
    });
    expect(mockRequestPython).toHaveBeenLastCalledWith(
      1,
      pythonNotebook,
      'cell-update',
      { cellId: 'a', source: 'select 2' },
      undefined,
    );

    await run(tools, 'notebooks_cell_read', {
      cellId: 'a',
      notebookId: 'py-1',
    });
    expect(mockRequestPython).toHaveBeenLastCalledWith(
      1,
      pythonNotebook,
      'cell-read',
      { cellId: 'a' },
      undefined,
    );
    expect(mockRequestSql).not.toHaveBeenCalled();
  });

  it('is handed to the SQL tool when a Python notebook’s tool names a SQL notebook', async () => {
    const tools = createNotebookTools(1, true, pythonNotebook);
    mockRequestSql.mockResolvedValue({ cellId: 'new' });

    await expect(
      run(tools, 'notebooks_cell_add', {
        cellType: 'sql',
        source: 'select 1',
        notebookId: 'nb1',
      }),
    ).resolves.toMatchObject({ ok: true, data: { cellId: 'new' } });
    expect(mockRequestSql).toHaveBeenLastCalledWith(
      1,
      sqlNotebook,
      'cell-add',
      {
        content: 'select 1',
      },
    );

    mockRequestSql.mockResolvedValue({ applied: true });
    await run(tools, 'notebooks_cell_update', {
      cellId: 'a',
      source: 'select 2',
      notebookId: 'nb1',
    });
    expect(mockRequestSql).toHaveBeenLastCalledWith(
      1,
      sqlNotebook,
      'cell-update',
      { cellId: 'a', content: 'select 2' },
    );
    expect(mockRequestPython).not.toHaveBeenCalled();
  });

  it('is refused with the reason when a SQL notebook cannot do it', async () => {
    const tools = createNotebookTools(1, true, pythonNotebook);
    const onSql = { notebookId: 'nb1' };

    await expect(
      run(tools, 'notebooks_cell_add', {
        cellType: 'code',
        source: 'x = 1',
        ...onSql,
      }),
    ).resolves.toEqual({
      ok: false,
      error: 'This is a SQL notebook: it takes SQL cells only.',
    });
    await expect(
      run(tools, 'notebooks_cell_update', {
        cellId: 'a',
        cellType: 'markdown',
        ...onSql,
      }),
    ).resolves.toEqual({
      ok: false,
      error: 'This is a SQL notebook: its cells stay SQL cells.',
    });
    await expect(
      run(tools, 'notebooks_cell_update', {
        cellId: 'a',
        variable: 'df',
        ...onSql,
      }),
    ).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining('pass `source`'),
    });
    await expect(run(tools, 'notebooks_variables', onSql)).resolves.toEqual({
      ok: false,
      error: 'This is a SQL notebook: it has no Python kernel.',
    });
    await expect(
      run(tools, 'notebooks_packages_install', {
        packages: ['pandas'],
        ...onSql,
      }),
    ).resolves.toEqual({
      ok: false,
      error: 'This is a SQL notebook: it has no Python environment.',
    });
    expect(mockRequestSql).not.toHaveBeenCalled();
    expect(mockRequestPython).not.toHaveBeenCalled();
    expect(mockConfirm).not.toHaveBeenCalled();
  });

  it('shows the Python inputs when there is no notebook to go by', async () => {
    const tools = createNotebookTools(1, true);
    expect(Object.keys(tools)).toContain('notebooks_variables');

    // Nothing named: the tool says what it needs
    await expect(run(tools, 'notebooks_get_state')).resolves.toMatchObject({
      ok: false,
      error: NO_NOTEBOOK,
    });

    // A SQL notebook named: its state comes from the SQL tool
    mockRequestSql.mockResolvedValue({ notebookName: 'Sales', cells: [] });
    await expect(
      run(tools, 'notebooks_get_state', sqlNotebook),
    ).resolves.toMatchObject({ ok: true, data: { notebookName: 'Sales' } });
    expect(mockRequestSql).toHaveBeenCalledWith(1, sqlNotebook, 'state', {});
  });
});

describe('telling the windows which notebook the assistant worked on', () => {
  const sqlNotebook = { connectionId: 'c1', notebookId: 'nb1' };
  const send = jest.fn();
  beforeEach(() => bindNotebookWorkEvents({ ipc: { send } } as never));

  it('names the notebook and cell after a cell was added, changed or run', async () => {
    const tools = createNotebookTools(1, false, sqlNotebook);
    mockRequestSql.mockResolvedValue({ cellId: 'new' });

    await run(tools, 'notebooks_cell_add', { content: 'select 1' });
    expect(send).toHaveBeenLastCalledWith(NOTEBOOK_AGENT_WORK_CHANNEL, {
      ...sqlNotebook,
      cellId: 'new',
    });

    // The cell the call names wins over the one in the answer
    await run(tools, 'notebooks_cell_update', {
      cellId: 'b',
      content: 'select 2',
    });
    expect(send).toHaveBeenLastCalledWith(NOTEBOOK_AGENT_WORK_CHANNEL, {
      ...sqlNotebook,
      cellId: 'b',
    });
  });

  it('names the new notebook after a create, not the one of the chat', async () => {
    const tools = createNotebookTools(1, false, sqlNotebook);
    mockCreateNotebook.mockResolvedValue({
      ok: true,
      data: { connectionId: 'c2', notebookId: 'py-new' },
    });

    await run(tools, 'notebooks_create', { name: 'Churn' });

    expect(send).toHaveBeenCalledWith(NOTEBOOK_AGENT_WORK_CHANNEL, {
      connectionId: 'c2',
      notebookId: 'py-new',
    });
  });

  it('says nothing after a read or a call that failed', async () => {
    const tools = createNotebookTools(1, false, sqlNotebook);
    mockRequestSql.mockResolvedValue({ content: 'select 1' });
    await run(tools, 'notebooks_cell_read', { cellId: 'a' });

    mockRequestSql.mockRejectedValue(new Error('No such cell'));
    await run(tools, 'notebooks_cell_update', { cellId: 'x', content: '' });

    mockCreateNotebook.mockResolvedValue({ ok: false, error: 'Taken' });
    await run(tools, 'notebooks_create', { name: 'Churn' });

    expect(send).not.toHaveBeenCalled();
  });
});

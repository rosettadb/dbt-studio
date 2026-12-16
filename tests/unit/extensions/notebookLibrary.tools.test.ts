import {
  PYTHON_NOTEBOOK_LIST_CHANGED_CHANNEL,
  createNotebookLibraryToolDeps,
  createNotebookLibraryTools,
  type ListedNotebook,
  type NotebookLibraryToolDeps,
} from '../../../src/extensions/notebooks/main/notebookLibrary.tools';

// The two tools that work on notebooks as a whole: list them and create a
// Python notebook. The stores they read and write are Studio services with
// their own tests; stand-ins here.

type AnyRecord = Record<string, any>;

const mockGetAgentContext = jest.fn((..._args: unknown[]): unknown => null);
jest.mock('../../../src/main/services/agent.service', () => ({
  __esModule: true,
  default: {
    getAgentContext: (...args: unknown[]) => mockGetAgentContext(...args),
  },
}));
const mockLoadConnections = jest.fn(async (..._args: unknown[]) => [
  { id: 'c1', connection: { name: 'Warehouse', type: 'postgres' } },
]);
jest.mock('../../../src/main/services/connectors.service', () => ({
  __esModule: true,
  default: {
    loadConnections: (...args: unknown[]) => mockLoadConnections(...args),
  },
}));
const mockListInstances = jest.fn(async () => [{ id: '7', name: 'Lake' }]);
jest.mock('../../../src/main/services/duckLake.service', () => ({
  __esModule: true,
  default: { listInstances: () => mockListInstances() },
}));
const mockListRuntimes = jest.fn(async () => [
  { version: '3.10.17' },
  { version: '3.12.10' },
]);
jest.mock('../../../src/main/services/pythonRuntimes.service', () => ({
  __esModule: true,
  default: { listRuntimes: () => mockListRuntimes() },
}));
jest.mock('../../../src/main/services/settings.service', () => ({
  __esModule: true,
  default: {},
  RECOMMENDED_PYTHON_VERSION: '3.10.17',
}));
const mockBroadcast = jest.fn();
jest.mock('../../../src/main/utils/rendererBroadcast', () => ({
  broadcastToRenderers: (...args: unknown[]) => mockBroadcast(...args),
}));
const mockListSqlNotebooks = jest.fn(async (..._args: unknown[]) => [
  {
    id: 'sql-1',
    name: 'Old report',
    cells: [{}, {}],
    updatedAt: '2026-01-02T00:00:00.000Z',
  },
]);
jest.mock('../../../src/extensions/notebooks/main/notebooks.service', () => ({
  NotebooksService: {
    listNotebooks: (...args: unknown[]) => mockListSqlNotebooks(...args),
  },
}));
const mockListPythonNotebooks = jest.fn(async (..._args: unknown[]) => [
  {
    id: 'py-1',
    name: 'Churn',
    description: 'Who leaves',
    cells: [{}],
    updatedAt: '2026-03-04T00:00:00.000Z',
  },
]);
const mockCreatePythonNotebook = jest.fn(
  async (_connectionId: string, input: AnyRecord) => ({
    id: 'py-new',
    name: input.name,
    runtime: { pythonVersion: input.pythonVersion },
  }),
);
jest.mock(
  '../../../src/extensions/notebooks/main/pythonNotebooks.service',
  () => ({
    __esModule: true,
    default: {
      listNotebooks: (...args: unknown[]) => mockListPythonNotebooks(...args),
      createNotebook: (connectionId: string, input: AnyRecord) =>
        mockCreatePythonNotebook(connectionId, input),
    },
  }),
);

const run = (tools: AnyRecord, name: string, input: AnyRecord = {}) =>
  tools[name].execute(input, { toolCallId: 't1', messages: [] });

const notebook = (
  id: string,
  name: string,
  kind: 'python' | 'sql' = 'python',
): ListedNotebook => ({
  id,
  name,
  kind,
  cellCount: 1,
  updatedAt: '2026-01-01T00:00:00.000Z',
});

const makeDeps = (defaultConnectionId?: string) => {
  const notebooks: Record<string, ListedNotebook[]> = {
    c1: [notebook('py-1', 'Churn'), notebook('sql-1', 'Old report', 'sql')],
    c2: [],
  };
  const deps = {
    defaultConnectionId: jest.fn(() => defaultConnectionId),
    listConnections: jest.fn(async () => [
      { id: 'c1', name: 'Warehouse', type: 'postgres' },
      { id: 'c2', name: 'Lake', type: 'ducklake' },
    ]),
    listNotebooks: jest.fn(
      async (connectionId: string) => notebooks[connectionId] ?? [],
    ),
    pythonVersions: jest.fn(async () => ['3.10.17', '3.12.10']),
    create: jest.fn(async (_connectionId: string, input: AnyRecord) => ({
      id: 'py-new',
      name: input.name as string,
      pythonVersion: input.pythonVersion as string,
    })),
    changed: jest.fn(),
  };
  return deps;
};

const toolsWith = (deps: ReturnType<typeof makeDeps>) =>
  createNotebookLibraryTools(
    1,
    {},
    deps as unknown as NotebookLibraryToolDeps,
  ) as AnyRecord;

beforeEach(() => {
  jest.clearAllMocks();
  mockGetAgentContext.mockReturnValue(null);
});

describe('notebooks_list', () => {
  it('lists the notebooks of the connection the chat is attached to', async () => {
    const deps = makeDeps('c1');

    await expect(run(toolsWith(deps), 'notebooks_list')).resolves.toMatchObject(
      {
        ok: true,
        data: {
          total: 2,
          connections: [
            {
              connectionId: 'c1',
              connectionName: 'Warehouse',
              connectionType: 'postgres',
              notebooks: [
                { id: 'py-1', name: 'Churn', kind: 'python' },
                { id: 'sql-1', name: 'Old report', kind: 'sql' },
              ],
            },
          ],
        },
      },
    );
    expect(deps.listNotebooks).toHaveBeenCalledTimes(1);
  });

  it('lists every connection when the chat has none, or when asked to', async () => {
    const withoutConnection = makeDeps();
    const all = await run(toolsWith(withoutConnection), 'notebooks_list');
    expect(
      all.data.connections.map((group: AnyRecord) => group.connectionId),
    ).toEqual(['c1', 'c2']);
    expect(all.data.total).toBe(2);

    const attached = makeDeps('c2');
    const asked = await run(toolsWith(attached), 'notebooks_list', {
      allConnections: true,
    });
    expect(
      asked.data.connections.map((group: AnyRecord) => group.connectionId),
    ).toEqual(['c1', 'c2']);
  });

  it('lists the connection a call names, and says so when there is none', async () => {
    const deps = makeDeps('c1');
    const tools = toolsWith(deps);

    const named = await run(tools, 'notebooks_list', { connectionId: ' c2 ' });
    expect(named.data.connections).toEqual([
      {
        connectionId: 'c2',
        connectionName: 'Lake',
        connectionType: 'ducklake',
        notebooks: [],
      },
    ]);

    await expect(
      run(tools, 'notebooks_list', { connectionId: 'gone' }),
    ).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining(
        'There is no connection with the id "gone"',
      ),
    });
  });
});

describe('notebooks_create', () => {
  it('creates a Python notebook on the connection of the chat and tells the windows', async () => {
    const deps = makeDeps('c2');

    await expect(
      run(toolsWith(deps), 'notebooks_create', {
        name: '  Sales by region ',
        description: ' Monthly sales ',
      }),
    ).resolves.toMatchObject({
      ok: true,
      data: {
        notebookId: 'py-new',
        name: 'Sales by region',
        kind: 'python',
        connectionId: 'c2',
        connectionName: 'Lake',
        pythonVersion: '3.10.17',
      },
    });
    expect(deps.create).toHaveBeenCalledWith('c2', {
      name: 'Sales by region',
      description: 'Monthly sales',
      pythonVersion: '3.10.17',
    });
    expect(deps.changed).toHaveBeenCalledWith('c2');
    // The recommended version needs no look at what is offered
    expect(deps.pythonVersions).not.toHaveBeenCalled();
  });

  it('creates it on the connection a call names, with the Python version asked for', async () => {
    const deps = makeDeps('c1');

    await expect(
      run(toolsWith(deps), 'notebooks_create', {
        name: 'Forecast',
        connectionId: 'c2',
        pythonVersion: '3.12',
      }),
    ).resolves.toMatchObject({
      ok: true,
      data: { connectionId: 'c2', pythonVersion: '3.12.10' },
    });
    expect(deps.create).toHaveBeenCalledWith('c2', {
      name: 'Forecast',
      description: undefined,
      pythonVersion: '3.12.10',
    });
  });

  it('creates nothing without a name, a connection or an offered Python version', async () => {
    const deps = makeDeps();
    const tools = toolsWith(deps);

    await expect(
      run(tools, 'notebooks_create', { name: '  ', connectionId: 'c1' }),
    ).resolves.toMatchObject({ ok: false, error: 'A notebook needs a name.' });
    await expect(
      run(tools, 'notebooks_create', {
        name: 'x'.repeat(121),
        connectionId: 'c1',
      }),
    ).resolves.toMatchObject({
      ok: false,
      error: 'A notebook name has at most 120 characters.',
    });
    await expect(
      run(tools, 'notebooks_create', { name: 'Forecast' }),
    ).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining('A notebook belongs to a connection'),
    });
    await expect(
      run(tools, 'notebooks_create', { name: 'Forecast', connectionId: 'no' }),
    ).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining('There is no connection with the id "no"'),
    });
    await expect(
      run(tools, 'notebooks_create', {
        name: 'Forecast',
        connectionId: 'c1',
        pythonVersion: '3.9',
      }),
    ).resolves.toMatchObject({
      ok: false,
      error:
        'Python 3.9 is not offered for notebooks. The versions are: 3.10.17, 3.12.10.',
    });
    // `3.1` is not `3.10.17`
    await expect(
      run(tools, 'notebooks_create', {
        name: 'Forecast',
        connectionId: 'c1',
        pythonVersion: '3.1',
      }),
    ).resolves.toMatchObject({ ok: false });

    expect(deps.create).not.toHaveBeenCalled();
    expect(deps.changed).not.toHaveBeenCalled();
  });

  it('does not create a second notebook with a name the connection has, whatever its kind or case', async () => {
    const deps = makeDeps('c1');
    const tools = toolsWith(deps);

    await expect(
      run(tools, 'notebooks_create', { name: 'churn' }),
    ).resolves.toMatchObject({
      ok: false,
      error: expect.stringContaining('already has a notebook named "churn"'),
    });
    await expect(
      run(tools, 'notebooks_create', { name: 'OLD REPORT' }),
    ).resolves.toMatchObject({ ok: false });
    expect(deps.create).not.toHaveBeenCalled();

    // The same name on another connection is fine
    await expect(
      run(tools, 'notebooks_create', { name: 'Churn', connectionId: 'c2' }),
    ).resolves.toMatchObject({ ok: true });
  });

  it('reports a failure of the store', async () => {
    const deps = makeDeps('c1');
    deps.create.mockRejectedValueOnce(new Error('disk full'));

    await expect(
      run(toolsWith(deps), 'notebooks_create', { name: 'Forecast' }),
    ).resolves.toMatchObject({ ok: false, error: 'disk full' });
    expect(deps.changed).not.toHaveBeenCalled();
  });
});

describe('what the tools work with in Studio', () => {
  it('takes the connection from what the tools were built for, else from the chat', () => {
    expect(
      createNotebookLibraryToolDeps(1, {
        connectionId: ' c9 ',
      }).defaultConnectionId(),
    ).toBe('c9');

    mockGetAgentContext.mockReturnValue({ connectionId: 'ctx' });
    expect(createNotebookLibraryToolDeps(1).defaultConnectionId()).toBe('ctx');
    expect(mockGetAgentContext).toHaveBeenCalledWith(1);

    mockGetAgentContext.mockReturnValue(null);
    expect(
      createNotebookLibraryToolDeps(1).defaultConnectionId(),
    ).toBeUndefined();
  });

  it('lists database connections and DuckLake instances as connections', async () => {
    await expect(
      createNotebookLibraryToolDeps(1).listConnections(),
    ).resolves.toEqual([
      { id: 'c1', name: 'Warehouse', type: 'postgres' },
      { id: 'ducklake-7', name: 'Lake', type: 'ducklake' },
    ]);
  });

  it('lists both kinds of notebooks of a connection, the last changed first', async () => {
    await expect(
      createNotebookLibraryToolDeps(1).listNotebooks('c1'),
    ).resolves.toEqual([
      {
        id: 'py-1',
        name: 'Churn',
        description: 'Who leaves',
        kind: 'python',
        cellCount: 1,
        updatedAt: '2026-03-04T00:00:00.000Z',
      },
      {
        id: 'sql-1',
        name: 'Old report',
        description: undefined,
        kind: 'sql',
        cellCount: 2,
        updatedAt: '2026-01-02T00:00:00.000Z',
      },
    ]);
    expect(mockListPythonNotebooks).toHaveBeenCalledWith('c1');
    expect(mockListSqlNotebooks).toHaveBeenCalledWith('c1');
  });

  it('creates through the Python notebook store and tells every window', async () => {
    const deps = createNotebookLibraryToolDeps(1);

    await expect(deps.pythonVersions()).resolves.toEqual([
      '3.10.17',
      '3.12.10',
    ]);
    await expect(
      deps.create('c1', { name: 'Forecast', pythonVersion: '3.12.10' }),
    ).resolves.toEqual({
      id: 'py-new',
      name: 'Forecast',
      pythonVersion: '3.12.10',
    });

    deps.changed('c1');
    expect(mockBroadcast).toHaveBeenCalledWith(
      PYTHON_NOTEBOOK_LIST_CHANGED_CHANNEL,
      { connectionId: 'c1' },
    );
    // No window to tell is not a failure
    mockBroadcast.mockImplementationOnce(() => {
      throw new Error('no window');
    });
    expect(() => deps.changed('c1')).not.toThrow();
  });
});

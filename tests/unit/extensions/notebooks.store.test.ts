import {
  pythonNotebookStoreOps,
  sqlNotebookStoreOps,
} from '../../../src/extensions/notebooks/main/notebookStore';

// What the agent does in a notebook that is not open in a window: the ops
// the open editor answers, done on the stored notebook.

type AnyRecord = Record<string, any>;

// Two notebook files, kept in memory.
let mockSqlNotebook: AnyRecord | null;
let mockPythonNotebook: AnyRecord | null;

const mockRunCell = jest.fn(async (..._args: unknown[]) => ({ type: 'empty' }));
jest.mock('../../../src/extensions/notebooks/main/notebooks.service', () => ({
  NotebooksService: {
    getNotebook: jest.fn(async () =>
      mockSqlNotebook ? JSON.parse(JSON.stringify(mockSqlNotebook)) : null,
    ),
    updateNotebook: jest.fn(
      async (_connectionId: string, _id: string, updates: AnyRecord) => {
        // Slower than a read, as a file write is
        await new Promise((resolve) => {
          setTimeout(resolve, 5);
        });
        mockSqlNotebook = { ...mockSqlNotebook, ...updates };
        return mockSqlNotebook;
      },
    ),
    runCell: (...args: unknown[]) => mockRunCell(...args),
  },
}));

const mockExecuteCell = jest.fn();
jest.mock(
  '../../../src/extensions/notebooks/main/pythonNotebooks.service',
  () => ({
    __esModule: true,
    default: {
      getNotebook: jest.fn(async () =>
        mockPythonNotebook
          ? JSON.parse(JSON.stringify(mockPythonNotebook))
          : null,
      ),
      updateNotebook: jest.fn(
        async (_connectionId: string, _id: string, updates: AnyRecord) => {
          await new Promise((resolve) => {
            setTimeout(resolve, 5);
          });
          mockPythonNotebook = { ...mockPythonNotebook, ...updates };
          return mockPythonNotebook;
        },
      ),
      executeCell: (...args: unknown[]) => mockExecuteCell(...args),
    },
  }),
);

let mockKernel: { status: string; queue: string[] };
jest.mock(
  '../../../src/extensions/notebooks/main/notebookKernel.service',
  () => ({
    __esModule: true,
    default: { getStatus: () => ({ notebookId: 'py-1', ...mockKernel }) },
  }),
);

const sqlTarget = { connectionId: 'c1', notebookId: 'nb1' };
const pythonTarget = { connectionId: 'c1', notebookId: 'py-1' };

const pythonCell = (over: AnyRecord): AnyRecord => ({
  cell_type: 'code',
  source: '',
  outputs: [],
  execution_count: null,
  metadata: {},
  ...over,
});

beforeEach(() => {
  jest.clearAllMocks();
  mockKernel = { status: 'stopped', queue: [] };
  mockSqlNotebook = {
    id: 'nb1',
    name: 'Sales',
    cells: [
      {
        id: 's1',
        type: 'sql',
        content: 'select * from orders',
        order: 0,
        output: { type: 'table', rowCount: 2, data: [{ a: 1 }, { a: 2 }] },
      },
      { id: 's2', type: 'markdown', content: '# Notes', order: 1 },
    ],
  };
  mockPythonNotebook = {
    id: 'py-1',
    kind: 'python',
    name: 'Churn',
    runtime: { pythonVersion: '3.10.17', status: 'ready' },
    cells: [
      pythonCell({ id: 'p1', source: 'x = 1\nprint(x)' }),
      pythonCell({
        id: 'p2',
        cell_type: 'sql',
        source: 'select 1',
        metadata: { rosetta: { language: 'sql', variable: 'df' } },
      }),
    ],
  };
});

describe('a stored SQL notebook', () => {
  const ops = () => sqlNotebookStoreOps(sqlTarget);

  it('gives its state, a cell and the stored result of a cell', async () => {
    await expect(ops().state({})).resolves.toEqual({
      notebookId: 'nb1',
      notebookName: 'Sales',
      cells: [
        {
          id: 's1',
          type: 'sql',
          order: 0,
          contentPreview: 'select * from orders',
          hasOutput: true,
          outputRowCount: 2,
        },
        {
          id: 's2',
          type: 'markdown',
          order: 1,
          contentPreview: '# Notes',
          hasOutput: false,
          outputRowCount: undefined,
        },
      ],
    });
    await expect(ops()['cell-read']({ cellId: 's1' })).resolves.toEqual({
      content: 'select * from orders',
    });
    await expect(ops()['cell-result']({ cellId: 's1' })).resolves.toEqual({
      result: { type: 'table', rowCount: 2, data: [{ a: 1 }, { a: 2 }] },
    });
    await expect(ops()['cell-result']({ cellId: 's2' })).resolves.toEqual({
      result: undefined,
    });
  });

  it('says so when the notebook or the cell is not there', async () => {
    await expect(ops()['cell-read']({ cellId: 'nope' })).rejects.toThrow(
      'No cell with id nope. Call notebooks_get_state for current ids.',
    );
    await expect(
      ops()['cell-update']({ cellId: 'nope', content: 'x' }),
    ).rejects.toThrow('No cell with id nope');
    expect(mockSqlNotebook?.cells).toHaveLength(2);

    mockSqlNotebook = null;
    await expect(ops().state({})).rejects.toThrow(
      'Notebook nb1 was not found on connection c1.',
    );
  });

  it('adds SQL cells at the end, one after the other', async () => {
    // Two cells added in the same step: the second must see the first
    const [first, second] = await Promise.all([
      ops()['cell-add']({ content: 'select 1' }),
      ops()['cell-add']({ content: 'select 2' }),
    ]);

    expect(first.cellId).not.toBe(second.cellId);
    expect(mockSqlNotebook?.cells.slice(2)).toEqual([
      { id: first.cellId, type: 'sql', content: 'select 1', order: 2 },
      { id: second.cellId, type: 'sql', content: 'select 2', order: 3 },
    ]);
  });

  it('changes the SQL of a cell and keeps the rest of it', async () => {
    await expect(
      ops()['cell-update']({ cellId: 's1', content: 'select 42' }),
    ).resolves.toEqual({ applied: true });

    expect(mockSqlNotebook?.cells[0]).toMatchObject({
      id: 's1',
      content: 'select 42',
      output: { type: 'table' },
    });
    expect(mockSqlNotebook?.cells[1].content).toBe('# Notes');
  });

  it('runs a cell to its end, the first page as the editor asks for it', async () => {
    await expect(ops()['cell-run']({ cellId: 's1' })).resolves.toEqual({
      status: 'completed',
    });
    // The service stores the output of the cell
    expect(mockRunCell).toHaveBeenCalledWith(
      'c1',
      'nb1',
      's1',
      'select * from orders',
      10,
      0,
    );
  });

  it('does not run a Markdown cell as SQL', async () => {
    await expect(ops()['cell-run']({ cellId: 's2' })).rejects.toThrow(
      'Markdown cells have nothing to run.',
    );
    expect(mockRunCell).not.toHaveBeenCalled();
  });
});

describe('a stored Python notebook', () => {
  const ops = () => pythonNotebookStoreOps(pythonTarget);

  it('gives the state the editor gives, with nothing selected or running', async () => {
    await expect(ops().state({})).resolves.toMatchObject({
      notebookId: 'py-1',
      name: 'Churn',
      pythonVersion: '3.10.17',
      envStatus: 'ready',
      kernelStatus: 'stopped',
      selectedCellId: null,
      runningAll: false,
      cells: [
        { id: 'p1', index: 1, type: 'code', preview: 'x = 1', lines: 2 },
        { id: 'p2', index: 2, type: 'sql', variable: 'df' },
      ],
    });
  });

  it('reads a cell, and says why it could not run now', async () => {
    await expect(ops()['cell-read']({ cellId: 'p2' })).resolves.toEqual({
      cellId: 'p2',
      index: 2,
      type: 'sql',
      variable: 'df',
      source: 'select 1',
      notebookName: 'Churn',
    });

    mockPythonNotebook!.runtime.status = 'missing';
    await expect(ops()['cell-read']({ cellId: 'p1' })).resolves.toMatchObject({
      blocked: 'The environment is not ready. Recreate it from the kernel bar.',
    });

    await expect(ops()['cell-read']({ cellId: 'nope' })).rejects.toThrow(
      'No cell with id nope',
    );
    mockPythonNotebook = null;
    await expect(ops().state({})).rejects.toThrow(
      'Notebook py-1 was not found on connection c1.',
    );
  });

  it('adds cells where asked and names the result of a SQL cell', async () => {
    const [afterFirst, atEnd] = await Promise.all([
      ops()['cell-add']({
        cellType: 'markdown',
        source: '# Title',
        afterCellId: 'p1',
      }),
      ops()['cell-add']({ cellType: 'sql', source: 'select 2' }),
    ]);

    expect(afterFirst).toEqual({ cellId: afterFirst.cellId, index: 2 });
    // `df` is taken by p2
    expect(atEnd).toEqual({ cellId: atEnd.cellId, index: 4, variable: 'df_2' });
    expect(
      mockPythonNotebook?.cells.map((c: AnyRecord) => [c.id, c.cell_type]),
    ).toEqual([
      ['p1', 'code'],
      [afterFirst.cellId, 'markdown'],
      ['p2', 'sql'],
      [atEnd.cellId, 'sql'],
    ]);
  });

  it('changes a cell in place', async () => {
    await expect(
      ops()['cell-update']({ cellId: 'p1', source: 'x = 2' }),
    ).resolves.toEqual({ cellId: 'p1', index: 1 });
    expect(mockPythonNotebook?.cells[0].source).toBe('x = 2');

    // Not while the kernel still has the cell queued
    mockKernel = { status: 'busy', queue: ['p1'] };
    await expect(
      ops()['cell-update']({ cellId: 'p1', source: 'x = 3' }),
    ).rejects.toThrow('The cell is running. Wait for it to finish.');
    expect(mockPythonNotebook?.cells[0].source).toBe('x = 2');
  });

  it('runs a cell on the kernel through the service, which stores the outputs', async () => {
    mockExecuteCell.mockResolvedValue({
      cellId: 'p2',
      status: 'ok',
      execution_count: 3,
      outputs: [{ output_type: 'stream', name: 'stdout', text: 'done\n' }],
    });

    await expect(
      ops()['cell-run']({
        cellId: 'p2',
        expectedSource: 'select 1',
        expectedType: 'sql',
        waitMs: 1_000,
      }),
    ).resolves.toMatchObject({
      cellId: 'p2',
      index: 2,
      status: 'ok',
      executionCount: 3,
      finished: true,
      outputs: [{ kind: 'stream' }],
    });
    expect(mockExecuteCell).toHaveBeenCalledWith(
      'c1',
      'py-1',
      'p2',
      'select 1',
      { cellType: 'sql', variable: 'df' },
    );
  });

  it('reports a run that is still going when the wait is over', async () => {
    mockExecuteCell.mockReturnValue(new Promise(() => undefined));
    mockKernel = { status: 'busy', queue: [] };

    await expect(
      ops()['cell-run']({
        cellId: 'p1',
        expectedSource: 'x = 1\nprint(x)',
        expectedType: 'code',
        waitMs: 10,
      }),
    ).resolves.toMatchObject({
      cellId: 'p1',
      status: 'running',
      finished: false,
    });
    expect(mockExecuteCell).toHaveBeenCalledWith(
      'c1',
      'py-1',
      'p1',
      'x = 1\nprint(x)',
      {},
    );
  });

  it('gives the agent the reason when a run could not start', async () => {
    mockExecuteCell.mockRejectedValue(new Error('The kernel failed to start'));

    await expect(
      ops()['cell-run']({
        cellId: 'p1',
        expectedSource: 'x = 1\nprint(x)',
        expectedType: 'code',
        waitMs: 1_000,
      }),
    ).resolves.toMatchObject({
      status: 'error',
      finished: true,
      outputs: [
        {
          kind: 'error',
          ename: 'ExecutionError',
          evalue: 'The kernel failed to start',
        },
      ],
    });
  });

  it('does not run a cell that changed after it was approved', async () => {
    await expect(
      ops()['cell-run']({
        cellId: 'p1',
        expectedSource: 'something else',
        expectedType: 'code',
        waitMs: 1_000,
      }),
    ).rejects.toThrow(
      'The cell changed after it was approved. Read it and run it again.',
    );
    expect(mockExecuteCell).not.toHaveBeenCalled();
  });

  it('gives the stored result of a cell', async () => {
    mockPythonNotebook!.cells[0].outputs = [
      { output_type: 'stream', name: 'stdout', text: '1\n' },
    ];
    mockPythonNotebook!.cells[0].execution_count = 1;

    await expect(ops()['cell-result']({ cellId: 'p1' })).resolves.toMatchObject(
      {
        cellId: 'p1',
        index: 1,
        type: 'code',
        status: 'ok',
        executionCount: 1,
      },
    );
  });
});

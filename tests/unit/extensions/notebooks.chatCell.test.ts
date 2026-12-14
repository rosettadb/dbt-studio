import {
  readChatCellResult,
  registerChatCellHandlers,
  runChatCell,
} from '../../../src/extensions/notebooks/main/chatCellHandlers';
import {
  CHAT_CELL_RESULT_CHANNEL,
  CHAT_CELL_RUN_CHANNEL,
} from '../../../src/extensions/notebooks/shared/chatCell';

// "Run cell" on a card of the chat: the cell runs where the agent's tools
// would run it, and only as the card shows it.

const mockRequestSql = jest.fn();
const mockRequestPython = jest.fn();
jest.mock('../../../src/extensions/notebooks/main/notebookAgentBridge', () => ({
  NotebookAgentBridge: {
    requestSqlNotebook: (...args: unknown[]) => mockRequestSql(...args),
    requestPythonNotebook: (...args: unknown[]) => mockRequestPython(...args),
  },
}));
const mockKindOf = jest.fn();
jest.mock('../../../src/extensions/notebooks/main/notebookTarget', () => ({
  notebookKindOf: (...args: unknown[]) => mockKindOf(...args),
}));

const target = { connectionId: 'c1', notebookId: 'nb1' };
const cell = { ...target, cellId: 'a', conversationId: 7 };

/** Answers each op of a notebook with what `answers` has for it. */
const notebookOf =
  (answers: Record<string, unknown>) =>
  async (_conversationId: number, _target: unknown, op: string) =>
    answers[op];

const opsOf = (mock: jest.Mock): string[] =>
  mock.mock.calls.map((call) => call[2] as string);

beforeEach(() => {
  mockRequestSql.mockReset();
  mockRequestPython.mockReset();
  mockKindOf.mockReset();
});

describe('a cell of a SQL notebook', () => {
  beforeEach(() => mockKindOf.mockResolvedValue('sql'));

  it('runs to its end in a notebook that is not open, and comes back with its output', async () => {
    const output = { type: 'table', columns: ['id'], data: [{ id: 1 }] };
    mockRequestSql.mockImplementation(
      notebookOf({
        'cell-read': { content: 'select id from users' },
        'cell-run': { status: 'completed' },
        'cell-result': { result: output },
      }),
    );

    await expect(
      runChatCell({ ...cell, expectedSource: 'select id from users' }),
    ).resolves.toEqual({ status: 'done', kind: 'sql', output });
    expect(mockRequestSql).toHaveBeenCalledWith(7, target, 'cell-run', {
      cellId: 'a',
    });
    expect(opsOf(mockRequestSql)).toEqual([
      'cell-read',
      'cell-run',
      'cell-result',
    ]);
  });

  it('is only started in the open notebook, which does not wait for it', async () => {
    mockRequestSql.mockImplementation(
      notebookOf({
        'cell-read': { content: 'select 1' },
        'cell-run': { status: 'triggered' },
      }),
    );

    await expect(
      runChatCell({ ...cell, expectedSource: 'select 1' }),
    ).resolves.toEqual({ status: 'started' });
    expect(opsOf(mockRequestSql)).toEqual(['cell-read', 'cell-run']);
  });

  it('asks first when the statement changes data', async () => {
    mockRequestSql.mockImplementation(
      notebookOf({
        'cell-read': { content: 'delete from users' },
        'cell-run': { status: 'completed' },
        'cell-result': { result: { type: 'empty' } },
      }),
    );

    await expect(
      runChatCell({ ...cell, expectedSource: 'delete from users' }),
    ).resolves.toEqual({
      status: 'needs-confirmation',
      source: 'delete from users',
    });
    expect(opsOf(mockRequestSql)).toEqual(['cell-read']);

    await expect(
      runChatCell({
        ...cell,
        expectedSource: 'delete from users',
        confirmed: true,
      }),
    ).resolves.toMatchObject({ status: 'done', kind: 'sql' });
  });

  it('does not run a cell that reads differently from what the card shows', async () => {
    mockRequestSql.mockImplementation(
      notebookOf({ 'cell-read': { content: 'drop table users' } }),
    );

    await expect(
      runChatCell({ ...cell, expectedSource: 'select 1' }),
    ).resolves.toMatchObject({ status: 'error' });
    expect(opsOf(mockRequestSql)).toEqual(['cell-read']);
  });

  it('reads the last output without running anything', async () => {
    mockRequestSql.mockImplementation(
      notebookOf({ 'cell-result': { result: { type: 'empty' } } }),
    );

    await expect(readChatCellResult(cell)).resolves.toEqual({
      status: 'done',
      kind: 'sql',
      output: { type: 'empty' },
    });
    expect(opsOf(mockRequestSql)).toEqual(['cell-result']);
  });
});

describe('a cell of a Python notebook', () => {
  beforeEach(() => mockKindOf.mockResolvedValue('python'));

  // The outputs as the notebook holds them, not summarized for the agent
  const outputs = [{ output_type: 'stream', name: 'stdout', text: '1\n' }];

  it('runs as the card shows it and comes back with its outputs', async () => {
    const result = { cellId: 'a', outputs: [], finished: true };
    mockRequestPython.mockImplementation(
      notebookOf({
        'cell-read': { type: 'code', source: 'print(1)' },
        'cell-run': result,
        'cell-outputs': { outputs },
      }),
    );

    await expect(
      runChatCell({ ...cell, expectedSource: 'print(1)' }),
    ).resolves.toEqual({ status: 'done', kind: 'python', result, outputs });
    expect(mockRequestPython).toHaveBeenCalledWith(
      7,
      target,
      'cell-run',
      {
        cellId: 'a',
        expectedSource: 'print(1)',
        expectedType: 'code',
        waitMs: 120_000,
      },
      135_000,
    );
    expect(opsOf(mockRequestPython)).toEqual([
      'cell-read',
      'cell-run',
      'cell-outputs',
    ]);
    expect(mockRequestSql).not.toHaveBeenCalled();
  });

  it('reads what a cell last came back with, with its outputs as the notebook holds them', async () => {
    const result = { cellId: 'a', outputs: [] };
    mockRequestPython.mockImplementation(
      notebookOf({ 'cell-result': result, 'cell-outputs': { outputs } }),
    );

    await expect(readChatCellResult(cell)).resolves.toEqual({
      status: 'done',
      kind: 'python',
      result,
      outputs,
    });
    expect(mockRequestPython).toHaveBeenLastCalledWith(
      7,
      target,
      'cell-outputs',
      { cellId: 'a' },
    );
    // Reading runs nothing
    expect(opsOf(mockRequestPython)).toEqual(['cell-result', 'cell-outputs']);
  });

  it('says why a cell cannot run now', async () => {
    mockRequestPython.mockImplementation(
      notebookOf({
        'cell-read': {
          type: 'code',
          source: 'print(1)',
          blocked: 'The environment is still being built.',
        },
      }),
    );

    await expect(
      runChatCell({ ...cell, expectedSource: 'print(1)' }),
    ).resolves.toEqual({
      status: 'error',
      error: 'The environment is still being built.',
    });
    expect(opsOf(mockRequestPython)).toEqual(['cell-read']);
  });

  it('has nothing to run in a Markdown cell', async () => {
    mockRequestPython.mockImplementation(
      notebookOf({ 'cell-read': { type: 'markdown', source: '# Title' } }),
    );

    await expect(
      runChatCell({ ...cell, expectedSource: '# Title' }),
    ).resolves.toMatchObject({ status: 'error' });
    expect(opsOf(mockRequestPython)).toEqual(['cell-read']);
  });
});

describe('the channels of the card', () => {
  it('answer an error of the notebook as an outcome, not as a failed call', async () => {
    const handlers = new Map<string, (...args: any[]) => Promise<unknown>>();
    registerChatCellHandlers({
      ipc: {
        handle: (channel: string, handler: (...args: any[]) => any) => {
          handlers.set(channel, handler);
          return { dispose: () => undefined };
        },
      },
    } as any);
    mockKindOf.mockResolvedValue('sql');
    mockRequestSql.mockRejectedValue(new Error('Notebook nb1 was not found.'));

    await expect(
      handlers.get(CHAT_CELL_RUN_CHANNEL)!(
        {},
        { ...cell, expectedSource: 'x' },
      ),
    ).resolves.toEqual({
      status: 'error',
      error: 'Notebook nb1 was not found.',
    });
    await expect(
      handlers.get(CHAT_CELL_RESULT_CHANNEL)!({}, { connectionId: 'c1' }),
    ).resolves.toEqual({
      status: 'error',
      error: 'The notebook of this cell is not known.',
    });
  });
});

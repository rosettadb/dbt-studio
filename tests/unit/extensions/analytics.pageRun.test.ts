import ConnectorsService from '../../../src/main/services/connectors.service';
import DuckLakeService from '../../../src/main/services/duckLake.service';
import {
  clearStoredPageRuns,
  getStoredPageRun,
  runStoredPage,
  WRITE_DENIED_ERROR,
} from '../../../src/extensions/analytics/main/analyticsPageRun';

// Running the SQL blocks of a stored Analytics page in the main process, for
// the AI agent, when the page is not open in a window.

// Studio's connections have their own tests; here only what is asked of them.
jest.mock('../../../src/main/services/connectors.service', () => ({
  __esModule: true,
  default: { executeQueryForConnection: jest.fn() },
}));
jest.mock('../../../src/main/services/duckLake.service', () => ({
  __esModule: true,
  default: { executeQuery: jest.fn() },
}));
// Only its check for plain reads is used; the agent runtime is not loaded.
jest.mock('../../../src/main/services/agent.service', () => ({
  __esModule: true,
  default: { getAgentContext: jest.fn() },
}));

const onConnection = ConnectorsService.executeQueryForConnection as jest.Mock;
const onDuckLake = DuckLakeService.executeQuery as jest.Mock;

const page = (...blocks: Array<[name: string, sql: string]>) =>
  blocks.map(([name, sql]) => `\`\`\`sql ${name}\n${sql}\n\`\`\``).join('\n\n');

beforeEach(() => {
  jest.clearAllMocks();
  clearStoredPageRuns();
});

describe('running a stored Analytics page', () => {
  it('runs every SQL block on the connection, capped like the editor, and sums the rows up', async () => {
    const rows = Array.from({ length: 8 }, (_, n) => ({
      n,
      label: `row ${n}`,
    }));
    onConnection.mockResolvedValue({ success: true, data: rows, duration: 12 });

    const summary = await runStoredPage(
      'c1',
      'p1',
      page(['numbers', 'select n, label from t']),
    );

    expect(onConnection).toHaveBeenCalledWith({
      connectionId: 'c1',
      query:
        'SELECT * FROM (\nselect n, label from t\n) AS _limit_wrapper LIMIT 500',
    });
    expect(summary).toEqual({
      statuses: { numbers: 'success' },
      errors: { numbers: null },
      durations: { numbers: 12 },
      results: {
        numbers: {
          rowCount: 8,
          columns: ['n', 'label'],
          // The agent sees the first five rows only
          rowsPreview: rows.slice(0, 5),
        },
      },
    });
  });

  it('runs a DuckLake page on its instance, as written', async () => {
    onDuckLake.mockResolvedValue({
      success: true,
      data: [{ total: 3 }],
      duration: 2,
    });

    const summary = await runStoredPage(
      'ducklake-lake1',
      'p1',
      page(['totals', 'select count(*) as total from t']),
    );

    expect(onDuckLake).toHaveBeenCalledWith({
      instanceId: 'lake1',
      query: 'select count(*) as total from t',
      limit: 500,
      offset: 0,
    });
    expect(onConnection).not.toHaveBeenCalled();
    expect(summary.statuses).toEqual({ totals: 'success' });
  });

  it('makes the values of a driver plain JSON', async () => {
    onConnection.mockResolvedValue({
      success: true,
      data: [
        {
          small: BigInt(7),
          huge: BigInt('9007199254740993'),
          at: new Date('2026-01-02T03:04:05.000Z'),
        },
      ],
    });

    const summary = await runStoredPage('c1', 'p1', page(['a', 'select 1']));

    expect(summary.results.a.rowsPreview).toEqual([
      { small: 7, huge: '9007199254740993', at: '2026-01-02T03:04:05.000Z' },
    ]);
    expect(() => JSON.stringify(summary)).not.toThrow();
  });

  it('runs a block after the block it reads, with that block inlined', async () => {
    onConnection.mockResolvedValue({ success: true, data: [{ n: 1 }] });

    await runStoredPage(
      'c1',
      'p1',
      // Written in the wrong order on purpose
      page(
        ['top', 'select * from {{base}} limit 1'],
        ['base', 'select n from t'],
      ),
    );

    const queries = onConnection.mock.calls.map(([call]) => call.query);
    expect(queries).toHaveLength(2);
    expect(queries[0]).toContain('select n from t');
    expect(queries[0]).not.toContain('limit 1');
    expect(queries[1]).toContain('select * from (select n from t) limit 1');
  });

  it('does not run a block that is not a plain read unless the user allows it', async () => {
    onDuckLake.mockResolvedValue({ success: true, data: [{ n: 1 }] });
    const blocks = page(
      ['cleanup', 'delete from t'],
      ['numbers', 'select n from t'],
    );

    // Nobody to ask: it does not run, the reads do.
    const unasked = await runStoredPage('ducklake-lake1', 'p1', blocks);
    expect(unasked.statuses).toEqual({ cleanup: 'error', numbers: 'success' });
    expect(unasked.errors.cleanup).toBe(WRITE_DENIED_ERROR);
    expect(onDuckLake.mock.calls.map(([call]) => call.query)).toEqual([
      'select n from t',
    ]);

    // Asked and denied.
    onDuckLake.mockClear();
    const deny = jest.fn(async () => false);
    const denied = await runStoredPage('ducklake-lake1', 'p1', blocks, deny);
    expect(deny).toHaveBeenCalledTimes(1);
    expect(deny).toHaveBeenCalledWith('cleanup', 'delete from t');
    expect(denied.errors.cleanup).toBe(WRITE_DENIED_ERROR);
    expect(onDuckLake).toHaveBeenCalledTimes(1);

    // Asked and allowed.
    onDuckLake.mockClear();
    const allowed = await runStoredPage(
      'ducklake-lake1',
      'p1',
      blocks,
      async () => true,
    );
    expect(allowed.statuses).toEqual({
      cleanup: 'success',
      numbers: 'success',
    });
    expect(onDuckLake).toHaveBeenCalledTimes(2);
  });

  it('reports a failed query on its block and goes on with the others', async () => {
    onConnection
      .mockResolvedValueOnce({
        success: false,
        error: 'no such table',
        duration: 1,
      })
      .mockRejectedValueOnce(new Error('connection lost'))
      .mockResolvedValueOnce({ success: true, data: [{ n: 1 }], duration: 3 });

    const summary = await runStoredPage(
      'c1',
      'p1',
      page(['a', 'select 1'], ['b', 'select 2'], ['c', 'select 3']),
    );

    expect(summary.statuses).toEqual({ a: 'error', b: 'error', c: 'success' });
    expect(summary.errors).toEqual({
      a: 'no such table',
      b: 'connection lost',
      c: null,
    });
    expect(summary.results.c.rowCount).toBe(1);
  });

  it('runs nothing when the blocks of the page do not fit together', async () => {
    const summary = await runStoredPage(
      'c1',
      'p1',
      page(['top', 'select * from {{nowhere}}']),
    );

    expect(onConnection).not.toHaveBeenCalled();
    expect(summary.statuses).toEqual({ top: 'error' });
    expect(summary.errors.top).toEqual(expect.any(String));
    expect(summary.results).toEqual({});
  });

  it('has nothing to run on a page without SQL blocks', async () => {
    await expect(runStoredPage('c1', 'p1', '# Only text')).resolves.toEqual({
      statuses: {},
      errors: {},
      durations: {},
      results: {},
    });
    expect(onConnection).not.toHaveBeenCalled();
  });

  it('keeps the outcome of the last run of each page, until it is cleared', async () => {
    onConnection.mockResolvedValue({ success: true, data: [{ n: 1 }] });
    expect(getStoredPageRun('c1', 'p1')).toBeUndefined();

    const first = await runStoredPage('c1', 'p1', page(['a', 'select 1']));
    onConnection.mockResolvedValue({ success: true, data: [] });
    const second = await runStoredPage('c1', 'p2', page(['b', 'select 2']));

    expect(getStoredPageRun('c1', 'p1')).toBe(first);
    expect(getStoredPageRun('c1', 'p2')).toBe(second);
    // The same page id on another connection is another page
    expect(getStoredPageRun('c2', 'p1')).toBeUndefined();

    clearStoredPageRuns();
    expect(getStoredPageRun('c1', 'p1')).toBeUndefined();
  });
});

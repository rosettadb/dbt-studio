import React from 'react';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import {
  runPlainSql,
  usePlainSqlRun,
} from '../../../src/extensions/sql/renderer/fileView/results/plainSqlRunStore';
import { plainSqlResultsPanel } from '../../../src/extensions/sql/renderer/fileView/results/PlainSqlResultsPanel';
import { bindDbtApi } from '../../../src/extensions/sql/renderer/fileView/runsAsWritten';
import { isDbtSqlFile } from '../../../src/extensions/dbt/renderer/run/sqlFileKind';

// --- what the store and the panel use from Studio --------------------------

const mockGetConnectionById = jest.fn();
const mockQueryData = jest.fn();
const mockToastError = jest.fn();
let mockActiveFilePath: string | undefined;

jest.mock('react-toastify', () => ({
  toast: {
    error: (message: string) => mockToastError(message),
    success: jest.fn(),
  },
}));
jest.mock('../../../src/extensionApi/studio/connectorsService', () => ({
  getConnectionById: (id: string) => mockGetConnectionById(id),
  queryData: (body: unknown) => mockQueryData(body),
}));
const mockSaveFile = jest.fn();
jest.mock('../../../src/extensionApi/studio/ipcClient', () => ({
  client: { post: (...args: unknown[]) => mockSaveFile(...args) },
}));
jest.mock('../../../src/extensionApi/studio/tabs', () => ({
  useTabs: () => ({ activeFilePath: mockActiveFilePath }),
}));
jest.mock('../../../src/extensionApi/studio/customTable', () => ({
  CustomTable: ({ name, rows, columns }: any) => (
    <div data-testid="result-table">
      {name}
      {rows.map((row: Record<string, unknown>, index: number) => (
        // eslint-disable-next-line react/no-array-index-key
        <div key={index} data-testid="result-row">
          {columns.map((column: any) => (
            <span key={column.id}>{column.render(row)}</span>
          ))}
        </div>
      ))}
    </div>
  ),
}));
jest.mock('../../../src/extensionApi/studio/queryResultVisualization', () => ({
  QueryResultVisualization: () => (
    <div data-testid="result-chart">
      <svg data-testid="chart-svg" />
    </div>
  ),
}));

// Which files are dbt SQL is asked from the dbt extension, as when both run.
bindDbtApi({
  extensions: { getExports: () => ({ isDbtSqlFile }) },
} as any);

const project = { id: 'p1', name: 'shop', path: '/shop' } as any;
const warehouse = { id: 'c1', connection: { type: 'postgres', name: 'wh' } };

/** A query whose answer the test hands back when it wants to. */
const deferredQuery = () => {
  let answer: (value: unknown) => void = () => {};
  const answered = new Promise((resolve) => {
    answer = resolve;
  });
  mockQueryData.mockImplementationOnce(() => answered);
  return answer;
};
const rowsOf = (...data: Record<string, unknown>[]) => ({
  success: true,
  data,
  fields: Object.keys(data[0] ?? {}).map((name) => ({ name, type: 'text' })),
});

const run = (sql: string, connectionId = 'c1') =>
  runPlainSql({ project, connectionId, sql, limit: 100 });

beforeEach(() => {
  jest.clearAllMocks();
  // Drops answers a test set up but did not use
  mockQueryData.mockReset();
  mockActiveFilePath = undefined;
  mockGetConnectionById.mockResolvedValue(warehouse);
});

describe('SQL Editor, plain SQL runs: the run store', () => {
  it('runs the SQL as written on the picked connection and keeps the result', async () => {
    mockQueryData.mockResolvedValue(rowsOf({ id: 1 }));
    const { result } = renderHook(() => usePlainSqlRun());

    await act(() => run('select 1 as id'));

    expect(mockGetConnectionById).toHaveBeenCalledWith('c1');
    expect(mockQueryData).toHaveBeenCalledWith({
      connection: warehouse.connection,
      query: 'select 1 as id',
      projectName: 'shop',
      limit: 100,
    });
    expect(result.current).toEqual(
      expect.objectContaining({
        projectId: 'p1',
        sql: 'select 1 as id',
        isRunning: false,
        error: undefined,
        result: expect.objectContaining({
          data: [{ id: 1 }],
          duration: expect.any(Number),
        }),
      }),
    );
  });

  it('shows it is running, and raises the activity so the panel comes to the front', async () => {
    const answer = deferredQuery();
    const { result } = renderHook(() => usePlainSqlRun());
    const activityBefore = result.current.activity;

    let running: Promise<void>;
    act(() => {
      running = run('select 1');
    });

    expect(result.current.isRunning).toBe(true);
    expect(result.current.activity).toBe(activityBefore + 1);
    await act(async () => {
      answer(rowsOf({ a: 1 }));
      await running;
    });
    expect(result.current.isRunning).toBe(false);
  });

  it('a slow older run that finishes last does not replace the newer result', async () => {
    const answerSlow = deferredQuery();
    const answerFast = deferredQuery();
    const { result } = renderHook(() => usePlainSqlRun());

    let slow: Promise<void>;
    let fast: Promise<void>;
    act(() => {
      slow = run('select pg_sleep(5)');
      fast = run('select 2 as fresh');
    });
    await act(async () => {
      answerFast(rowsOf({ fresh: 2 }));
      await fast;
    });
    await act(async () => {
      answerSlow(rowsOf({ stale: 1 }));
      await slow;
    });

    expect(result.current.sql).toBe('select 2 as fresh');
    expect(result.current.result?.data).toEqual([{ fresh: 2 }]);
  });

  it('an older run finishing while a newer one still runs leaves it running', async () => {
    const answerOld = deferredQuery();
    deferredQuery();
    const { result } = renderHook(() => usePlainSqlRun());

    let old: Promise<void>;
    act(() => {
      old = run('select 1');
      run('select 2');
    });
    await act(async () => {
      answerOld(rowsOf({ a: 1 }));
      await old;
    });

    expect(result.current.isRunning).toBe(true);
    expect(result.current.result).toBeUndefined();
  });

  it('a late error from an older run is neither shown nor toasted', async () => {
    const answerOld = deferredQuery();
    mockQueryData.mockResolvedValueOnce(rowsOf({ ok: 1 }));
    const { result } = renderHook(() => usePlainSqlRun());

    let old: Promise<void>;
    await act(async () => {
      old = run('select broken');
      await run('select 1 as ok');
    });
    await act(async () => {
      answerOld({ success: false, error: 'syntax error' });
      await old;
    });

    expect(result.current.error).toBeUndefined();
    expect(mockToastError).not.toHaveBeenCalled();
  });

  it('shows and toasts the database error of a failed query', async () => {
    mockQueryData.mockResolvedValue({ success: false, error: 'no such table' });
    const { result } = renderHook(() => usePlainSqlRun());

    await act(() => run('select * from nope'));

    expect(result.current.error).toBe('no such table');
    expect(result.current.result).toBeUndefined();
    expect(mockToastError).toHaveBeenCalledWith('Query failed: no such table');
  });

  it('fails cleanly when the connection no longer exists', async () => {
    mockGetConnectionById.mockResolvedValue(undefined);
    const { result } = renderHook(() => usePlainSqlRun());

    await act(() => run('select 1', 'gone'));

    expect(mockQueryData).not.toHaveBeenCalled();
    expect(result.current.error).toBe('Database connection not found');
  });
});

describe('SQL Editor, plain SQL runs: the SQL RESULTS panel', () => {
  const { useState: usePanelState, Component: Panel } = plainSqlResultsPanel;
  const otherProject = { ...project, id: 'p2' };

  it('is a tab of its own, apart from Studio’s Query Results', () => {
    expect(plainSqlResultsPanel).toEqual(
      expect.objectContaining({
        // The id is from when the dbt extension had the panel
        id: 'dbt.plainSqlResults',
        label: 'SQL RESULTS',
      }),
    );
  });

  it('shows while a plain .sql file is open, before anything ran', () => {
    mockActiveFilePath = '/shop/scratch/check.sql';

    const { result } = renderHook(() =>
      usePanelState({ project: otherProject }),
    );

    expect(result.current.visible).toBe(true);
  });

  it('stays hidden for a model when nothing of the project ran', () => {
    mockActiveFilePath = '/shop/models/orders.sql';

    const { result } = renderHook(() =>
      usePanelState({ project: otherProject }),
    );

    // A number before the first run, so that run counts as a rise
    expect(result.current).toEqual({ visible: false, activity: 0 });
  });

  it('comes to the front on a run of its project, and only its project', async () => {
    mockQueryData.mockResolvedValue(rowsOf({ a: 1 }));
    const mine = renderHook(() => usePanelState({ project }));
    const other = renderHook(() => usePanelState({ project: otherProject }));
    const before = mine.result.current.activity ?? 0;

    await act(() => run('select 1'));

    expect(mine.result.current.visible).toBe(true);
    expect(mine.result.current.activity).toBeGreaterThan(before);
    expect(other.result.current.activity).toBe(0);
  });

  it('shows in a project without dbt too, where every .sql file is plain SQL', () => {
    const analyticsProject = { ...otherProject, type: 'analytics' };
    mockActiveFilePath = '/shop/queries/example.sql';
    const inQueries = renderHook(() =>
      usePanelState({ project: analyticsProject }),
    );
    expect(inQueries.result.current.visible).toBe(true);

    // A folder named models means nothing without dbt
    mockActiveFilePath = '/shop/models/orders.sql';
    const inModels = renderHook(() =>
      usePanelState({ project: analyticsProject }),
    );
    expect(inModels.result.current.visible).toBe(true);
  });

  it('stays hidden for a file that is not SQL', () => {
    mockActiveFilePath = '/shop/README.md';

    const { result } = renderHook(() =>
      usePanelState({ project: otherProject }),
    );

    expect(result.current).toEqual({ visible: false, activity: 0 });
  });

  it('shows the result as a table, with the SQL and how long it took', async () => {
    mockQueryData.mockResolvedValue(
      rowsOf({ id: 1, name: null }, { id: 2, name: 'b' }),
    );
    await act(() => run('select id,\n  name from t'));

    render(<Panel project={project} />);

    expect(screen.getAllByTestId('result-row')).toHaveLength(2);
    // The SQL on one line, and NULL for a missing value
    expect(screen.getByText('select id, name from t')).toBeInTheDocument();
    expect(screen.getByText('NULL')).toBeInTheDocument();
    expect(screen.getByText(/^\d+(\.\d+)?m?s$/)).toBeInTheDocument();
  });

  it('switches to a chart with a PNG export, and back', async () => {
    mockQueryData.mockResolvedValue(rowsOf({ day: 'mon', total: 3 }));
    await act(() => run('select day, total from sales'));
    render(<Panel project={project} />);

    fireEvent.click(screen.getByTestId('plain-sql-view-chart'));

    expect(screen.getByTestId('result-chart')).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /export png/i }),
    ).toBeInTheDocument();
    expect(screen.queryByTestId('result-table')).toBeNull();

    fireEvent.click(screen.getByTestId('plain-sql-view-table'));
    expect(screen.getByTestId('result-table')).toBeInTheDocument();
  });

  it('shows how many rows a command changed', async () => {
    mockQueryData.mockResolvedValue({
      success: true,
      isCommand: true,
      rowCount: 3,
    });
    await act(() => run('delete from t'));

    render(<Panel project={project} />);

    expect(screen.getByText(/3 rows affected/)).toBeInTheDocument();
  });

  it('shows the error of a failed run', async () => {
    mockQueryData.mockResolvedValue({ success: false, error: 'no such table' });
    await act(() => run('select * from nope'));

    render(<Panel project={project} />);

    expect(screen.getByRole('alert')).toHaveTextContent('no such table');
  });

  it("shows a hint, not another project's result", async () => {
    mockQueryData.mockResolvedValue(rowsOf({ id: 1 }));
    await act(() => run('select 1 as id'));

    render(<Panel project={otherProject} />);

    expect(screen.queryByTestId('result-table')).toBeNull();
    expect(
      screen.getByText(/Run a statement of a plain .sql file/),
    ).toBeInTheDocument();
  });
});

describe('SQL Editor, plain SQL runs: exporting the chart as PNG', () => {
  const { Component: Panel } = plainSqlResultsPanel;
  // The test browser loads no images: the test says when one has loaded
  let loadImage: () => void;
  const RealImage = window.Image;

  beforeEach(() => {
    (window as any).Image = function FakeImage(this: any) {
      Object.defineProperty(this, 'src', {
        set: () => {
          loadImage = () => this.onload();
        },
      });
    };
    (URL as any).createObjectURL = jest.fn(() => 'blob:chart');
    (URL as any).revokeObjectURL = jest.fn();
    jest
      .spyOn(SVGElement.prototype, 'getBoundingClientRect')
      .mockReturnValue({ width: 400, height: 200 } as DOMRect);
  });

  afterEach(() => {
    window.Image = RealImage;
    jest.restoreAllMocks();
  });

  it('saves nothing when a new run takes the chart away while it loads', async () => {
    mockQueryData.mockResolvedValueOnce(rowsOf({ day: 'mon', total: 3 }));
    await act(() => run('select day, total from sales'));
    render(<Panel project={project} />);
    fireEvent.click(screen.getByTestId('plain-sql-view-chart'));
    fireEvent.click(screen.getByRole('button', { name: /export png/i }));

    // A new run starts before the chart image has loaded
    deferredQuery();
    act(() => {
      run('select 1');
    });
    expect(screen.queryByTestId('chart-svg')).toBeNull();
    await act(async () => loadImage());

    expect(mockSaveFile).not.toHaveBeenCalled();
    expect(mockToastError).toHaveBeenCalledWith(
      'The chart changed before it could be exported',
    );
  });
});

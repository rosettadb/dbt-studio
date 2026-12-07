import React from 'react';
import {
  act,
  fireEvent,
  render,
  renderHook,
  screen,
} from '@testing-library/react';
import { ThemeProvider, createTheme } from '@mui/material/styles';
import { ProjectQueryResultsPanel } from '../../../../src/renderer/components/projectQueryResults/ProjectQueryResultsPanel';
import type { ProjectQueryPanelState } from '../../../../src/renderer/components/projectQueryResults/types';
import { useProjectQueryResultsPanel } from '../../../../src/renderer/hooks/useProjectQueryResultsPanel';
import { useProjectSqlExecution } from '../../../../src/renderer/hooks/useProjectSqlExecution';

// The results table only needs useLocalStorage from the hooks barrel; the
// rest of it pulls in the whole app.
jest.mock('../../../../src/renderer/hooks', () => ({
  useLocalStorage: jest.requireActual(
    '../../../../src/renderer/hooks/useLocalStorage',
  ).default,
}));
// The chart libraries are not needed to check the table view
jest.mock(
  '../../../../src/renderer/components/queryResult/queryVisualization/QueryResultVisualization',
  () => ({ QueryResultVisualization: () => <div data-testid="chart" /> }),
);

const mockQueryData = jest.fn();
jest.mock('../../../../src/renderer/services/connectors.service', () => ({
  getConnectionById: async () => ({ connection: { type: 'duckdb' } }),
  queryData: (args: unknown) => mockQueryData(args),
}));
beforeEach(() => {
  mockQueryData.mockReset();
  mockQueryData.mockResolvedValue({ success: true, data: [], fields: [] });
});
jest.mock('react-toastify', () => ({ toast: { error: jest.fn() } }));

const baseState: ProjectQueryPanelState = {
  activeTab: 'preview',
  limit: 500,
  isRunning: false,
  history: [],
  bookmarks: [],
  rawSql: 'select major from students',
  result: {
    success: true,
    fields: [{ name: 'major', type: 'text' }],
    data: [{ major: 'Physics' }, { major: 'Mathematics' }] as any[],
    duration: 26,
  },
  lastDurationMs: 26,
};

const renderPanel = (state: Partial<ProjectQueryPanelState>) =>
  render(
    <ThemeProvider theme={createTheme()}>
      <ProjectQueryResultsPanel
        state={{ ...baseState, ...state }}
        onTabChange={jest.fn()}
        onLimitChange={jest.fn()}
        onClear={jest.fn()}
      />
    </ThemeProvider>,
  );

describe('Query Results panel', () => {
  it('after a dbt model run: the Preview, SQL, History and Bookmarks tabs and the Limit box', () => {
    renderPanel({ fromPlainSqlFile: false });

    [/Preview 500 rows/, /^SQL$/, /History/, /Bookmarks/].forEach((tab) =>
      expect(screen.getByRole('tab', { name: tab })).toBeInTheDocument(),
    );
    expect(screen.getByLabelText('Limit')).toBeInTheDocument();
    expect(screen.getByText('Physics')).toBeInTheDocument();
  });

  it('after a plain SQL file run: only the result, like the SQL editor', () => {
    renderPanel({ fromPlainSqlFile: true });

    expect(screen.queryByRole('tab')).toBeNull();
    expect(screen.queryByLabelText('Limit')).toBeNull();
    expect(screen.getByText('Physics')).toBeInTheDocument();
    expect(screen.getByText('26ms')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: /Export/ })).toBeInTheDocument();
  });

  it('shows the SQL that ran in the result header, the compiled SQL if any', () => {
    renderPanel({
      fromPlainSqlFile: false,
      rawSql: 'select * from {{ ref("students") }}',
      compiledSql: 'select * from main.students',
    });

    expect(screen.getByText('select * from main.students')).toBeInTheDocument();
  });

  it('switches the result between a table and a chart', () => {
    renderPanel({ fromPlainSqlFile: true });

    fireEvent.click(screen.getByRole('button', { name: 'Table' }));
    fireEvent.click(screen.getByRole('menuitem', { name: 'Chart' }));

    expect(screen.getByTestId('chart')).toBeInTheDocument();
  });

  it('after a plain SQL file run: still shows an error', () => {
    renderPanel({
      fromPlainSqlFile: true,
      result: undefined,
      error: 'syntax error at or near "from"',
    });

    expect(
      screen.getByText('syntax error at or near "from"'),
    ).toBeInTheDocument();
    expect(screen.queryByRole('tab')).toBeNull();
  });
});

describe('Query Results panel state: where the last run came from', () => {
  it('each run sets it, and a run that does not say is a model run', () => {
    const { result } = renderHook(() => useProjectQueryResultsPanel('p1'));

    act(() => result.current.startPreview({ fromPlainSqlFile: true }));
    expect(result.current.state.fromPlainSqlFile).toBe(true);

    // A history re-run, or a model's Execute Query
    act(() => result.current.startPreview({ rawSql: 'select 1' }));
    expect(result.current.state.fromPlainSqlFile).toBe(false);
  });

  it('goes back to the full panel when the project changes', () => {
    const { result, rerender } = renderHook(
      ({ projectId }) => useProjectQueryResultsPanel(projectId),
      { initialProps: { projectId: 'p1' } },
    );

    act(() => result.current.startPreview({ fromPlainSqlFile: true }));
    rerender({ projectId: 'p2' });

    expect(result.current.state.fromPlainSqlFile).toBeUndefined();
  });
});

describe('Query Results panel state: a run that finishes after a newer one', () => {
  const run = (rawSql: string) => ({
    projectId: 'p1',
    projectName: 'shop',
    rawSql,
    result: { data: [{ sql: rawSql }], fields: [] } as any,
  });

  it('only goes into History; the newer result stays on screen', () => {
    const { result } = renderHook(() => useProjectQueryResultsPanel('p1'));

    act(() => result.current.startPreview({ rawSql: 'select 2' }));
    act(() => result.current.completePreview(run('select 2')));
    act(() =>
      result.current.completePreview({
        ...run('select 1'),
        supersededByNewerRun: true,
      }),
    );

    expect(result.current.state.rawSql).toBe('select 2');
    expect(result.current.state.result?.data).toEqual([{ sql: 'select 2' }]);
    expect(result.current.state.history.map((item) => item.rawSql)).toEqual([
      'select 1',
      'select 2',
    ]);
  });

  it('does not show its error over the newer run, still running', () => {
    const { result } = renderHook(() => useProjectQueryResultsPanel('p1'));

    act(() => result.current.startPreview({ rawSql: 'select 2' }));
    act(() =>
      result.current.failPreview({
        ...run('select nope'),
        errorMessage: 'syntax error',
        supersededByNewerRun: true,
      }),
    );

    expect(result.current.state.isRunning).toBe(true);
    expect(result.current.state.error).toBeUndefined();
    expect(result.current.state.history[0]).toEqual(
      expect.objectContaining({ rawSql: 'select nope', status: 'error' }),
    );
  });
});

describe('Running project SQL', () => {
  it('tells the panel the run came from a plain SQL file', async () => {
    const onStart = jest.fn();
    const { result } = renderHook(() => useProjectSqlExecution({ onStart }));

    await act(async () => {
      await result.current.executeProjectSql({
        project: { id: 'p1', name: 'shop', connectionId: 'c1' } as any,
        filePath: '/shop/analyses/a.sql',
        rawSql: 'select 1',
        fromPlainSqlFile: true,
      });
    });

    expect(onStart).toHaveBeenCalledWith(
      expect.objectContaining({ fromPlainSqlFile: true }),
    );
  });

  it('marks a run that finishes after a newer one started', async () => {
    let finishFirstRun!: (response: unknown) => void;
    mockQueryData.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          finishFirstRun = resolve;
        }),
    );
    const onSuccess = jest.fn();
    const { result } = renderHook(() => useProjectSqlExecution({ onSuccess }));
    const project = { id: 'p1', name: 'shop', connectionId: 'c1' } as any;

    let firstRun!: Promise<unknown>;
    await act(async () => {
      firstRun = result.current.executeProjectSql({
        project,
        rawSql: 'select 1',
      });
      await result.current.executeProjectSql({ project, rawSql: 'select 2' });
    });
    await act(async () => {
      finishFirstRun({ success: true, data: [], fields: [] });
      await firstRun;
    });

    expect(
      onSuccess.mock.calls.map(([payload]) => [
        payload.rawSql,
        payload.supersededByNewerRun,
      ]),
    ).toEqual([
      ['select 2', false],
      ['select 1', true],
    ]);
  });
});

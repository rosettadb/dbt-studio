import {
  createSqlResultInspectorTools,
  createStudioSqlTools,
  snapshotOfQueryResponse,
} from '../../../../../src/main/services/ai/tools/studio/sql.tools';
import { createStudioDuckLakeTools } from '../../../../../src/main/services/ai/tools/studio/ducklake.tools';
import { setSqlEditorLink } from '../../../../../src/main/services/ai/tools/studio/sqlEditorLink';
import { AgentQueryRunsService } from '../../../../../src/main/services/ai/agentQueryRuns.service';
import AgentService from '../../../../../src/main/services/agent.service';
import ConnectorsService from '../../../../../src/main/services/connectors.service';
import DuckLakeService from '../../../../../src/main/services/duckLake.service';
import { TerminalConfirmGate } from '../../../../../src/main/services/ai/tools/terminalConfirmGate';

jest.mock('../../../../../src/main/services/agent.service', () => ({
  __esModule: true,
  default: { getAgentContext: jest.fn() },
}));
jest.mock('../../../../../src/main/services/connectors.service', () => ({
  __esModule: true,
  default: {
    executeQueryForConnection: jest.fn(),
    extractSchemaFromConnection: jest.fn(),
    getConnectionById: jest.fn(),
  },
}));
jest.mock('../../../../../src/main/services/duckLake.service', () => ({
  __esModule: true,
  default: { executeQuery: jest.fn(), extractSchema: jest.fn() },
}));
jest.mock('../../../../../src/main/services/ai/tools/toolRegistry', () => ({
  isToolEnabled: jest.fn(() => true),
}));
jest.mock(
  '../../../../../src/main/services/ai/tools/terminalConfirmGate',
  () => ({
    TerminalConfirmGate: { request: jest.fn() },
  }),
);

const context = AgentService.getAgentContext as jest.Mock;
const runQuery = ConnectorsService.executeQueryForConnection as jest.Mock;
const extractSchema =
  ConnectorsService.extractSchemaFromConnection as jest.Mock;
const runDuckLake = DuckLakeService.executeQuery as jest.Mock;
const confirm = TerminalConfirmGate.request as jest.Mock;

const call = (tool: any, input: Record<string, unknown>) =>
  tool.execute(input, { toolCallId: 't', messages: [] });

const editor = () => ({
  show: jest.fn(async () => true),
  run: jest.fn(async () => true),
  results: jest.fn(async () => undefined as any),
});

describe("Studio's SQL query tools", () => {
  let unlink: (() => void) | undefined;
  const link = (next: ReturnType<typeof editor>) => {
    unlink = setSqlEditorLink(next);
    return next;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    AgentQueryRunsService.resetForFactoryReset();
    context.mockReturnValue({ connectionId: 'c1', event: { sender: {} } });
    runQuery.mockResolvedValue({
      success: true,
      data: [{ id: 1 }, { id: 2 }],
      fields: [{ name: 'id', type: 23 }],
      rowCount: 2,
      duration: 12,
    });
  });

  afterEach(() => {
    unlink?.();
    unlink = undefined;
  });

  describe('studio_sql_query', () => {
    it('runs the statement itself and returns the rows when no SQL Editor is linked', async () => {
      const tools = createStudioSqlTools(7);

      const result = await call(tools.studio_sql_query, {
        sql: 'select id from t',
      });

      expect(runQuery).toHaveBeenCalledWith({
        connectionId: 'c1',
        query: 'select id from t',
      });
      expect(result.ok).toBe(true);
      expect(result.output).toContain('Query Results (2 rows total');
      expect(result.output).toContain('Row 1: {"id":1}');
      expect(result.output).toContain(
        'no need to call studio_sql_get_agent_run_result',
      );
      expect(result.meta).toMatchObject({
        status: 'success',
        totalRowCount: 2,
        connectionId: 'c1',
      });
    });

    it('runs it itself when the editor of the connection is not open', async () => {
      const sqlEditor = link(editor());
      sqlEditor.show.mockResolvedValue(false);
      const tools = createStudioSqlTools(7);

      const result = await call(tools.studio_sql_query, { sql: 'select 1' });

      expect(sqlEditor.show).toHaveBeenCalledWith({
        conversationId: 7,
        connectionId: 'c1',
        sql: 'select 1',
      });
      expect(sqlEditor.run).not.toHaveBeenCalled();
      expect(runQuery).toHaveBeenCalledTimes(1);
      expect(result.ok).toBe(true);
    });

    it('shows and runs it in the open editor, and leaves the result to studio_sql_get_agent_run_result', async () => {
      const sqlEditor = link(editor());
      const tools = createStudioSqlTools(7);

      const result = await call(tools.studio_sql_query, { sql: 'select 1' });

      expect(sqlEditor.show).toHaveBeenCalledTimes(1);
      expect(sqlEditor.run).toHaveBeenCalledWith({
        conversationId: 7,
        connectionId: 'c1',
        sql: 'select 1',
      });
      expect(runQuery).not.toHaveBeenCalled();
      expect(result).toMatchObject({ ok: true });
      expect(result.output).toContain('studio_sql_get_agent_run_result');
    });

    it('runs it itself when the editor closed between showing and running', async () => {
      const sqlEditor = link(editor());
      sqlEditor.run.mockResolvedValue(false);
      const tools = createStudioSqlTools(7);

      const result = await call(tools.studio_sql_query, { sql: 'select 1' });

      expect(runQuery).toHaveBeenCalledTimes(1);
      expect(result.output).toContain('Query Results');
    });

    it('does not fail the statement when the editor cannot be reached', async () => {
      const sqlEditor = link(editor());
      sqlEditor.show.mockRejectedValue(new Error('No window answered'));
      const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
      const tools = createStudioSqlTools(7);

      const result = await call(tools.studio_sql_query, { sql: 'select 1' });

      expect(result.ok).toBe(true);
      expect(runQuery).toHaveBeenCalledTimes(1);
      warn.mockRestore();
    });

    it('takes the connection it is called with over the one of the chat', async () => {
      const tools = createStudioSqlTools(7);

      await call(tools.studio_sql_query, {
        sql: 'select 1',
        connectionId: 'other',
      });

      expect(runQuery).toHaveBeenCalledWith({
        connectionId: 'other',
        query: 'select 1',
      });
    });

    it('needs a connection', async () => {
      context.mockReturnValue({ event: { sender: {} } });
      const tools = createStudioSqlTools(7);

      const result = await call(tools.studio_sql_query, { sql: 'select 1' });

      expect(result.ok).toBe(false);
      expect(result.error).toMatch(/Pass connectionId/);
      expect(runQuery).not.toHaveBeenCalled();
    });

    it('asks the user before a statement that changes data, with and without the editor', async () => {
      confirm.mockResolvedValue(false);
      const tools = createStudioSqlTools(7);

      const denied = await call(tools.studio_sql_query, {
        sql: 'delete from t',
      });

      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({
          conversationId: 7,
          toolName: 'studio_sql_query',
          cwd: 'connection:c1',
        }),
      );
      expect(denied).toMatchObject({
        ok: false,
        error: 'Query denied by user',
        meta: { requiresApproval: true },
      });
      expect(runQuery).not.toHaveBeenCalled();

      confirm.mockResolvedValue(true);
      runQuery.mockResolvedValue({ success: true, rowCount: 3, duration: 4 });
      const allowed = await call(tools.studio_sql_query, {
        sql: 'delete from t',
      });
      expect(allowed.ok).toBe(true);
      expect(allowed.output).toContain('Command executed successfully');
      expect(allowed.output).toContain('3 row(s) affected');

      const sqlEditor = link(editor());
      confirm.mockResolvedValue(false);
      await call(tools.studio_sql_query, { sql: 'drop table t' });
      // Shown to the user, but not run.
      expect(sqlEditor.show).toHaveBeenCalledTimes(1);
      expect(sqlEditor.run).not.toHaveBeenCalled();
    });

    it('reports a statement that failed as failed', async () => {
      runQuery.mockResolvedValue({ success: false, error: 'no such table' });
      const tools = createStudioSqlTools(7);

      const result = await call(tools.studio_sql_query, { sql: 'select 1' });

      expect(result.ok).toBe(false);
      expect(result.error).toContain('Query failed: no such table');
      expect(result.meta.status).toBe('error');
    });
  });

  describe('studio_sql_schema_extract', () => {
    it('reads the schema of the connection it is called with', async () => {
      extractSchema.mockResolvedValue({ tables: [{ name: 'orders' }] });
      const tools = createStudioSqlTools(7);

      const result = await call(tools.studio_sql_schema_extract, {
        connectionId: 'other',
      });

      expect(extractSchema).toHaveBeenCalledWith('other');
      expect(result).toMatchObject({
        ok: true,
        data: { connectionId: 'other', tableCount: 1 },
      });
    });
  });

  describe('the result tools', () => {
    it('answer with what the tool ran itself, without waiting', async () => {
      const tools = {
        ...createStudioSqlTools(7),
        ...createSqlResultInspectorTools(7),
      };
      await call(tools.studio_sql_query, { sql: 'select id from t' });

      const last = await call(tools.studio_sql_get_agent_run_result, {});
      expect(last.ok).toBe(true);
      expect(last.output).toContain('Query Results (2 rows total');

      const pane = await call(tools.studio_sql_get_query_results, {
        maxRows: 1,
      });
      expect(pane.output).toContain('showing first 1');
      expect(pane.meta).toMatchObject({ status: 'success', totalRowCount: 2 });
    });

    it('read the result pane of the SQL Editor when it is open', async () => {
      const sqlEditor = link(editor());
      sqlEditor.results.mockResolvedValue({
        status: 'empty',
        columns: ['id'],
        rows: [],
        totalRowCount: 0,
      });
      const tools = createSqlResultInspectorTools(7);

      const pane = await call(tools.studio_sql_get_query_results, {
        tabId: 'tab-1',
        maxRows: 5,
      });

      expect(sqlEditor.results).toHaveBeenCalledWith({
        conversationId: 7,
        tabId: 'tab-1',
        maxRows: 5,
      });
      expect(pane.output).toContain('Query returned 0 rows.');
    });

    it('say that nothing ran yet when there is no editor and no run', async () => {
      const tools = createSqlResultInspectorTools(7);

      const pane = await call(tools.studio_sql_get_query_results, {});

      expect(pane).toMatchObject({ ok: true, meta: { status: 'pending' } });
    });

    it('wait for what the editor pushes after the statement was fired', async () => {
      link(editor());
      const tools = {
        ...createStudioSqlTools(7),
        ...createSqlResultInspectorTools(7),
      };
      await call(tools.studio_sql_query, { sql: 'select 1' });
      AgentQueryRunsService.storeRunResult(
        {
          status: 'success',
          columns: ['n'],
          rows: [{ n: 1 }],
          totalRowCount: 1,
          tabId: 'tab-1',
        },
        Date.now() + 5,
      );

      const last = await call(tools.studio_sql_get_agent_run_result, {});

      expect(last.output).toContain('Row 1: {"n":1}');
    });
  });

  describe('studio_ducklake_query', () => {
    beforeEach(() => {
      context.mockReturnValue({
        connectionId: 'ducklake-lake1',
        event: { sender: {} },
      });
      runDuckLake.mockResolvedValue({
        success: true,
        data: [{ id: 1 }],
        fields: [{ name: 'id', type: 'INTEGER' }],
        rowCount: 1,
        isCommand: false,
        commandType: 'SELECT',
      });
    });

    it('runs on the instance itself when its editor is not open, with a row limit', async () => {
      const tools = createStudioDuckLakeTools(7);

      const result = await call(tools.studio_ducklake_query, {
        sql: 'select id from t',
      });

      expect(runDuckLake).toHaveBeenCalledWith({
        instanceId: 'lake1',
        query: 'select id from t',
        limit: 10,
      });
      expect(result.ok).toBe(true);
      expect(result.output).toContain('Row 1: {"id":1}');
      expect(result.meta).toMatchObject({ instanceId: 'lake1' });
    });

    it('runs in the open editor of the chat connection', async () => {
      const sqlEditor = link(editor());
      const tools = createStudioDuckLakeTools(7);

      const result = await call(tools.studio_ducklake_query, {
        sql: 'select 1',
      });

      expect(sqlEditor.run).toHaveBeenCalledWith({
        conversationId: 7,
        connectionId: 'ducklake-lake1',
        sql: 'select 1',
      });
      expect(runDuckLake).not.toHaveBeenCalled();
      expect(result.message).toContain('studio_sql_get_agent_run_result');
    });

    it('looks for the editor of the instance it is called with', async () => {
      const sqlEditor = link(editor());
      sqlEditor.show.mockResolvedValue(false);
      const tools = createStudioDuckLakeTools(7);

      await call(tools.studio_ducklake_query, {
        sql: 'select 1',
        instanceId: 'lake2',
      });

      expect(sqlEditor.show).toHaveBeenCalledWith({
        conversationId: 7,
        connectionId: 'ducklake-lake2',
        sql: 'select 1',
      });
      expect(runDuckLake).toHaveBeenCalledWith(
        expect.objectContaining({ instanceId: 'lake2' }),
      );
    });

    it('asks before a statement that changes data and runs it without a row limit', async () => {
      confirm.mockResolvedValue(true);
      runDuckLake.mockResolvedValue({
        success: true,
        rowCount: 2,
        isCommand: true,
        commandType: 'DML',
      });
      const tools = createStudioDuckLakeTools(7);

      const result = await call(tools.studio_ducklake_query, {
        sql: 'delete from t',
      });

      expect(confirm).toHaveBeenCalledWith(
        expect.objectContaining({ cwd: 'ducklake:lake1' }),
      );
      expect(runDuckLake).toHaveBeenCalledWith({
        instanceId: 'lake1',
        query: 'delete from t',
        limit: undefined,
      });
      expect(result.output).toContain('2 row(s) affected');
    });
  });
});

describe('snapshotOfQueryResponse', () => {
  it('keeps the first rows and says how many there are', () => {
    const rows = Array.from({ length: 30 }, (_value, index) => ({ n: index }));

    const snapshot = snapshotOfQueryResponse(
      { success: true, data: rows, rowCount: 30 },
      'select n from t',
    );

    expect(snapshot).toMatchObject({
      status: 'success',
      columns: ['n'],
      totalRowCount: 30,
      truncated: true,
      sql: 'select n from t',
    });
    expect(snapshot.rows).toHaveLength(20);
  });

  it('tells an empty result from a command', () => {
    expect(
      snapshotOfQueryResponse(
        { success: true, data: [], fields: [{ name: 'id', type: 1 }] },
        'select id from t',
      ),
    ).toMatchObject({ status: 'empty', columns: ['id'], truncated: false });
    expect(
      snapshotOfQueryResponse(
        { success: true, rowCount: 4 },
        'update t set a=1',
      ),
    ).toMatchObject({ status: 'command', rowsAffected: 4 });
  });
});

describe('AgentQueryRunsService', () => {
  beforeEach(() => AgentQueryRunsService.resetForFactoryReset());

  const snapshot = (n: number, tabId?: string) => ({
    status: 'success' as const,
    columns: ['n'],
    rows: [{ n }],
    totalRowCount: 1,
    tabId,
  });

  it('forgets what the tool ran itself when the conversation fires the next statement', async () => {
    AgentQueryRunsService.recordQueryFired('7');
    AgentQueryRunsService.storeRunResultOf('7', snapshot(1));
    await expect(
      AgentQueryRunsService.waitForRunResult('7'),
    ).resolves.toMatchObject({ rows: [{ n: 1 }] });
    // Another conversation does not see it.
    expect(AgentQueryRunsService.lastRunResultOf('8')).toBeNull();

    AgentQueryRunsService.recordQueryFired('7');
    expect(AgentQueryRunsService.lastRunResultOf('7')).toBeNull();
  });

  it('does not take a push of the editor that is older than the statement', async () => {
    AgentQueryRunsService.storeRunResult(snapshot(1, 'tab-1'), Date.now() - 50);
    AgentQueryRunsService.recordQueryFired('7');

    const waiting = AgentQueryRunsService.waitForRunResult('7', undefined, 700);
    AgentQueryRunsService.storeRunResult(snapshot(2, 'tab-1'), Date.now() + 5);

    await expect(waiting).resolves.toMatchObject({ rows: [{ n: 2 }] });
  });
});

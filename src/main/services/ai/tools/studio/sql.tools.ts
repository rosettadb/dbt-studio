import { tool } from 'ai';
import { z } from 'zod';

import AgentService from '../../../agent.service';
import ConnectorsService from '../../../connectors.service';
import { AgentQueryRunsService } from '../../agentQueryRuns.service';
import { truncateToolResult } from '../../tokenEstimator';
import { TerminalConfirmGate } from '../terminalConfirmGate';
import { isToolEnabled } from '../toolRegistry';
import { getSqlEditorLink } from './sqlEditorLink';
import type {
  QueryResponseType,
  QueryResultSnapshot,
} from '../../../../../types/backend';

const STUDIO_SQL_SCHEMA_EXTRACT_FLAG = 'studio.sql.schema_extract';
const STUDIO_SQL_QUERY_FLAG = 'studio.sql.query';
const STUDIO_SQL_GET_RESULTS_FLAG = 'studio.sql.get_query_results';
const STUDIO_SQL_GET_AGENT_RUN_RESULT_FLAG = 'studio.sql.get_agent_run_result';
const DEFAULT_MAX_OUTPUT_TOKENS = 3_000;
/** Rows of a statement the tool ran itself that go back to the model. */
const OWN_RUN_MAX_ROWS = 20;

const NO_CONNECTION_ERROR =
  'No SQL connection: this chat is not attached to one. Pass connectionId (studio_connections_list shows the ids).';

/**
 * The connection a SQL tool works on: the one it was called with, or the
 * one the chat is attached to.
 */
export function resolveSqlConnectionId(
  conversationId: number,
  explicitConnectionId?: string,
): string | undefined {
  const explicit = explicitConnectionId?.trim();
  if (explicit) return explicit;
  const fromChat = AgentService.getAgentContext(conversationId)?.connectionId;
  return fromChat ? fromChat.toString() : undefined;
}

function normalizeFilter(value?: string): string | undefined {
  const trimmed = value?.trim();
  return trimmed ? trimmed.toLowerCase() : undefined;
}

function filterSchemaTables(tables: any[], tableFilter?: string): any[] {
  const normalized = normalizeFilter(tableFilter);
  if (!normalized) {
    return tables;
  }

  return tables.filter((table) => {
    const name = String(table?.name ?? table?.tableName ?? '').toLowerCase();
    const schema = String(
      table?.schema ?? table?.schemaName ?? '',
    ).toLowerCase();
    const fullyQualified = `${schema}.${name}`;
    return (
      name.includes(normalized) ||
      schema.includes(normalized) ||
      fullyQualified.includes(normalized)
    );
  });
}

export function getFirstSqlVerb(sql: string): string {
  // 1. Strip comments
  const withoutComments = sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--.*$/gm, ' ')
    .trim();

  // 2. Strip leading WITH clauses (CTEs) to find the actual verb
  let searchSql = withoutComments;
  if (withoutComments.toUpperCase().startsWith('WITH')) {
    let depth = 0;
    let i = 0;
    const upper = withoutComments.toUpperCase();

    // Skip WITH [RECURSIVE]
    if (upper.startsWith('WITH RECURSIVE')) i = 14;
    else i = 4;

    while (i < withoutComments.length) {
      // Skip whitespace
      while (i < withoutComments.length && /\s/.test(withoutComments[i]))
        i += 1;
      // Expect CTE name
      while (
        i < withoutComments.length &&
        /[A-Za-z0-9_]/.test(withoutComments[i])
      )
        i += 1;
      // Skip whitespace
      while (i < withoutComments.length && /\s/.test(withoutComments[i]))
        i += 1;
      // Expect AS
      if (withoutComments.substring(i, i + 2).toUpperCase() === 'AS') i += 2;
      // Skip whitespace
      while (i < withoutComments.length && /\s/.test(withoutComments[i]))
        i += 1;
      // Expect ( ... )
      if (withoutComments[i] === '(') {
        i += 1;
        depth = 1;
        while (i < withoutComments.length && depth > 0) {
          if (withoutComments[i] === '(') depth += 1;
          else if (withoutComments[i] === ')') depth -= 1;
          i += 1;
        }
      }
      // Skip whitespace
      while (i < withoutComments.length && /\s/.test(withoutComments[i]))
        i += 1;
      // If comma, there's another CTE
      if (withoutComments[i] === ',') i += 1;
      else break;
    }
    searchSql = withoutComments.substring(i).trim();
  }

  const match = searchSql.match(/^([A-Za-z]+)/);
  return match?.[1]?.toUpperCase() ?? '';
}

export function isMutationSql(sql: string): boolean {
  const verb = getFirstSqlVerb(sql);
  return [
    'INSERT',
    'UPDATE',
    'DELETE',
    'MERGE',
    'TRUNCATE',
    'CREATE',
    'ALTER',
    'DROP',
    'REPLACE',
    'GRANT',
    'REVOKE',
  ].includes(verb);
}

const READ_ONLY_VERBS = new Set([
  'SELECT',
  'WITH',
  'VALUES',
  'TABLE',
  'SHOW',
  'DESCRIBE',
  'DESC',
  'SUMMARIZE',
  'EXPLAIN',
]);

// Words that change data, schema or session state. REPLACE( is a function.
const WRITE_WORDS =
  /\b(INSERT|UPDATE|DELETE|MERGE|TRUNCATE|CREATE|ALTER|DROP|GRANT|REVOKE|COPY|CALL|VACUUM|ATTACH|DETACH|INSTALL|LOAD|EXPORT|IMPORT|RENAME|INTO|PRAGMA|SET|REFRESH|REINDEX|ANALYZE|CHECKPOINT)\b|\bREPLACE\b(?!\s*\()/i;

// One left-to-right pass, so whichever token starts first wins: a quote inside
// a comment, or comment markers inside a literal, cannot confuse the masking.
const SQL_NOISE =
  /\/\*[\s\S]*?(?:\*\/|$)|--[^\n]*|\$([A-Za-z_][A-Za-z0-9_]*|)\$[\s\S]*?\$\1\$|'(?:[^']|'')*(?:'|$)|"(?:[^"]|"")*(?:"|$)/g;

function stripSqlNoise(sql: string): string {
  return sql.replace(SQL_NOISE, (m) => {
    if (m.startsWith('/*') || m.startsWith('--')) return ' ';
    if (m.startsWith('"')) return '""';
    return "''";
  });
}

/**
 * Allowlist check: true only for statements that are clearly read-only.
 * Anything else (CALL, VACUUM, RENAME, writes inside a WITH, …) is false.
 * Prefers asking too often over running a write without asking.
 */
export function isReadOnlySql(sql: string): boolean {
  const statements = stripSqlNoise(sql)
    .split(';')
    .map((s) => s.trim())
    .filter(Boolean);
  if (statements.length === 0) return false;
  return statements.every((stmt) => {
    const verb = stmt.match(/^([A-Za-z]+)/)?.[1]?.toUpperCase() ?? '';
    return READ_ONLY_VERBS.has(verb) && !WRITE_WORDS.test(stmt);
  });
}

/**
 * Formats a QueryResultSnapshot into a compact, human-readable summary for the LLM.
 * Enforces token safety: rows are already capped by maxRows in the IPC service;
 * individual rows are truncated at 300 chars to prevent runaway output.
 */
function formatQueryResultSummary(snapshot: QueryResultSnapshot): string {
  switch (snapshot.status) {
    case 'pending':
      return 'No query results available yet. Run a query first using studio_sql_query or studio_ducklake_query.';

    case 'error':
      return [
        `Query failed: ${snapshot.error ?? 'Unknown error'}`,
        snapshot.sql ? `SQL: ${snapshot.sql.slice(0, 500)}` : '',
      ]
        .filter(Boolean)
        .join('\n');

    case 'command':
      return [
        'Command executed successfully',
        snapshot.commandType ? `(${snapshot.commandType})` : '',
        snapshot.rowsAffected !== undefined
          ? `\u2014 ${snapshot.rowsAffected} row(s) affected`
          : '',
        snapshot.duration !== undefined
          ? `\nDuration: ${snapshot.duration}ms`
          : '',
      ]
        .filter(Boolean)
        .join(' ');

    case 'empty':
      return [
        'Query returned 0 rows.',
        `Columns: ${snapshot.columns.join(', ')}`,
        `Duration: ${snapshot.duration ?? '?'}ms`,
      ].join('\n');

    default: {
      // 'success'
      const lines = [
        `Query Results (${snapshot.totalRowCount} rows total, showing first ${snapshot.rows.length}):`,
        `Columns: ${snapshot.columns.join(', ')}`,
        '---',
        ...snapshot.rows.map((row, i) => {
          const s = JSON.stringify(row, (_, v) =>
            typeof v === 'bigint' ? v.toString() : v,
          );
          return `Row ${
            i + 1
          }: ${s.length > 300 ? `${s.slice(0, 297)}...` : s}`;
        }),
      ];
      if (snapshot.truncated) {
        lines.push(
          `\n[Truncated \u2014 ${
            snapshot.totalRowCount - snapshot.rows.length
          } more rows not shown. Use maxRows param (max 50) to see more.]`,
        );
      }
      if (snapshot.duration !== undefined) {
        lines.push(`\nDuration: ${snapshot.duration}ms`);
      }
      return lines.join('\n');
    }
  }
}

/** What a connection (or a DuckLake instance) answers a statement with. */
export type OwnRunResponse = Omit<QueryResponseType, 'data'> & {
  data?: Record<string, any>[];
};

/**
 * What a statement the tool ran itself came back with, in the shape the SQL
 * Editor reports its runs in.
 */
export function snapshotOfQueryResponse(
  response: OwnRunResponse,
  sql: string,
  maxRows: number = OWN_RUN_MAX_ROWS,
): QueryResultSnapshot {
  if (response.error || response.success === false) {
    return {
      status: 'error',
      columns: [],
      rows: [],
      totalRowCount: 0,
      error: response.error ?? 'Query failed',
      duration: response.duration,
      sql,
    };
  }
  if (response.isCommand || isMutationSql(sql)) {
    return {
      status: 'command',
      columns: [],
      rows: [],
      totalRowCount: response.rowCount ?? 0,
      duration: response.duration,
      commandType: response.commandType,
      rowsAffected: response.rowCount,
      sql,
    };
  }
  const rows = response.data ?? [];
  const columns =
    response.fields?.map((field) => field.name) ??
    (rows[0] && typeof rows[0] === 'object' ? Object.keys(rows[0]) : []);
  const totalRowCount = Math.max(response.rowCount ?? 0, rows.length);
  const shownRows = rows.slice(0, maxRows);
  return {
    status: rows.length > 0 ? 'success' : 'empty',
    columns,
    rows: shownRows,
    totalRowCount,
    truncated: totalRowCount > shownRows.length,
    duration: response.duration,
    sql,
  };
}

/**
 * Keeps what a statement the tool ran itself came back with, so
 * studio_sql_get_agent_run_result answers with it too, and gives the tool's
 * own answer.
 */
export function ownRunToolResult(
  conversationId: number,
  snapshot: QueryResultSnapshot,
  startedAt: number,
  meta: Record<string, unknown> = {},
) {
  AgentQueryRunsService.storeRunResultOf(conversationId.toString(), snapshot);
  if (snapshot.status === 'error') {
    return {
      ok: false,
      error: formatQueryResultSummary(snapshot),
      meta: { ...meta, duration: Date.now() - startedAt, status: 'error' },
    };
  }
  return {
    ok: true,
    output:
      `${formatQueryResultSummary(snapshot)}\n\n` +
      'This is the result of the statement: there is no need to call studio_sql_get_agent_run_result.',
    meta: {
      ...meta,
      duration: Date.now() - startedAt,
      status: snapshot.status,
      totalRowCount: snapshot.totalRowCount,
      truncated: !!snapshot.truncated,
    },
  };
}

/**
 * Appends the statement to the SQL Editor that is open for the connection,
 * so the user sees what runs. False when there is no such editor.
 */
export async function showInSqlEditor(
  conversationId: number,
  connectionId: string,
  sql: string,
): Promise<boolean> {
  const editor = getSqlEditorLink();
  if (!editor) return false;
  try {
    return await editor.show({ conversationId, connectionId, sql });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn(
      '[SqlTools] Could not show the query in the SQL Editor:',
      error,
    );
    return false;
  }
}

/**
 * Runs the statement in that editor, like pressing Run. False when there is
 * no such editor: the tool then runs the statement itself.
 */
export async function runInSqlEditor(
  conversationId: number,
  connectionId: string,
  sql: string,
): Promise<boolean> {
  const editor = getSqlEditorLink();
  if (!editor) return false;
  try {
    return await editor.run({ conversationId, connectionId, sql });
  } catch (error) {
    // eslint-disable-next-line no-console
    console.warn(
      '[SqlTools] Could not run the query in the SQL Editor:',
      error,
    );
    return false;
  }
}

/**
 * Shared factory for the studio_sql_get_query_results tool.
 * Extracted so both createStudioSqlTools and createSqlResultInspectorTools use
 * a single implementation — any future change to the tool only needs one edit.
 */
function buildGetQueryResultsTool(conversationId: number) {
  return tool({
    description:
      'Read the current query results visible in the SQL Editor result pane. ' +
      'Use this AFTER running a query (via studio_sql_query or studio_ducklake_query) ' +
      'to inspect the output. Returns a compact summary: columns, first N rows ' +
      '(max 50), total row count, execution duration, and any error message. ' +
      'Does NOT re-execute the query. When the SQL Editor is not open, it ' +
      'returns the result of the last statement run in this chat.',
    inputSchema: z.object({
      tabId: z
        .string()
        .optional()
        .describe(
          'Optional SQL tab ID. Defaults to the most recently executed tab.',
        ),
      maxRows: z
        .number()
        .int()
        .min(1)
        .max(50)
        .default(20)
        .describe(
          'Max rows to include in the summary (1\u201350, default 20).',
        ),
    }),
    execute: async ({ tabId, maxRows }) => {
      const startedAt = Date.now();
      try {
        // The result pane of the SQL Editor when it is open; otherwise what
        // the last statement of this chat came back with.
        const rowLimit = maxRows ?? 20;
        const fromEditor = await getSqlEditorLink()
          ?.results({ conversationId, tabId, maxRows: rowLimit })
          .catch(() => undefined);
        const lastRun = fromEditor
          ? null
          : AgentQueryRunsService.lastRunResultOf(
              conversationId.toString(),
              tabId,
            );
        const snapshot: QueryResultSnapshot =
          fromEditor ??
          (lastRun
            ? {
                ...lastRun,
                rows: lastRun.rows.slice(0, rowLimit),
                truncated: lastRun.truncated || lastRun.rows.length > rowLimit,
              }
            : { status: 'pending', columns: [], rows: [], totalRowCount: 0 });
        return {
          ok: true,
          output: formatQueryResultSummary(snapshot),
          meta: {
            duration: Date.now() - startedAt,
            status: snapshot.status,
            totalRowCount: snapshot.totalRowCount,
          },
        };
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('[studio_sql_get_query_results]', error);
        return {
          ok: false,
          error:
            error instanceof Error
              ? error.message
              : 'Failed to read query results',
          meta: { duration: Date.now() - startedAt },
        };
      }
    },
  });
}

export function createStudioSqlTools(
  conversationId: number,
  options?: { forceSchemaExtract?: boolean },
) {
  const schemaExtractEnabled =
    options?.forceSchemaExtract ||
    isToolEnabled(STUDIO_SQL_SCHEMA_EXTRACT_FLAG);
  const queryEnabled = isToolEnabled(STUDIO_SQL_QUERY_FLAG);
  const getResultsEnabled = isToolEnabled(STUDIO_SQL_GET_RESULTS_FLAG);

  if (!schemaExtractEnabled && !queryEnabled && !getResultsEnabled) {
    return {};
  }

  const tools: Record<string, any> = {};

  if (schemaExtractEnabled) {
    tools.studio_sql_schema_extract = tool({
      description:
        'Extract schema (tables and columns) for a SQL connection in DBT Studio: the one this chat is attached to, or the one given as connectionId. Optionally filter by table/schema name substring.',
      inputSchema: z.object({
        tableFilter: z
          .string()
          .optional()
          .describe(
            'Optional case-insensitive table/schema substring filter (e.g. "orders", "public.orders")',
          ),
        connectionId: z
          .string()
          .optional()
          .describe(
            'Optional connection ID. Omit to use the connection this chat is attached to.',
          ),
      }),
      execute: async ({ tableFilter, connectionId: explicitConnectionId }) => {
        const startedAt = Date.now();

        try {
          const connectionId = resolveSqlConnectionId(
            conversationId,
            explicitConnectionId,
          );
          if (!connectionId) {
            return {
              ok: false,
              error: NO_CONNECTION_ERROR,
              meta: {
                duration: Date.now() - startedAt,
              },
            };
          }

          const schema =
            await ConnectorsService.extractSchemaFromConnection(connectionId);

          if ((schema as any)?.error) {
            return {
              ok: false,
              error: `Failed to extract schema: ${(schema as any).error}`,
              meta: {
                duration: Date.now() - startedAt,
                connectionId,
              },
            };
          }

          const filteredTables = filterSchemaTables(
            Array.isArray(schema?.tables) ? schema.tables : [],
            tableFilter,
          );

          const payload = {
            connectionId,
            tables: filteredTables,
            tableCount: filteredTables.length,
          };

          const raw = JSON.stringify(payload, (_, v) =>
            typeof v === 'bigint' ? v.toString() : v,
          );
          const output = truncateToolResult(raw, DEFAULT_MAX_OUTPUT_TOKENS);
          const truncated = output !== raw;

          return {
            ok: true,
            ...(truncated ? {} : { data: payload }),
            output,
            meta: {
              duration: Date.now() - startedAt,
              tableCount: filteredTables.length,
              truncated,
            },
          };
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : 'Failed to extract SQL schema',
            meta: {
              duration: Date.now() - startedAt,
            },
          };
        }
      },
    });
  }

  if (queryEnabled) {
    tools.studio_sql_query = tool({
      description:
        'Execute SQL against a DBT Studio SQL connection: the one this chat is attached to, or the one given as connectionId. ' +
        'When the SQL Editor is open for that connection, the statement is appended to the editor and runs there. ' +
        'Otherwise it runs directly and this tool returns the result. DML/DDL statements require explicit user approval.',
      inputSchema: z.object({
        sql: z
          .string()
          .min(1)
          .describe('The SQL statement to execute on the connection'),
        connectionId: z
          .string()
          .optional()
          .describe(
            'Optional connection ID. Omit to use the connection this chat is attached to.',
          ),
      }),
      execute: async ({ sql, connectionId: explicitConnectionId }) => {
        const startedAt = Date.now();

        try {
          const context = AgentService.getAgentContext(conversationId);
          const connectionId = resolveSqlConnectionId(
            conversationId,
            explicitConnectionId,
          );
          if (!connectionId) {
            return {
              ok: false,
              error: NO_CONNECTION_ERROR,
              meta: {
                duration: Date.now() - startedAt,
              },
            };
          }

          // Step 1 — Append the SQL to the open SQL Editor of the connection,
          // so the user can see it
          const inEditor = await showInSqlEditor(
            conversationId,
            connectionId,
            sql,
          );

          // Step 2 — For destructive/mutating statements, ask the user before executing
          if (isMutationSql(sql)) {
            if (!context) {
              return {
                ok: false,
                error:
                  'Agent context lost — cannot request approval for a mutating query.',
                meta: {
                  duration: Date.now() - startedAt,
                },
              };
            }
            const allowed = await TerminalConfirmGate.request({
              event: context.event,
              conversationId,
              toolName: 'studio_sql_query',
              command: `⚠️ This is a DML/DDL operation that will modify your database.\n\n${sql}`,
              cwd: `connection:${connectionId}`,
            });

            if (!allowed) {
              return {
                ok: false,
                error: 'Query denied by user',
                meta: {
                  duration: Date.now() - startedAt,
                  requiresApproval: true,
                },
              };
            }
          }

          // Step 3 — Run it. recordQueryFired() must be called BEFORE the
          // statement runs, so the result that comes back is newer than it.
          AgentQueryRunsService.recordQueryFired(conversationId.toString());

          // With the editor open, it runs there, like the user pressing Run.
          if (
            inEditor &&
            (await runInSqlEditor(conversationId, connectionId, sql))
          ) {
            return {
              ok: true,
              output:
                'Query submitted to the SQL Editor for execution. ' +
                'Now call studio_sql_get_agent_run_result to read the outcome (rows returned, rows affected, or error).',
              meta: {
                duration: Date.now() - startedAt,
                truncated: false,
              },
            };
          }

          // Without one, the tool runs it on the connection itself.
          const response = await ConnectorsService.executeQueryForConnection({
            connectionId,
            query: sql,
          });
          return ownRunToolResult(
            conversationId,
            snapshotOfQueryResponse(response as OwnRunResponse, sql),
            startedAt,
            { connectionId },
          );
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : 'Failed to execute query',
            meta: {
              duration: Date.now() - startedAt,
            },
          };
        }
      },
    });
  }

  if (getResultsEnabled) {
    tools.studio_sql_get_query_results =
      buildGetQueryResultsTool(conversationId);
  }

  return tools;
}

/**
 * Creates the result-inspector tools: `studio_sql_get_query_results` and
 * `studio_sql_get_agent_run_result`.
 *
 * This is exported separately so it can be included in BOTH the standard SQL
 * and DuckLake agent toolsets. The tools are connection-type agnostic: they
 * read what the SQL Editor shows, or what the last statement of the chat
 * came back with.
 *
 * Called from sqlAgent.ts outside the isDuckLake conditional.
 */
export function createSqlResultInspectorTools(
  conversationId: number,
): Record<string, any> {
  const tools: Record<string, any> = {};

  if (isToolEnabled(STUDIO_SQL_GET_RESULTS_FLAG)) {
    // Reuse the shared factory — single source of truth for this tool.
    tools.studio_sql_get_query_results =
      buildGetQueryResultsTool(conversationId);
  }

  if (isToolEnabled(STUDIO_SQL_GET_AGENT_RUN_RESULT_FLAG)) {
    tools.studio_sql_get_agent_run_result = tool({
      description:
        'Reads the result of the most recent SQL query triggered by the AI Agent ' +
        '(via studio_sql_query or studio_ducklake_query). ' +
        'It waits for the statement to finish, so it always returns the definitive ' +
        'success, error, or command result — without any race condition. ' +
        'Call this immediately after studio_sql_query / studio_ducklake_query.',
      inputSchema: z.object({
        tabId: z
          .string()
          .optional()
          .describe(
            'Optional SQL tab ID. Omit to read the most recent result from any tab.',
          ),
      }),
      execute: async ({ tabId }: { tabId?: string }) => {
        const startedAt = Date.now();
        // Wait for a fresh result — one whose push arrived after the query was fired.
        // Per-conversation keying prevents cross-tab races.
        const snapshot = await AgentQueryRunsService.waitForRunResult(
          conversationId.toString(),
          tabId,
        );
        if (!snapshot) {
          return {
            ok: true,
            output:
              'No agent-triggered query result is available yet. ' +
              'The query may not have completed, or no query has been run in this session.',
            meta: { duration: Date.now() - startedAt, status: 'none' },
          };
        }
        return {
          ok: true,
          output: formatQueryResultSummary(snapshot),
          meta: {
            duration: Date.now() - startedAt,
            status: snapshot.status,
            totalRowCount: snapshot.totalRowCount,
          },
        };
      },
    });
  }

  return tools;
}

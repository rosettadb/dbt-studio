import { tool } from 'ai';
import { z } from 'zod';
import { isDuckLakeConnection } from '../../../../../connections/ducklake/ducklake.shared';

import AgentService from '../../../agent.service';
import ConnectorsService from '../../../connectors.service';
import DuckLakeService from '../../../duckLake.service';
import { AgentQueryRunsService } from '../../agentQueryRuns.service';
import { truncateToolResult } from '../../tokenEstimator';
import { TerminalConfirmGate } from '../terminalConfirmGate';
import { isToolEnabled } from '../toolRegistry';
import {
  ownRunToolResult,
  runInSqlEditor,
  showInSqlEditor,
  snapshotOfQueryResponse,
} from './sql.tools';

const STUDIO_DUCKLAKE_SCHEMA_EXTRACT_FLAG = 'studio.ducklake.schema_extract';
const STUDIO_DUCKLAKE_QUERY_FLAG = 'studio.ducklake.query';
const DEFAULT_MAX_OUTPUT_TOKENS = 3_000;
/** Rows a SELECT brings back when the tool runs it itself, like the SQL Editor. */
const OWN_RUN_ROW_LIMIT = 10;

async function resolveDuckLakeInstanceId(
  conversationId: number,
  explicitInstanceId?: string,
): Promise<string> {
  if (explicitInstanceId?.trim()) {
    return explicitInstanceId.trim();
  }

  const context = AgentService.getAgentContext(conversationId);
  if (!context?.connectionId) {
    throw new Error(
      'DuckLake instanceId is required when no DuckLake connection is bound to this conversation',
    );
  }

  // If the connectionId is in 'ducklake-{instanceId}' format (set by SQL screen)
  // extract the instanceId directly without a DB lookup
  if (context.connectionId.startsWith('ducklake-')) {
    return context.connectionId.replace(/^ducklake-/, '');
  }

  const connectionModel = await ConnectorsService.getConnectionById(
    context.connectionId,
  );
  const connection = connectionModel?.connection as
    | {
        type?: string;
        instanceId?: string;
      }
    | undefined;

  if (!isDuckLakeConnection(connection) || !connection.instanceId) {
    throw new Error(
      'Active connection is not a DuckLake connection. Provide instanceId explicitly.',
    );
  }

  return connection.instanceId;
}

function getFirstSqlVerb(sql: string): string {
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

function isMutationSql(sql: string): boolean {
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
    'RENAME',
    'GRANT',
    'REVOKE',
    'COPY',
    'VACUUM',
    'CALL',
    'CHECKPOINT',
  ].includes(verb);
}

export function createStudioDuckLakeTools(conversationId: number) {
  const schemaExtractEnabled = isToolEnabled(
    STUDIO_DUCKLAKE_SCHEMA_EXTRACT_FLAG,
  );
  const queryEnabled = isToolEnabled(STUDIO_DUCKLAKE_QUERY_FLAG);
  if (!schemaExtractEnabled && !queryEnabled) {
    return {};
  }

  const tools: Record<string, any> = {};

  if (schemaExtractEnabled) {
    tools.studio_ducklake_schema_extract = tool({
      description:
        'Extract DuckLake schema (schemas, tables, columns, and views) for the active DuckLake instance.',
      inputSchema: z.object({
        instanceId: z
          .string()
          .optional()
          .describe(
            'Optional DuckLake instance ID. If omitted, the tool uses the current conversation DuckLake connection.',
          ),
      }),
      execute: async ({ instanceId }) => {
        const startedAt = Date.now();
        try {
          const resolvedInstanceId = await resolveDuckLakeInstanceId(
            conversationId,
            instanceId,
          );
          const schema =
            await DuckLakeService.extractSchema(resolvedInstanceId);

          const schemaCount = Array.isArray((schema as any)?.schemas)
            ? (schema as any).schemas.length
            : 0;
          const tableCount = Array.isArray((schema as any)?.schemas)
            ? (schema as any).schemas.reduce((acc: number, s: any) => {
                const tables = Array.isArray(s?.tables) ? s.tables.length : 0;
                return acc + tables;
              }, 0)
            : 0;

          const payload = {
            instanceId: resolvedInstanceId,
            schema,
            schemaCount,
            tableCount,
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
              instanceId: resolvedInstanceId,
              schemaCount,
              tableCount,
              truncated,
            },
          };
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : 'Failed to extract DuckLake schema',
            meta: {
              duration: Date.now() - startedAt,
            },
          };
        }
      },
    });
  }

  if (queryEnabled) {
    tools.studio_ducklake_query = tool({
      description:
        'Run a SQL statement on a DuckLake instance: the one this chat is attached to, or the one given as instanceId. ' +
        'When the SQL Editor is open for that instance, the statement is written to the editor and runs there (equivalent to pressing the Run button), with the results in the Query Result panel. ' +
        'Otherwise it runs directly and this tool returns the first rows. ' +
        'DML/DDL statements require explicit user approval before execution. ' +
        'Do NOT use this tool to fetch data into context — use studio_ducklake_schema_extract to inspect schema.',
      inputSchema: z.object({
        sql: z
          .string()
          .min(1)
          .describe(
            'SQL statement to write and execute in the DuckLake SQL editor',
          ),
        instanceId: z
          .string()
          .optional()
          .describe(
            'Optional DuckLake instance ID. If omitted, resolved from active conversation connection.',
          ),
      }),
      execute: async ({ sql, instanceId }) => {
        const startedAt = Date.now();
        try {
          const resolvedInstanceId = await resolveDuckLakeInstanceId(
            conversationId,
            instanceId,
          );

          const context = AgentService.getAgentContext(conversationId);

          // Step 1 — Write the SQL to the open SQL Editor of the instance, so
          // the user can see it
          // (its tab is the one of the chat's connection, or of the instance)
          const editorConnectionId =
            !instanceId?.trim() && context?.connectionId
              ? context.connectionId
              : `ducklake-${resolvedInstanceId}`;
          const inEditor = await showInSqlEditor(
            conversationId,
            editorConnectionId,
            sql,
          );

          // Step 2 — For destructive/mutating statements, ask the user before executing
          if (isMutationSql(sql)) {
            if (!context) {
              return {
                ok: false,
                error:
                  'Agent context lost — cannot request approval for mutating DuckLake query.',
                meta: {
                  duration: Date.now() - startedAt,
                  instanceId: resolvedInstanceId,
                },
              };
            }
            const allowed = await TerminalConfirmGate.request({
              event: context.event,
              conversationId,
              toolName: 'studio_ducklake_query',
              command: `⚠️ This is a DML/DDL operation that will modify your DuckLake database.\n\n${sql}`,
              cwd: `ducklake:${resolvedInstanceId}`,
            });
            if (!allowed) {
              return {
                ok: false,
                error: 'Query denied by user',
                meta: {
                  duration: Date.now() - startedAt,
                  instanceId: resolvedInstanceId,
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
            (await runInSqlEditor(conversationId, editorConnectionId, sql))
          ) {
            return {
              ok: true,
              message:
                'Query written to the SQL editor and execution triggered. ' +
                'Now call studio_sql_get_agent_run_result to read the outcome (rows returned, rows affected, or error).',
              meta: {
                duration: Date.now() - startedAt,
                instanceId: resolvedInstanceId,
                sql,
              },
            };
          }

          // Without one, the tool runs it on the instance itself.
          const mutation = isMutationSql(sql);
          const result = await DuckLakeService.executeQuery({
            instanceId: resolvedInstanceId,
            query: sql,
            limit: mutation ? undefined : OWN_RUN_ROW_LIMIT,
          });
          return ownRunToolResult(
            conversationId,
            snapshotOfQueryResponse(
              { ...result, isCommand: result.isCommand || mutation },
              sql,
            ),
            startedAt,
            { instanceId: resolvedInstanceId, sql },
          );
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : 'Failed to dispatch query to editor',
            meta: { duration: Date.now() - startedAt },
          };
        }
      },
    });
  }

  return tools;
}

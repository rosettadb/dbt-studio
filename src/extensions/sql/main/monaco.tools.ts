import { tool } from 'ai';
import { z } from 'zod';

import AgentService from '../../../extensionApi/studioMain/agentService';
import { truncateToolResult } from '../../../extensionApi/studioMain/tokenEstimator';
import { isToolEnabled } from '../../../extensionApi/studioMain/toolRegistry';
import type { SqlEditorContent } from '../shared/editorBridge';
import { askSqlEditor } from './sqlEditorBridge';

const STUDIO_MONACO_READ_FLAG = 'studio.monaco.read';
const STUDIO_MONACO_UPDATE_FLAG = 'studio.monaco.update';
const DEFAULT_MAX_OUTPUT_TOKENS = 3_000;

const NO_CONNECTION_ERROR =
  'No SQL connection: this chat is not attached to one. Pass connectionId (studio_connections_list shows the ids).';

const NOT_OPEN_ERROR =
  'The SQL Editor is not open for this connection, so there is no editor text to work on. ' +
  'Use studio_sql_query to run SQL without the editor, or ask the user to open the connection in the SQL Editor.';

const connectionIdInput = z
  .string()
  .optional()
  .describe(
    'Optional connection ID of the SQL Editor tab. Omit to use the connection this chat is attached to.',
  );

/**
 * The tools that work on the text of the SQL Editor. They need the editor
 * of the connection to be open in the window of the chat: its text only
 * lives there.
 */
export function createStudioMonacoTools(
  conversationId: number,
  defaults: { connectionId?: string } = {},
) {
  const monacoReadEnabled = isToolEnabled(STUDIO_MONACO_READ_FLAG);
  const monacoUpdateEnabled = isToolEnabled(STUDIO_MONACO_UPDATE_FLAG);
  if (!monacoReadEnabled && !monacoUpdateEnabled) {
    return {};
  }

  // The connection the tool was called with, the one the tools were made
  // for, or the one the chat is attached to.
  const resolveConnectionId = (explicit?: string): string | undefined =>
    explicit?.trim() ||
    defaults.connectionId ||
    AgentService.getAgentContext(conversationId)?.connectionId?.toString();

  const tools: Record<string, any> = {};

  if (monacoReadEnabled) {
    tools.studio_monaco_read = tool({
      description:
        'Read the current SQL text from the Monaco editor of the SQL screen: the editor of the connection this chat is attached to, or of the one given as connectionId. The editor must be open.',
      inputSchema: z.object({ connectionId: connectionIdInput }),
      execute: async ({ connectionId: explicitConnectionId }) => {
        const startedAt = Date.now();
        try {
          const connectionId = resolveConnectionId(explicitConnectionId);
          if (!connectionId) {
            return {
              ok: false,
              error: NO_CONNECTION_ERROR,
              meta: { duration: Date.now() - startedAt },
            };
          }
          const answer = await askSqlEditor<SqlEditorContent>(conversationId, {
            op: 'read',
            connectionId,
          });

          if (!answer.open) {
            return {
              ok: false,
              error: NOT_OPEN_ERROR,
              meta: {
                duration: Date.now() - startedAt,
              },
            };
          }

          const content = answer.data.content ?? '';
          const payload = {
            content,
            length: content.length,
          };
          const raw = JSON.stringify(payload);
          const output = truncateToolResult(raw, DEFAULT_MAX_OUTPUT_TOKENS);
          const truncated = output !== raw;

          return {
            ok: true,
            ...(truncated ? {} : { data: payload }),
            output,
            meta: {
              duration: Date.now() - startedAt,
              contentLength: content.length,
              truncated,
            },
          };
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : 'Failed to read SQL editor',
            meta: {
              duration: Date.now() - startedAt,
            },
          };
        }
      },
    });
  }

  if (monacoUpdateEnabled) {
    tools.studio_monaco_update = tool({
      description:
        'CORRECTION TOOL ONLY: Overwrite the SQL text in the Monaco editor tab with corrected SQL. ' +
        'Use this ONLY to fix a broken or incorrect SQL statement you previously wrote. ' +
        'Do NOT use this tool just to show SQL before running it — use studio_sql_query instead, which automatically appends the SQL to the editor AND executes it. ' +
        'This tool updates editor content only and does not execute queries. The editor must be open.',
      inputSchema: z.object({
        content: z
          .string()
          .describe('Full SQL text to set in the Monaco editor tab'),
        connectionId: connectionIdInput,
      }),
      execute: async ({ content, connectionId: explicitConnectionId }) => {
        const startedAt = Date.now();
        try {
          const connectionId = resolveConnectionId(explicitConnectionId);
          if (!connectionId) {
            return {
              ok: false,
              error: NO_CONNECTION_ERROR,
              meta: { duration: Date.now() - startedAt, applied: false },
            };
          }
          // Always replace — never silently append. The tool description says
          // "Update or replace SQL text" and the agent must be able to trust
          // that the editor contains exactly what it wrote.
          const answer = await askSqlEditor(conversationId, {
            op: 'write',
            connectionId,
            args: { content },
          });

          if (!answer.open) {
            return {
              ok: false,
              error: NOT_OPEN_ERROR,
              meta: {
                duration: Date.now() - startedAt,
                applied: false,
              },
            };
          }

          const payload = {
            applied: true,
            contentLength: content.length,
          };
          const raw = JSON.stringify(payload);
          const output = truncateToolResult(raw, DEFAULT_MAX_OUTPUT_TOKENS);
          const truncated = output !== raw;

          return {
            ok: true,
            ...(truncated ? {} : { data: payload }),
            output,
            meta: {
              duration: Date.now() - startedAt,
              applied: true,
              contentLength: content.length,
              truncated,
              connectionId,
            },
          };
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : 'Failed to update SQL editor',
            meta: {
              duration: Date.now() - startedAt,
            },
          };
        }
      },
    });
  }

  return tools;
}

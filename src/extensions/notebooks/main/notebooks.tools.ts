import { tool } from 'ai';
import { z } from 'zod';
import AgentService from '../../../extensionApi/studioMain/agentService';
import { NotebookAgentBridge } from './notebookAgentBridge';
import { truncateToolResult } from '../../../extensionApi/studioMain/tokenEstimator';
import { TerminalConfirmGate } from '../../../extensionApi/studioMain/terminalConfirmGate';
import { isMutationSql } from '../../../extensionApi/studioMain/sqlTools';
import {
  notebookIdInputs,
  requireNotebookTarget,
  resolveNotebookIds,
  type NotebookIds,
  type NotebookTarget,
} from './notebookTarget';

const DEFAULT_MAX_OUTPUT_TOKENS = 4000;

/**
 * The Notebooks agent's tools for SQL notebooks. Each works on the notebook
 * its call names, else on the one the tools were built for (`defaults`),
 * else on the one the chat has open; the notebook does not have to be open
 * in a window (see NotebookAgentBridge).
 */
export function createStudioNotebooksTools(
  conversationId: number,
  defaults: NotebookIds = {},
) {
  const targetOf = (input: NotebookIds): NotebookTarget =>
    requireNotebookTarget(resolveNotebookIds(conversationId, defaults, input));

  return {
    notebooks_get_state: tool({
      description:
        'Get the current state of the notebook, including all cell IDs and types.',
      inputSchema: z.object({ ...notebookIdInputs }),
      execute: async (ids) => {
        const startedAt = Date.now();
        try {
          const state = await NotebookAgentBridge.requestSqlNotebook(
            conversationId,
            targetOf(ids),
            'state',
            {},
          );
          return {
            ok: true,
            data: state,
            meta: { duration: Date.now() - startedAt },
          };
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : 'Failed to get notebook state',
            meta: { duration: Date.now() - startedAt },
          };
        }
      },
    }),

    notebooks_cell_read: tool({
      description: 'Read the content of a specific notebook cell.',
      inputSchema: z.object({
        cellId: z.string().describe('The ID of the cell to read'),
        ...notebookIdInputs,
      }),
      execute: async ({ cellId, ...ids }) => {
        const startedAt = Date.now();
        try {
          const response = await NotebookAgentBridge.requestSqlNotebook(
            conversationId,
            targetOf(ids),
            'cell-read',
            { cellId },
          );
          const content = response.content ?? '';
          return {
            ok: true,
            data: { content, length: content.length },
            output: truncateToolResult(content, DEFAULT_MAX_OUTPUT_TOKENS),
            meta: { duration: Date.now() - startedAt },
          };
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof Error ? error.message : 'Failed to read cell',
            meta: { duration: Date.now() - startedAt },
          };
        }
      },
    }),

    notebooks_cell_add: tool({
      description:
        'Create a new SQL cell at the end of the notebook with the given content.',
      inputSchema: z.object({
        content: z.string().describe('The SQL content for the new cell'),
        ...notebookIdInputs,
      }),
      execute: async ({ content, ...ids }) => {
        const startedAt = Date.now();
        try {
          const { cellId } = await NotebookAgentBridge.requestSqlNotebook(
            conversationId,
            targetOf(ids),
            'cell-add',
            { content },
          );
          return {
            ok: true,
            data: { cellId },
            meta: { duration: Date.now() - startedAt },
          };
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof Error ? error.message : 'Failed to add cell',
            meta: { duration: Date.now() - startedAt },
          };
        }
      },
    }),

    notebooks_cell_update: tool({
      description: 'Update the content of a specific notebook cell.',
      inputSchema: z.object({
        cellId: z.string().describe('The ID of the cell to update'),
        content: z.string().describe('The new content for the cell'),
        ...notebookIdInputs,
      }),
      execute: async ({ cellId, content, ...ids }) => {
        const startedAt = Date.now();
        try {
          const response = await NotebookAgentBridge.requestSqlNotebook(
            conversationId,
            targetOf(ids),
            'cell-update',
            { cellId, content },
          );
          return {
            ok: true,
            data: { applied: response.applied },
            meta: { duration: Date.now() - startedAt },
          };
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof Error ? error.message : 'Failed to update cell',
            meta: { duration: Date.now() - startedAt },
          };
        }
      },
    }),

    notebooks_cell_run: tool({
      description:
        'Run/Execute a specific notebook cell. In the open notebook this starts the cell (status "triggered"); in a notebook that is not open the cell runs to its end (status "completed"). Read the outcome with notebooks_cell_result.',
      inputSchema: z.object({
        cellId: z.string().describe('The ID of the cell to run'),
        ...notebookIdInputs,
      }),
      execute: async ({ cellId, ...ids }) => {
        const startedAt = Date.now();
        try {
          const context = AgentService.getAgentContext(conversationId);
          if (!context) {
            return {
              ok: false,
              error: 'No active connection found',
              meta: { duration: Date.now() - startedAt },
            };
          }
          const target = targetOf(ids);

          // Step 1: Read the cell content to check if it's a mutation
          const readRes = await NotebookAgentBridge.requestSqlNotebook(
            conversationId,
            target,
            'cell-read',
            { cellId },
          );

          if (readRes.content && isMutationSql(readRes.content)) {
            const allowed = await TerminalConfirmGate.request({
              event: context.event,
              conversationId,
              toolName: 'notebooks_cell_run',
              command: `⚠️ This is a DML/DDL operation that will modify your database.\n\n${readRes.content}`,
              cwd: `connection:${target.connectionId}`,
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

          const { status } = await NotebookAgentBridge.requestSqlNotebook(
            conversationId,
            target,
            'cell-run',
            { cellId },
          );
          return {
            ok: true,
            data: { status },
            meta: { duration: Date.now() - startedAt },
          };
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof Error ? error.message : 'Failed to run cell',
            meta: { duration: Date.now() - startedAt },
          };
        }
      },
    }),

    notebooks_cell_result: tool({
      description: 'Get the last execution result of a specific notebook cell.',
      inputSchema: z.object({
        cellId: z.string().describe('The ID of the cell to get results for'),
        ...notebookIdInputs,
      }),
      execute: async ({ cellId, ...ids }) => {
        const startedAt = Date.now();
        try {
          const { result } = await NotebookAgentBridge.requestSqlNotebook(
            conversationId,
            targetOf(ids),
            'cell-result',
            { cellId },
          );
          const raw = JSON.stringify(result);
          return {
            ok: true,
            data: result,
            output: truncateToolResult(raw, DEFAULT_MAX_OUTPUT_TOKENS),
            meta: { duration: Date.now() - startedAt },
          };
        } catch (error) {
          return {
            ok: false,
            error:
              error instanceof Error
                ? error.message
                : 'Failed to get cell result',
            meta: { duration: Date.now() - startedAt },
          };
        }
      },
    }),
  };
}

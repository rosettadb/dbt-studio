import type {
  ExtensionMainApi,
  ExtensionMainBridge,
} from '../../../extensionApi/main';
import { toDisposable } from '../../../extensionApi/shared';
import AgentService from '../../../extensionApi/studioMain/agentService';
import { AgentQueryRunsService } from '../../../extensionApi/studioMain/agentQueryRuns';
import {
  setSqlEditorLink,
  type SqlEditorLink,
} from '../../../extensionApi/studioMain/sqlEditorLink';
import type { QueryResultSnapshot } from '../../../extensionApi/studio/types';
import {
  SQL_EDITOR_OPERATION,
  SQL_RUN_RESULT_CHANNEL,
  type SqlEditorAnswer,
  type SqlEditorRequest,
  type SqlRunResultPush,
} from '../shared/editorBridge';

/** An open editor answers at once, so this only covers a window that is not ready. */
const EDITOR_TIMEOUT_MS = 5_000;

let bridge: ExtensionMainBridge | null = null;

/**
 * Asks the SQL Editor in the window of the chat. `open: false` when that
 * window has no editor open for the connection, or when the chat has no
 * window.
 */
export async function askSqlEditor<T>(
  conversationId: number,
  request: SqlEditorRequest,
): Promise<SqlEditorAnswer<T>> {
  const target = AgentService.getAgentContext(conversationId)?.event.sender;
  if (!bridge || !target || target.isDestroyed()) return { open: false };
  return bridge.request<SqlEditorAnswer<T>>(SQL_EDITOR_OPERATION, request, {
    target,
    timeoutMs: EDITOR_TIMEOUT_MS,
  });
}

/** The SQL Editor, as Studio's query tools see it. */
const sqlEditorLink: SqlEditorLink = {
  show: async ({ conversationId, connectionId, sql }) =>
    (
      await askSqlEditor(conversationId, {
        op: 'show',
        connectionId,
        args: { sql },
      })
    ).open,
  run: async ({ conversationId, connectionId, sql }) =>
    (
      await askSqlEditor(conversationId, {
        op: 'run',
        connectionId,
        args: { sql },
      })
    ).open,
  results: async ({ conversationId, tabId, maxRows }) => {
    const answer = await askSqlEditor<QueryResultSnapshot>(conversationId, {
      op: 'results',
      args: { tabId, maxRows },
    });
    return answer.open ? answer.data : undefined;
  },
};

/**
 * Called once in `activate`: the way to the editor of a window, the link
 * Studio's query tools use, and where the editor pushes the outcome of a
 * run.
 */
export const bindSqlEditorBridge = (api: ExtensionMainApi): void => {
  bridge = api.bridge;
  api.subscriptions.push(
    toDisposable(() => {
      bridge = null;
    }),
    toDisposable(setSqlEditorLink(sqlEditorLink)),
  );
  api.ipc.handle(SQL_RUN_RESULT_CHANNEL, (_event, push: SqlRunResultPush) =>
    AgentQueryRunsService.storeRunResult(push.snapshot, push.pushedAt),
  );
};

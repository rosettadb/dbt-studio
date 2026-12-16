/**
 * The SQL editors that are open in this window, for the AI agents.
 *
 * The main half of the extension asks for an open editor over `api.bridge`
 * (one operation, `editor`). A mounted editor registers itself here under
 * the connection of its tab; a request for a connection with no editor open
 * is answered at once with `open: false`, and the query tools then run
 * their SQL without the editor.
 */
import type { ExtensionRendererApi } from '../../../extensionApi/renderer';
import type { QueryResultSnapshot } from '../../../extensionApi/studio/types';
import {
  appendStatement,
  SQL_EDITOR_OPERATION,
  type SqlEditorAnswer,
  type SqlEditorRequest,
} from '../shared/editorBridge';
import { QueryResultStore } from './queryResultStore';

export interface SqlEditorBridgeHandlers {
  getContent: () => string;
  setContent: (content: string) => void;
  /** Called when the agent requests query execution (equivalent to pressing Run). */
  runQuery?: (query?: string) => void;
}

// The mounted editors, by the connection of their tab.
const openEditors = new Map<string, SqlEditorBridgeHandlers>();

// How many SQL Editor screens show a result pane (one, or none).
let openResultPanes = 0;

/**
 * Makes a mounted editor reachable for the agents, until the returned
 * function is called.
 */
export const registerSqlEditorBridge = (
  connectionId: string,
  handlers: SqlEditorBridgeHandlers,
): (() => void) => {
  openEditors.set(connectionId, handlers);
  return () => {
    if (openEditors.get(connectionId) === handlers) {
      openEditors.delete(connectionId);
    }
  };
};

/**
 * Makes the result pane of the SQL Editor readable for the agents
 * (`QueryResultStore`), while the screen is mounted.
 */
export function registerQueryResultBridge(): () => void {
  openResultPanes += 1;
  let registered = true;
  return () => {
    if (!registered) return;
    registered = false;
    openResultPanes -= 1;
  };
}

/** What the result pane shows, cut down to `maxRows` rows. */
const resultPaneSnapshot = (
  tabId: string | undefined,
  requestedMaxRows: number | undefined,
): QueryResultSnapshot => {
  const maxRows = Math.min(requestedMaxRows ?? 20, 50);
  const snapshot = QueryResultStore.get(tabId);
  return snapshot
    ? {
        ...snapshot,
        rows: snapshot.rows.slice(0, maxRows),
        truncated: snapshot.rows.length > maxRows,
      }
    : {
        // No query has been run yet for this tab
        status: 'pending',
        columns: [],
        rows: [],
        totalRowCount: 0,
        tabId,
      };
};

/**
 * Answers a request of the main half. An error of the editor is thrown, and
 * fails the request with its text.
 */
export const answerSqlEditorRequest = async (
  request: SqlEditorRequest,
): Promise<SqlEditorAnswer> => {
  if (request.op === 'results') {
    if (openResultPanes <= 0) return { open: false };
    return {
      open: true,
      data: resultPaneSnapshot(request.args?.tabId, request.args?.maxRows),
    };
  }

  const editor = openEditors.get(request?.connectionId);
  if (!editor) return { open: false };

  switch (request.op) {
    case 'read':
      return { open: true, data: { content: editor.getContent() } };
    case 'write':
      editor.setContent(request.args?.content ?? '');
      return { open: true, data: { applied: true } };
    case 'show': {
      const current = editor.getContent() || '';
      const next = appendStatement(current, request.args.sql);
      if (next !== current) editor.setContent(next);
      return { open: true, data: { applied: next !== current } };
    }
    case 'run':
      // An editor that cannot run answers "not open": the tool then runs
      // the statement itself.
      if (!editor.runQuery) return { open: false };
      editor.runQuery(request.args.sql);
      return { open: true, data: {} };
    default:
      throw new Error(
        `Unknown SQL Editor request: ${String((request as { op: unknown }).op)}`,
      );
  }
};

/** Called once in `activate`. */
export const bindSqlEditorBridge = (api: ExtensionRendererApi): void => {
  api.bridge.handle(SQL_EDITOR_OPERATION, answerSqlEditorRequest);
};

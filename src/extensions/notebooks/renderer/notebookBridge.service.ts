/**
 * The SQL notebooks that are open in this window, for the AI agent.
 *
 * The main half of the extension asks for an open notebook over `api.bridge`
 * (one operation, `notebook`). An editor that is mounted registers its
 * notebook here; a request for a notebook that is not open is answered at
 * once with `open: false`, and the main half then works on the stored
 * notebook.
 */

import type { ExtensionRendererApi } from '../../../extensionApi/renderer';
import {
  SQL_NOTEBOOK_OPERATION,
  type OpenNotebookAnswer,
  type SqlNotebookAgentState,
  type SqlNotebookRequest,
} from '../shared/notebookBridge';

/** What a mounted SQL notebook editor lets the agent do. */
export interface NotebookBridgeHandlers {
  /** Returns a list of cell summaries (ID, type, preview) */
  getNotebookState: () => SqlNotebookAgentState;
  getCellContent: (cellId: string) => string;
  /** Creates a new cell with the specified content and returns its generated cellId */
  addCell: (content: string) => string;
  /** Updates the content of a specific cell (Monaco editor) */
  setCellContent: (cellId: string, content: string) => void;
  /** Triggers execution of a cell */
  runCell: (cellId: string) => void;
  /** Returns the last execution result of a cell */
  getCellResult: (cellId: string) => any;
}

// The mounted editors, by the id of their notebook.
const openNotebooks = new Map<string, NotebookBridgeHandlers>();

/**
 * Makes the notebook of a mounted editor reachable for the agent, until the
 * returned function is called.
 */
export const registerNotebookBridge = (
  notebookId: string,
  handlers: NotebookBridgeHandlers,
): (() => void) => {
  openNotebooks.set(notebookId, handlers);
  return () => {
    if (openNotebooks.get(notebookId) === handlers) {
      openNotebooks.delete(notebookId);
    }
  };
};

const answer = (
  handlers: NotebookBridgeHandlers,
  request: SqlNotebookRequest,
): unknown => {
  const args = (request.args ?? {}) as { cellId: string; content: string };
  switch (request.op) {
    case 'state':
      return handlers.getNotebookState();
    case 'cell-read':
      return { content: handlers.getCellContent(args.cellId) };
    case 'cell-add':
      return { cellId: handlers.addCell(args.content) };
    case 'cell-update':
      handlers.setCellContent(args.cellId, args.content);
      return { applied: true };
    case 'cell-run':
      // Starts the cell and does not wait for it: the agent reads the result
      // with the cell-result op.
      handlers.runCell(args.cellId);
      return { status: 'triggered' };
    case 'cell-result':
      return { result: handlers.getCellResult(args.cellId) };
    default:
      throw new Error(`Unknown notebook op: ${String(request.op)}`);
  }
};

/**
 * Answers a request of the main half. An error of the editor is thrown, and
 * fails the request with its text.
 */
export const answerSqlNotebookRequest = async (
  request: SqlNotebookRequest,
): Promise<OpenNotebookAnswer<unknown>> => {
  const handlers = openNotebooks.get(request?.notebookId);
  if (!handlers) return { open: false };
  return { open: true, data: answer(handlers, request) };
};

/** Called once in `activate`. */
export const bindSqlNotebookBridge = (api: ExtensionRendererApi): void => {
  api.bridge.handle(SQL_NOTEBOOK_OPERATION, answerSqlNotebookRequest);
};

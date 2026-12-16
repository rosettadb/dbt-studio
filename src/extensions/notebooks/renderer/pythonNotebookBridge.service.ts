/**
 * The Python notebooks that are open in this window, for the AI agent.
 *
 * The main half of the extension asks for an open notebook over `api.bridge`
 * (one operation, `pythonNotebook`). A PythonNotebookEditor that is mounted
 * registers the agent ops of its notebook here; a request for a notebook
 * that is not open is answered at once with `open: false`, and the main half
 * then works on the stored notebook.
 */

import type { ExtensionRendererApi } from '../../../extensionApi/renderer';
import type { PythonNotebookAgentHandlers } from '../../../extensionApi/studio/pythonNotebooksTypes';
import {
  PYTHON_NOTEBOOK_OPERATION,
  type OpenNotebookAnswer,
  type PythonNotebookRequest,
} from '../shared/notebookBridge';

// The agent ops of the mounted editors, by the id of their notebook.
const openNotebooks = new Map<string, PythonNotebookAgentHandlers>();

/**
 * Answer agent requests for `notebookId` with `handlers` until the returned
 * function is called (FE-03: the registry lives here, not in components).
 */
export function registerPythonNotebookBridge(
  notebookId: string,
  handlers: PythonNotebookAgentHandlers,
): () => void {
  openNotebooks.set(notebookId, handlers);
  return () => {
    if (openNotebooks.get(notebookId) === handlers) {
      openNotebooks.delete(notebookId);
    }
  };
}

/**
 * Answers a request of the main half. An error of the editor (a cell that
 * is running, an unknown cell id) is thrown, and fails the request with its
 * text.
 */
export const answerPythonNotebookRequest = async (
  request: PythonNotebookRequest,
): Promise<OpenNotebookAnswer<unknown>> => {
  const handlers = openNotebooks.get(request?.notebookId);
  if (!handlers) return { open: false };
  if (!Object.prototype.hasOwnProperty.call(handlers, request.op)) {
    throw new Error(`Unknown notebook op: ${String(request.op)}`);
  }
  const handler = handlers[request.op] as (args: unknown) => Promise<unknown>;
  return { open: true, data: await handler(request.args ?? {}) };
};

/** Called once in `activate`. */
export const bindPythonNotebookBridge = (api: ExtensionRendererApi): void => {
  api.bridge.handle(PYTHON_NOTEBOOK_OPERATION, answerPythonNotebookRequest);
};

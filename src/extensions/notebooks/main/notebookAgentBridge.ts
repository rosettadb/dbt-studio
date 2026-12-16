import type { ExtensionMainApi } from '../../../extensionApi/main';
import AgentService from '../../../extensionApi/studioMain/agentService';
import type {
  PythonNotebookAgentArgs,
  PythonNotebookAgentOp,
  PythonNotebookAgentResult,
} from '../../../extensionApi/studioMain/pythonNotebooksTypes';
import {
  PYTHON_NOTEBOOK_OPERATION,
  SQL_NOTEBOOK_OPERATION,
  type OpenNotebookAnswer,
  type SqlNotebookAgentArgs,
  type SqlNotebookAgentOp,
  type SqlNotebookAgentResult,
} from '../shared/notebookBridge';
import { pythonNotebookStoreOps, sqlNotebookStoreOps } from './notebookStore';
import type { NotebookTarget } from './notebookTarget';

const NOTEBOOK_BRIDGE_TIMEOUT_MS = 15_000;

export const NOTEBOOK_TIMEOUT_MESSAGE =
  "The open notebook didn't answer in time. Try again.";

let bridge: ExtensionMainApi['bridge'] | null = null;

/** Called once in `activate`. */
export const bindNotebookBridge = (api: Pick<ExtensionMainApi, 'bridge'>) => {
  bridge = api.bridge;
};

/**
 * Asks the window of the chat for a notebook over `api.bridge`. The window
 * answers `open: false` at once when the notebook is not open there. An
 * error of the editor is thrown with its text.
 */
async function askOpenNotebook<T>(
  conversationId: number,
  operation: string,
  request: { notebookId: string; op: string; args: unknown },
  timeoutMs: number,
): Promise<OpenNotebookAnswer<T>> {
  if (!bridge) {
    throw new Error('The Notebooks extension is not running');
  }
  // The window the chat is in; every window when the chat is not known.
  const target = AgentService.getAgentContext(conversationId)?.event.sender;
  // A window that is gone has nothing open.
  if (target?.isDestroyed?.()) return { open: false };
  try {
    return await bridge.request<OpenNotebookAnswer<T>>(operation, request, {
      target,
      timeoutMs,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    if (message === 'No window is open') return { open: false };
    // The editor has the notebook and is taking longer than it was given.
    // The stored notebook is not the answer then: the editor owns the cells.
    if (message.startsWith('No window answered')) {
      throw new Error(NOTEBOOK_TIMEOUT_MESSAGE);
    }
    throw error;
  }
}

/**
 * The AI agent's way to a notebook: the editor when the notebook is open in
 * the window of the chat (it owns the cells, with what is not saved yet),
 * the stored notebook otherwise.
 */
export class NotebookAgentBridge {
  /** One op on a SQL notebook. */
  public static async requestSqlNotebook<K extends SqlNotebookAgentOp>(
    conversationId: number,
    target: NotebookTarget,
    op: K,
    args: SqlNotebookAgentArgs<K>,
  ): Promise<SqlNotebookAgentResult<K>> {
    const answer = await askOpenNotebook<SqlNotebookAgentResult<K>>(
      conversationId,
      SQL_NOTEBOOK_OPERATION,
      { notebookId: target.notebookId, op, args },
      NOTEBOOK_BRIDGE_TIMEOUT_MS,
    );
    if (answer.open) return answer.data;
    return sqlNotebookStoreOps(target)[op](args);
  }

  /** One typed op on a Python notebook. */
  public static async requestPythonNotebook<K extends PythonNotebookAgentOp>(
    conversationId: number,
    target: NotebookTarget,
    op: K,
    args: PythonNotebookAgentArgs<K>,
    timeoutMs: number = NOTEBOOK_BRIDGE_TIMEOUT_MS,
  ): Promise<PythonNotebookAgentResult<K>> {
    const answer = await askOpenNotebook<PythonNotebookAgentResult<K>>(
      conversationId,
      PYTHON_NOTEBOOK_OPERATION,
      { notebookId: target.notebookId, op, args },
      timeoutMs,
    );
    if (answer.open) return answer.data;
    return pythonNotebookStoreOps(target)[op](args);
  }
}

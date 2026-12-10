/**
 * How the main half of the extension asks for a notebook that is open in a
 * window, for the AI agent.
 *
 * The main half sends one request over `api.bridge` per kind of notebook
 * (`notebook` for SQL notebooks, `pythonNotebook` for Python ones), naming
 * the notebook and what to do in it. The window answers `open: false` at once
 * when that notebook is not open, and the main half then does the same thing
 * on the stored notebook.
 */

import type { CellOutput } from '../../../extensionApi/studio/notebooksTypes';
import type {
  PythonNotebookAgentArgs,
  PythonNotebookAgentOp,
} from '../../../extensionApi/studio/pythonNotebooksTypes';

export const SQL_NOTEBOOK_OPERATION = 'notebook';
export const PYTHON_NOTEBOOK_OPERATION = 'pythonNotebook';

/** What a window answers: the notebook is not open here, or the result. */
export type OpenNotebookAnswer<T> = { open: false } | { open: true; data: T };

/** What the agent sees of a SQL notebook. */
export interface SqlNotebookAgentState {
  notebookId: string;
  notebookName: string;
  cells: Array<{
    id: string;
    type: string;
    order: number;
    contentPreview: string;
    hasOutput: boolean;
    outputRowCount?: number;
  }>;
}

/** What the agent can do in a SQL notebook: each op with its args and result. */
export interface SqlNotebookAgentOps {
  state: { args: Record<string, never>; result: SqlNotebookAgentState };
  'cell-read': { args: { cellId: string }; result: { content: string } };
  'cell-add': { args: { content: string }; result: { cellId: string } };
  'cell-update': {
    args: { cellId: string; content: string };
    result: { applied: boolean };
  };
  /**
   * `triggered`: the open notebook started the cell and did not wait.
   * `completed`: the cell ran to its end (a notebook that is not open).
   */
  'cell-run': {
    args: { cellId: string };
    result: { status: 'triggered' | 'completed' };
  };
  'cell-result': {
    args: { cellId: string };
    result: { result: CellOutput | undefined };
  };
}

export type SqlNotebookAgentOp = keyof SqlNotebookAgentOps;

export type SqlNotebookAgentArgs<K extends SqlNotebookAgentOp> =
  SqlNotebookAgentOps[K]['args'];

export type SqlNotebookAgentResult<K extends SqlNotebookAgentOp> =
  SqlNotebookAgentOps[K]['result'];

export type SqlNotebookAgentHandlers = {
  [K in SqlNotebookAgentOp]: (
    args: SqlNotebookAgentArgs<K>,
  ) => Promise<SqlNotebookAgentResult<K>>;
};

export interface SqlNotebookRequest<
  K extends SqlNotebookAgentOp = SqlNotebookAgentOp,
> {
  notebookId: string;
  op: K;
  args: SqlNotebookAgentArgs<K>;
}

export interface PythonNotebookRequest<
  K extends PythonNotebookAgentOp = PythonNotebookAgentOp,
> {
  notebookId: string;
  op: K;
  args: PythonNotebookAgentArgs<K>;
}

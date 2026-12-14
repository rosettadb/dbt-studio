/**
 * What the two halves of the Notebooks extension say to each other about a
 * cell the user runs from a card of the chat ("Run cell" under a call of
 * the notebook tools). No React, no Electron: both halves import it.
 */
import type { CellOutput } from '../../../extensionApi/studio/notebooksTypes';
import type {
  AgentCellResult,
  PythonCellOutput,
} from '../../../extensionApi/studio/pythonNotebooksTypes';

/** Runs a cell of a notebook the way Run in the notebook does. */
export const CHAT_CELL_RUN_CHANNEL = 'notebooks:chat:cell-run';
/** Reads what a cell last came back with. Runs nothing. */
export const CHAT_CELL_RESULT_CHANNEL = 'notebooks:chat:cell-result';

/** The cell of a card. */
export interface ChatCellTarget {
  /** The conversation of the card: its window is asked for the notebook. */
  conversationId?: number;
  connectionId: string;
  notebookId: string;
  cellId: string;
}

export interface ChatCellRunRequest extends ChatCellTarget {
  /**
   * The source the card shows. A cell that reads differently by now is not
   * run: the user would run something they do not see.
   */
  expectedSource: string;
  /** The user said yes to running SQL that changes data. */
  confirmed?: boolean;
}

export type ChatCellOutcome =
  /** SQL that changes data: ask the user, then run with `confirmed`. */
  | { status: 'needs-confirmation'; source: string }
  /**
   * The notebook is open and started the cell without waiting for it; its
   * result is read later (`CHAT_CELL_RESULT_CHANNEL`).
   */
  | { status: 'started' }
  /** A cell of a SQL notebook, with its output. */
  | { status: 'done'; kind: 'sql'; output?: CellOutput }
  /**
   * A cell of a Python notebook, with its outputs. `finished: false`: it
   * is still running after the wait. `result` is the summary the agent
   * reads; `outputs` are the outputs as the notebook shows them (images,
   * HTML, tables), for the side panel of the chat.
   */
  | {
      status: 'done';
      kind: 'python';
      result: AgentCellResult & { finished?: boolean };
      outputs?: PythonCellOutput[];
    }
  | { status: 'error'; error: string };

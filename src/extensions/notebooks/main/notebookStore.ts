/**
 * The agent ops on a stored notebook
 *
 * What the Notebooks agent does in a notebook that is not open in a window:
 * the same ops the open editor answers, done on the notebook file through the
 * notebook services. Cells run in the main process either way, so a run here
 * is the run the editor would have asked for.
 */

import { v4 as uuidv4 } from 'uuid';
import type {
  Notebook,
  NotebookCell,
} from '../../../extensionApi/studioMain/notebooksTypes';
import type {
  ExecuteCellResult,
  PythonNotebookAgentHandlers,
  PythonNotebookCell,
} from '../../../extensionApi/studioMain/pythonNotebooksTypes';
import type { SqlNotebookAgentHandlers } from '../shared/notebookBridge';
import {
  createAgentOps,
  type PythonNotebookEditorPort,
} from '../shared/pythonNotebookAgentOps';
import NotebookKernelService from './notebookKernel.service';
import { NotebooksService } from './notebooks.service';
import PythonNotebooksService from './pythonNotebooks.service';
import type { NotebookTarget } from './notebookTarget';

/** Rows of the first page, as the notebook editor asks for them. */
const SQL_CELL_PAGE_ROWS = 10;

// A change reads the notebook, changes it and writes it back. Two changes of
// the same notebook (two cells added in one step) go one after the other, so
// the second one sees the first.
const changeQueues = new Map<string, Promise<unknown>>();

function inTurn<T>(notebookId: string, work: () => Promise<T>): Promise<T> {
  const previous = changeQueues.get(notebookId) ?? Promise.resolve();
  const run = previous.then(work, work);
  const settled = run.then(
    () => undefined,
    () => undefined,
  );
  changeQueues.set(notebookId, settled);
  settled
    .then(() => {
      if (changeQueues.get(notebookId) === settled) {
        changeQueues.delete(notebookId);
      }
      return undefined;
    })
    .catch(() => undefined);
  return run;
}

const noCell = (cellId: string): Error =>
  new Error(
    `No cell with id ${cellId}. Call notebooks_get_state for current ids.`,
  );

const notFound = ({ notebookId, connectionId }: NotebookTarget): Error =>
  new Error(
    `Notebook ${notebookId} was not found on connection ${connectionId}.`,
  );

/* ------------------------------------------------------------------ */
/* SQL notebooks                                                        */
/* ------------------------------------------------------------------ */

export function sqlNotebookStoreOps(
  target: NotebookTarget,
): SqlNotebookAgentHandlers {
  const { connectionId, notebookId } = target;

  const load = async (): Promise<Notebook> => {
    const notebook = await NotebooksService.getNotebook(
      connectionId,
      notebookId,
    );
    if (!notebook) throw notFound(target);
    return notebook;
  };

  const cellOf = (notebook: Notebook, cellId: string): NotebookCell => {
    const cell = notebook.cells.find((c) => c.id === cellId);
    if (!cell) throw noCell(cellId);
    return cell;
  };

  return {
    state: async () => {
      const notebook = await load();
      return {
        notebookId,
        notebookName: notebook.name ?? '',
        cells: notebook.cells.map((c) => ({
          id: c.id,
          type: c.type,
          order: c.order,
          contentPreview: c.content.substring(0, 100),
          hasOutput: !!c.output,
          outputRowCount: c.output?.rowCount,
        })),
      };
    },

    'cell-read': async ({ cellId }) => ({
      content: cellOf(await load(), cellId).content,
    }),

    'cell-add': ({ content }) =>
      inTurn(notebookId, async () => {
        const notebook = await load();
        const cell: NotebookCell = {
          id: uuidv4(),
          type: 'sql',
          content,
          order: notebook.cells.length,
        };
        await NotebooksService.updateNotebook(connectionId, notebookId, {
          cells: [...notebook.cells, cell],
        });
        return { cellId: cell.id };
      }),

    'cell-update': ({ cellId, content }) =>
      inTurn(notebookId, async () => {
        const notebook = await load();
        cellOf(notebook, cellId);
        await NotebooksService.updateNotebook(connectionId, notebookId, {
          cells: notebook.cells.map((c) =>
            c.id === cellId ? { ...c, content } : c,
          ),
        });
        return { applied: true };
      }),

    // Runs the cell to its end and stores its output, where the open editor
    // only starts it: nothing else would show the agent when it is done.
    'cell-run': async ({ cellId }) => {
      const cell = cellOf(await load(), cellId);
      if (cell.type === 'markdown') {
        throw new Error('Markdown cells have nothing to run.');
      }
      await NotebooksService.runCell(
        connectionId,
        notebookId,
        cellId,
        cell.content,
        SQL_CELL_PAGE_ROWS,
        0,
      );
      return { status: 'completed' };
    },

    'cell-result': async ({ cellId }) => ({
      result: cellOf(await load(), cellId).output,
    }),
  };
}

/* ------------------------------------------------------------------ */
/* Python notebooks                                                     */
/* ------------------------------------------------------------------ */

const errorMessage = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

/**
 * The stored notebook behind the port of the agent ops, read once for one
 * op. Nobody is editing a notebook that is not open, so nothing is ever
 * "being edited" or selected, and Run all is never in progress.
 */
async function openStoredPythonNotebook(
  target: NotebookTarget,
): Promise<PythonNotebookEditorPort> {
  const { connectionId, notebookId } = target;
  const notebook = await PythonNotebooksService.getNotebook(
    connectionId,
    notebookId,
  );
  if (!notebook) throw notFound(target);

  let { cells } = notebook;
  const setCell = (
    cellId: string,
    change: Pick<PythonNotebookCell, 'outputs' | 'execution_count'>,
  ) => {
    cells = cells.map((c) => (c.id === cellId ? { ...c, ...change } : c));
  };

  return {
    snapshot: () => {
      const kernel = NotebookKernelService.getStatus(notebookId);
      return {
        name: notebook.name,
        runtime: notebook.runtime ?? null,
        kernelStatus: kernel.status,
        cells,
        activeCellIds: kernel.queue.filter(Boolean),
        selectedCellId: null,
        runningAll: false,
      };
    },

    commit: async (update) => {
      cells = update(cells);
      await PythonNotebooksService.updateNotebook(connectionId, notebookId, {
        cells,
      });
    },

    // The service runs the cell on the notebook's kernel (starting it when
    // needed) and stores the outputs, as it does for the editor.
    run: async (cellId) => {
      const cell = cells.find((c) => c.id === cellId);
      if (!cell || cell.cell_type === 'markdown') return null;
      setCell(cellId, { outputs: [], execution_count: null });
      let result: ExecuteCellResult;
      try {
        result = await PythonNotebooksService.executeCell(
          connectionId,
          notebookId,
          cellId,
          cell.source,
          cell.cell_type === 'sql'
            ? {
                cellType: 'sql',
                variable: cell.metadata.rosetta?.variable ?? '',
              }
            : {},
        );
      } catch (error) {
        // The editor shows a failed start as a toast. Here the agent is the
        // only one looking, so it gets the reason as the cell's error.
        result = {
          cellId,
          status: 'error',
          execution_count: null,
          outputs: [
            {
              output_type: 'error',
              ename: 'ExecutionError',
              evalue: errorMessage(error),
              traceback: [],
            },
          ],
        };
      }
      setCell(cellId, {
        outputs: result.outputs,
        execution_count: result.execution_count,
      });
      return result;
    },

    reveal: () => undefined,
    isEditing: () => false,
  };
}

export function pythonNotebookStoreOps(
  target: NotebookTarget,
): PythonNotebookAgentHandlers {
  const withNotebook = async <T>(
    work: (ops: PythonNotebookAgentHandlers) => Promise<T>,
  ): Promise<T> => {
    const port = await openStoredPythonNotebook(target);
    return work(createAgentOps(target.notebookId, () => port));
  };

  return {
    state: (args) => withNotebook((ops) => ops.state(args)),
    'cell-read': (args) => withNotebook((ops) => ops['cell-read'](args)),
    'cell-add': (args) =>
      inTurn(target.notebookId, () =>
        withNotebook((ops) => ops['cell-add'](args)),
      ),
    'cell-update': (args) =>
      inTurn(target.notebookId, () =>
        withNotebook((ops) => ops['cell-update'](args)),
      ),
    'cell-run': (args) => withNotebook((ops) => ops['cell-run'](args)),
    'cell-result': (args) => withNotebook((ops) => ops['cell-result'](args)),
    'cell-outputs': (args) => withNotebook((ops) => ops['cell-outputs'](args)),
  };
}

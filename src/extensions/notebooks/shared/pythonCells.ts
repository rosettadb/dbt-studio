/**
 * Python notebook cells
 *
 * Pure helpers for both halves of the extension: creating cells, SQL result
 * variables and the run precondition check. The editor uses them, and so do
 * the Notebooks agent ops, whether they work on the open editor or on the
 * stored notebook.
 */

import { v4 as uuidv4 } from 'uuid';
import type {
  NotebookRuntime,
  PythonCellType,
  PythonNotebookCell,
} from '../../../extensionApi/studio/pythonNotebooksTypes';

export const PYTHON_IDENTIFIER = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** checkRunnable's reason for an empty cell; the user path runs it as a no-op. */
export const EMPTY_CELL_REASON = 'The cell is empty.';

/**
 * checkRunnable's reason while a new notebook's environment is still being
 * built; the agent's run tool waits for it.
 */
export const ENV_CREATING_REASON = 'The environment is still being created.';

/** First of df, df_2, df_3… not used by another SQL cell. */
export function nextSqlVariable(cells: PythonNotebookCell[]): string {
  const taken = new Set(
    cells
      .filter((c) => c.cell_type === 'sql')
      .map((c) => c.metadata.rosetta?.variable),
  );
  if (!taken.has('df')) return 'df';
  let n = 2;
  while (taken.has(`df_${n}`)) n += 1;
  return `df_${n}`;
}

/** Cell metadata for `type`: sql cells carry the language + result variable. */
export function metadataForType(
  type: PythonCellType,
  metadata: PythonNotebookCell['metadata'],
  cells: PythonNotebookCell[],
): PythonNotebookCell['metadata'] {
  const { rosetta, ...rest } = metadata;
  if (type !== 'sql') return rest;
  return {
    ...rest,
    rosetta: {
      ...rosetta,
      language: 'sql',
      variable: rosetta?.variable || nextSqlVariable(cells),
    },
  };
}

export function newCell(
  type: PythonCellType,
  cells: PythonNotebookCell[],
): PythonNotebookCell {
  return {
    id: uuidv4(),
    cell_type: type,
    source: '',
    outputs: [],
    execution_count: null,
    metadata: metadataForType(type, {}, cells),
  };
}

/**
 * Why a code or SQL cell can't run now, or null. A null runtime (not loaded
 * yet) doesn't block, as in the editor.
 */
export function checkRunnable(
  cell: PythonNotebookCell,
  runtime: NotebookRuntime | null,
): string | null {
  const variable = cell.metadata.rosetta?.variable ?? '';
  if (cell.cell_type === 'sql' && !PYTHON_IDENTIFIER.test(variable)) {
    return `"${variable}" is not a valid Python variable name.`;
  }
  if (runtime && runtime.status !== 'ready') {
    return runtime.status === 'creating'
      ? ENV_CREATING_REASON
      : 'The environment is not ready. Recreate it from the kernel bar.';
  }
  if (!cell.source.trim()) return EMPTY_CELL_REASON;
  return null;
}

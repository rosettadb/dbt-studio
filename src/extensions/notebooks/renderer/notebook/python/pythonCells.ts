/**
 * Ask-agent prompts of a Python notebook cell
 *
 * The chat messages behind "Explain error", "Fix with AI" and "Explain with
 * AI". (The cell helpers themselves are in `shared/pythonCells`.)
 */

import type { PythonNotebookCell } from '../../../../../extensionApi/studio/pythonNotebooksTypes';

export type AskAgentErrorRequest = {
  kind: 'explain-error' | 'fix-error';
  ename: string;
  evalue: string;
};

export type AskAgentRequest = AskAgentErrorRequest | { kind: 'explain-cell' };

// eslint-disable-next-line no-control-regex
const ANSI_PATTERN = /\u001b\[[0-9;?]*[ -/]*[@-~]/g;

function cellLabel(cell: PythonNotebookCell, index: number): string {
  const position = `cell ${index + 1}`;
  const id = `id \`${cell.id}\``;
  if (cell.cell_type === 'sql') {
    const variable = cell.metadata.rosetta?.variable;
    return `${position} (SQL${variable ? ` → \`${variable}\`` : ''}, ${id})`;
  }
  return `${position} (${cell.cell_type === 'markdown' ? 'Markdown' : 'Python'}, ${id})`;
}

function errorLabel({ ename, evalue }: AskAgentErrorRequest): string {
  const value =
    evalue
      .replace(ANSI_PATTERN, '')
      .split('\n')
      .find((line) => line.trim())
      ?.trim() ?? '';
  const text = value ? `${ename}: ${value}` : ename;
  return text.length > 200 ? `${text.slice(0, 199)}…` : text;
}

/**
 * The chat message for an ask-agent entry point. It names the cell and its
 * id so the agent goes straight to its tools; the agent reads the source and
 * the traceback itself, which keeps the chat history small.
 * `index` is the cell's 0-based position.
 */
export function buildAskAgentPrompt(
  cell: PythonNotebookCell,
  index: number,
  request: AskAgentRequest,
): string {
  const label = cellLabel(cell, index);
  switch (request.kind) {
    case 'fix-error':
      return `Fix the error in ${label}: ${errorLabel(request)}. Read the cell and its output, update the cell, and run it again to confirm.`;
    case 'explain-error':
      return `Explain the error in ${label}: ${errorLabel(request)}. Read the cell and its output, then explain what went wrong and how to fix it.`;
    default:
      return `Explain what ${label} does. Read the cell and its output first.`;
  }
}

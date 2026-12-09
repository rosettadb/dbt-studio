import type * as monaco from 'monaco-editor';
import {
  toDisposable,
  type Disposable,
} from '../../../../extensionHost/shared/protocol.shared';

/** Where the cursor is, as a contributor to the Python autocomplete sees it. */
export interface PythonCompletionPosition {
  /** The line of the cursor, up to the cursor. */
  lineUpToCursor: string;
  /** The project of the file, when it belongs to one. */
  projectId?: string;
  /** What an accepted item replaces: the word at the cursor. */
  range: monaco.IRange;
}

/**
 * A tool with its own Python API (dbt Python models: `dbt.ref`,
 * `dbt.source`) adds to the autocomplete of every Python editor.
 */
export interface PythonCompletionContributor {
  id: string;
  /**
   * The items for a position this tool owns (inside `dbt.ref('`: the model
   * names), or null when the position is not its own. When a contributor
   * answers, only its items are offered.
   */
  itemsAt?: (
    position: PythonCompletionPosition,
  ) =>
    | Promise<monaco.languages.CompletionItem[] | null>
    | monaco.languages.CompletionItem[]
    | null;
  /** Snippets offered in ordinary code, after the variables in scope. */
  codeSnippets?: (range: monaco.IRange) => monaco.languages.CompletionItem[];
}

const contributors: PythonCompletionContributor[] = [];

/** Adds a contributor; dispose to take it out again. */
export const registerPythonCompletionContributor = (
  contributor: PythonCompletionContributor,
): Disposable => {
  contributors.push(contributor);
  return toDisposable(() => {
    const index = contributors.indexOf(contributor);
    if (index >= 0) contributors.splice(index, 1);
  });
};

/** The items of the first contributor that owns the position, or null. */
export const pythonItemsAt = async (
  position: PythonCompletionPosition,
): Promise<monaco.languages.CompletionItem[] | null> => {
  // One after the other: the first answer wins.
  // eslint-disable-next-line no-restricted-syntax
  for (const contributor of contributors) {
    // eslint-disable-next-line no-await-in-loop
    const items = await contributor.itemsAt?.(position);
    if (items) return items;
  }
  return null;
};

/** The snippets of every contributor, for ordinary code. */
export const pythonCodeSnippets = (
  range: monaco.IRange,
): monaco.languages.CompletionItem[] =>
  contributors.flatMap(
    (contributor) => contributor.codeSnippets?.(range) ?? [],
  );

import type { QueryResultSnapshot } from '../../../../../types/backend';

/** A statement a query tool wants the user to see in the SQL Editor. */
export interface SqlEditorStatement {
  conversationId: number;
  /** The connection of the editor: a connection id, or `ducklake-<instanceId>`. */
  connectionId: string;
  sql: string;
}

/**
 * The SQL Editor, as Studio's query tools see it. The SQL Editor is an
 * extension, so the tools do not reach into it: the extension hands Studio
 * this link while it is active. Every method answers "no editor" (`false`
 * or `undefined`) at once when the window of the chat has no editor open
 * for the connection, and the tool then does the work itself.
 */
export interface SqlEditorLink {
  /** Appends the statement to the open editor of the connection. */
  show: (statement: SqlEditorStatement) => Promise<boolean>;
  /**
   * Runs the statement in that editor, like pressing Run. The editor pushes
   * the outcome to `AgentQueryRunsService.storeRunResult` when it is done.
   */
  run: (statement: SqlEditorStatement) => Promise<boolean>;
  /** What the result pane of the SQL Editor shows right now. */
  results: (request: {
    conversationId: number;
    tabId?: string;
    maxRows: number;
  }) => Promise<QueryResultSnapshot | undefined>;
}

let current: SqlEditorLink | undefined;

/** Hands Studio the SQL Editor. Returns the function that takes it back. */
export const setSqlEditorLink = (link: SqlEditorLink): (() => void) => {
  if (current) {
    throw new Error('The SQL Editor is already linked to the query tools');
  }
  current = link;
  return () => {
    if (current === link) current = undefined;
  };
};

export const getSqlEditorLink = (): SqlEditorLink | undefined => current;

/**
 * What the two halves of the SQL Editor extension say to each other about
 * the editor that is open in a window (`api.bridge`). No React, no
 * Electron: both halves import it.
 */
import type { QueryResultSnapshot } from '../../../extensionApi/studio/types';

/** The one bridge operation of the extension. */
export const SQL_EDITOR_OPERATION = 'editor';

/**
 * The channel the SQL Editor pushes the outcome of a run on, so the agent's
 * tools can read it (`studio_sql_get_agent_run_result`).
 */
export const SQL_RUN_RESULT_CHANNEL = 'sql:agent:query-run-result';

/** What the main half asks the window. */
export type SqlEditorRequest =
  /** The SQL in the editor of the connection. */
  | { op: 'read'; connectionId: string }
  /** Replaces the SQL in the editor of the connection. */
  | { op: 'write'; connectionId: string; args: { content: string } }
  /** Appends a statement to it, unless it is already there. */
  | { op: 'show'; connectionId: string; args: { sql: string } }
  /** Runs a statement in it, like pressing Run. */
  | { op: 'run'; connectionId: string; args: { sql: string } }
  /** What the result pane of the SQL Editor shows. */
  | { op: 'results'; args: { tabId?: string; maxRows?: number } };

/**
 * What the window answers: `open: false`, at once, when it has no editor
 * open for the connection (or, for `results`, when the SQL Editor is not
 * open), so the main half does not wait for one.
 */
export type SqlEditorAnswer<T = unknown> =
  | { open: false }
  | { open: true; data: T };

export interface SqlEditorContent {
  content: string;
}

export interface SqlRunResultPush {
  snapshot: QueryResultSnapshot;
  /** Date.now() of the editor when it pushed. */
  pushedAt: number;
}

/**
 * The editor's text with a statement appended as its own statement. The
 * text is returned unchanged when the statement is already in it.
 */
export function appendStatement(currentContent: string, sql: string): string {
  // Strip trailing semicolons to avoid chaining errors
  const trimmedContent = currentContent.replace(/;\s*$/, '').trim();
  const normalizedSql = sql.trim().replace(/;\s*$/, '');
  if (currentContent.includes(normalizedSql)) return currentContent;
  return trimmedContent
    ? `${trimmedContent};\n\n${normalizedSql}`
    : normalizedSql;
}

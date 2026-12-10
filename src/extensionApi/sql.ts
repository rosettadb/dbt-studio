/**
 * What the SQL Editor extension offers other extensions. It can be switched
 * off, so an extension that builds on it checks that it is there:
 *
 * ```tsx
 * // in a component: renders again when the SQL Editor is switched on or off
 * const sql = useExtensionExports<SqlRendererExports>(SQL_EXTENSION_ID);
 * const FileEditor = sql?.FileEditor ?? EditorTabs;
 * ```
 */
import type React from 'react';
import type { EditorTabs } from '../renderer/components/fileViews/CodeFileView';

export const SQL_EXTENSION_ID = 'rosetta.sql';

/**
 * The same props as Studio's `EditorTabs`: the project, and what a view of
 * a kind of SQL file adds (`sqlLanguage`, `onExecuteQuery`, `onExecuteCte`,
 * `extraActions`).
 */
export type SqlFileEditorProps = React.ComponentProps<typeof EditorTabs>;

/** Returned by the UI half's `activate`. */
export interface SqlRendererExports {
  /** Version of this contract; raised when something is removed or changes. */
  apiVersion: 1;
  /**
   * The editor of a project's `.sql` file: Studio's `EditorTabs` with what
   * the SQL Editor adds to a file that runs as written (the gutter arrow of
   * each statement and Run on the top bar, on the connection picked in the
   * Data section, with the rows in the SQL RESULTS panel). An extension
   * with its own kind of SQL file renders it in place of `EditorTabs` and
   * passes its additions as props (the dbt extension: Jinja, the Execute
   * code lenses, its buttons).
   */
  FileEditor: React.ComponentType<SqlFileEditorProps>;
}

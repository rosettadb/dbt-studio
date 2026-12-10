import React from 'react';
import { toast } from 'react-toastify';
import type {
  FileViewDefinition,
  FileViewProps,
} from '../../../../extensionApi/renderer';
import type { SqlFileEditorProps } from '../../../../extensionApi/sql';
import { EditorTabs } from '../../../../extensionApi/studio/fileViews';
import { useTabs } from '../../../../extensionApi/studio/tabs';
import { useQueryResults } from '../../../../extensionApi/studio/queryResults';
import { useRunAction } from '../../../../extensionApi/studio/runActions';
import { getConnectionUi } from '../../../../extensionApi/studio/connectionsRegistry';
import { parseSqlEditorStatements } from '../../../../extensionApi/studio/sqlStatements';
import { findEditorOfFile, useSqlRunArrows } from './useSqlRunArrows';
import { useSqlFileCompletions } from './useSqlFileCompletions';
import { runPlainSql, usePlainSqlRun } from './results/plainSqlRunStore';
import { useProjectSqlConnection } from './data/useProjectSqlConnection';
import { runsAsWritten } from './runsAsWritten';

/**
 * The editor of a project's `.sql` file: Studio's editor tab (the file's
 * text, saving, the unsaved mark) with what the SQL Editor adds to plain
 * SQL, run as written like a query in a database console. The Run button of
 * the top bar runs the whole file and a green arrow in the gutter runs its
 * statement, on the connection picked in the sidebar's Data section; the
 * rows land in the SQL RESULTS panel. That connection's tables and columns
 * are in the autocomplete.
 *
 * It takes the props of `EditorTabs`, so an extension with its own kind of
 * SQL file shows this editor with its additions on top (the dbt extension:
 * Jinja, the Execute code lenses, its buttons). A file that does not run as
 * written (dbt SQL) gets no run controls here.
 */
export const SqlFileEditor: React.FC<SqlFileEditorProps> = (props) => {
  const { project } = props;
  const { activeTab } = useTabs();
  const { state: queryState } = useQueryResults();

  const filePath = activeTab?.path;
  const isPlainSqlFile = runsAsWritten(project, filePath);

  const [connectionId, , pickedConnectionType, schemaSourceId] =
    useProjectSqlConnection(project.id, project.connectionId);
  // The picked connection's tables and columns in the autocomplete, as in
  // the SQL Editor screen.
  useSqlFileCompletions({
    projectId: project.id,
    filePath,
    enabled: isPlainSqlFile,
    schemaSourceId,
  });
  // Some databases split statements their own way (Oracle's PL/SQL blocks)
  const parseStatements =
    getConnectionUi(pickedConnectionType)?.parseEditorStatements ??
    parseSqlEditorStatements;
  const runPlainSqlOnPickedConnection = (sql: string) => {
    if (!sql.trim()) return;
    if (!connectionId) {
      toast.info('Pick a connection in the Data section first');
      return;
    }
    runPlainSql({ project, connectionId, sql, limit: queryState.limit });
  };
  useSqlRunArrows({
    projectId: project.id,
    filePath,
    enabled: isPlainSqlFile,
    parseStatements,
    onRun: runPlainSqlOnPickedConnection,
  });
  // The Run button of the top bar runs the whole file, as the SQL editor's
  // does; the gutter arrows run one statement.
  const plainSqlRun = usePlainSqlRun();
  useRunAction(
    isPlainSqlFile
      ? {
          // The id is from when the dbt extension had this button.
          id: 'dbt.plainSql.run',
          priority: 100,
          label: 'Run',
          run: () => {
            if (!filePath) return;
            // With the editor's unsaved edits, as on screen
            const editor = findEditorOfFile(project.id, filePath);
            if (editor) runPlainSqlOnPickedConnection(editor.getValue());
          },
          isRunning:
            plainSqlRun.isRunning && plainSqlRun.projectId === project.id,
          disabled: !connectionId,
          tooltip: connectionId
            ? 'Run all queries in this file'
            : 'Pick a connection in the Data section first',
        }
      : null,
  );

  // eslint-disable-next-line react/jsx-props-no-spreading
  return <EditorTabs {...props} />;
};

const SqlFileView: React.FC<FileViewProps> = ({ project }) => (
  <SqlFileEditor project={project} />
);

/**
 * Takes every `.sql` file of a project, ahead of the plain code editor
 * (priority 0). An extension with its own kind of SQL file takes those with
 * a higher priority and shows `SqlFileEditor` itself (the dbt extension:
 * the `.sql` files in the dbt folders of a dbt project, priority 10).
 */
export const sqlFileView: FileViewDefinition = {
  id: 'sql.file',
  priority: 5,
  matches: (tab) => tab.path.endsWith('.sql'),
  Component: SqlFileView,
};

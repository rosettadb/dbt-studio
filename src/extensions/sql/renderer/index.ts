import {
  STUDIO_SLOTS,
  type ExtensionRendererApi,
  type ExtensionRendererModule,
} from '../../../extensionApi/renderer';
import type { SqlRendererExports } from '../../../extensionApi/sql';
import SqlScreen from './SqlScreen';
import { sqlDashboardCard, sqlNavigationItem } from './contributions';
import { ipc } from './ipc';
import { SqlFileEditor, sqlFileView } from './fileView/SqlFileEditor';
import { projectDataSection } from './fileView/data/ProjectDataSection';
import { plainSqlResultsPanel } from './fileView/results/PlainSqlResultsPanel';
import { bindDbtApi } from './fileView/runsAsWritten';

/**
 * UI half of the SQL Editor extension: the SQL Editor screen with its
 * sidebar entry and Home card, and the `.sql` files of a project.
 */
const activate = (api: ExtensionRendererApi): SqlRendererExports => {
  // The extension's own code reaches the main process through `api.ipc`.
  ipc.bind(api.ipc);
  // Which `.sql` files are dbt SQL is asked from the dbt extension.
  bindDbtApi(api);

  api.navigation.addItem(sqlNavigationItem);

  api.screens.add({
    id: 'sql',
    paths: ['sql'],
    Component: SqlScreen,
    // The data lake's query history lives in the SQL Editor.
    redirects: [{ from: 'data-lake/history', to: '/app/sql' }],
    assistant: true,
  });

  api.dashboard.addCard(sqlDashboardCard);

  // A .sql file of a project opens in the editor with the run controls of
  // plain SQL: a gutter arrow per statement and Run on the top bar.
  api.fileViews.add(sqlFileView);
  // Plain SQL runs as written, on the connection picked in the Data
  // section under the file tree, with the rows in the SQL RESULTS panel.
  api.slots.add(STUDIO_SLOTS.projectExplorerFooter, projectDataSection);
  // Right after the query results (500).
  api.panels.add({ ...plainSqlResultsPanel, order: 550 });

  // What other extensions ask the SQL Editor (src/extensionApi/sql.ts).
  return { apiVersion: 1, FileEditor: SqlFileEditor };
};

export const sqlRenderer: ExtensionRendererModule = { activate };

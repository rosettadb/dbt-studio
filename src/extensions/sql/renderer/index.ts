import {
  STUDIO_SLOTS,
  type ExtensionRendererApi,
  type ExtensionRendererModule,
} from '../../../extensionApi/renderer';
import type { SqlRendererExports } from '../../../extensionApi/sql';
import SqlScreen from './SqlScreen';
import { sqlDashboardCard, sqlNavigationItem } from './contributions';
import { ipc } from './ipc';
import { bindSqlEditorBridge } from './editorBridge.service';
import {
  sqlChatScope,
  sqlEditorReadToolCalls,
  sqlEditorToolCalls,
} from './sqlChat';
import { sqlCodeBlockRenderer, sqlToolCallWidget } from './sqlChatWidgets';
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
  // The agents reach the editor that is open in this window through this.
  bindSqlEditorBridge(api);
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

  // The assistant of the screen: its badge and empty text, and how the
  // chat shows the tools that read and write the SQL editor.
  api.ai.chat.addScope(sqlChatScope);
  api.ai.chat.renderers.addToolCall({
    ...sqlEditorToolCalls,
    navigationItemId: sqlNavigationItem.id,
  });
  api.ai.chat.renderers.addToolCall({
    ...sqlEditorReadToolCalls,
    navigationItemId: sqlNavigationItem.id,
  });
  // In the full-window chat a query is a card with Run and a way to the
  // SQL Editor: under the calls of the SQL tools, and for the SQL of an
  // answer.
  api.ai.chat.widgets.add(sqlToolCallWidget);
  api.ai.chat.renderers.addCodeBlock(sqlCodeBlockRenderer);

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

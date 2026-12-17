import { InsertChartOutlined as ChartBoardIcon } from '@mui/icons-material';
import React from 'react';
import type {
  ExtensionRendererApi,
  ExtensionRendererModule,
  FileTreeRow,
} from '../../../extensionApi/renderer';
import { isChartsBoardPath, isChartsPartial } from '../shared/dbtCharts';
import { chartsFileView } from './ChartsFileView';
import { chartsServerPanel } from './ChartsServerPanel';
import { chartsToolCalls } from './chartsToolCalls';
import { chartsChatWidget } from './chartsChatWidget';
import { resetChartsServerStore } from './chartsServerStore';
import { bindDbtApi } from './dbtApi';
import { ipc } from './ipc';

const BoardIcon: React.FC<FileTreeRow> = () =>
  React.createElement(ChartBoardIcon, {
    fontSize: 'inherit',
    sx: { color: 'primary.main' },
  });

/**
 * UI half of the dbt Charts extension: the board view of a file under
 * charts/, the board server's log panel, and the board icon in the file
 * tree.
 */
const activate = (api: ExtensionRendererApi): void => {
  ipc.bind(api.ipc);
  bindDbtApi(api);

  // A YAML file under charts/ opens as a board, next to its source.
  api.fileViews.add(chartsFileView);

  // After the runner logs panel (800).
  api.panels.add({ ...chartsServerPanel, order: 900 });

  // How the chat shows the calls of the board tools.
  // The boards are files of the project: Studio's Project item.
  chartsToolCalls.forEach((renderer) =>
    api.ai.chat.renderers.addToolCall({
      ...renderer,
      navigationItemId: 'project',
    }),
  );
  // In the full-window chat: the card of a board a call validated or
  // refreshed, with the live board in the side panel.
  api.ai.chat.widgets.add(chartsChatWidget);

  // A board under the project-root charts/ folder (partials and meta.yml
  // keep the YAML badge: they have no page of their own).
  api.fileTree.addIcon({
    id: 'dbt-charts.board',
    when: (row) =>
      !row.isFolder &&
      isChartsBoardPath(row.projectPath, row.path) &&
      !isChartsPartial(row.path),
    Component: BoardIcon,
  });
};

const deactivate = (): void => {
  resetChartsServerStore();
};

export const dbtChartsRenderer: ExtensionRendererModule = {
  activate,
  deactivate,
};

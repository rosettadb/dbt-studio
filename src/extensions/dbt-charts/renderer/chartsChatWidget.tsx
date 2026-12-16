import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import ViewSidebarOutlinedIcon from '@mui/icons-material/ViewSidebarOutlined';
import type {
  ChatToolCall,
  ChatToolWidget,
  ChatToolWidgetProps,
} from '../../../extensionApi/renderer';
import { subscribeToToolResult } from '../../../extensionApi/studio/agentEvents';
import { ChatToolIcon } from '../../../extensionApi/studio/chatToolCallDisplay';
import {
  ChatCodeCard,
  useChatPreview,
  useOpenFileInIde,
  type ChatCodeCardAction,
} from '../../../extensionApi/studio/chatWidgets';
import { ChartsPreviewPane } from './ChartsPreviewPane';
import { useChartsBoardServer } from './useChartsBoardServer';
import {
  DBT_CHARTS_REFRESH_MUTATION,
  boardUrlPath,
  folderUrlPath,
  isChartsBoardPath,
  isChartsPartial,
} from '../shared/dbtCharts';

/**
 * The card of a chart board in the full-window chat (scope `studio`),
 * under the calls that validated a board or refreshed its preview: which
 * board it is, how its validation came out, the live board in the side
 * panel (as the board view of the project screen shows it, with what is
 * shown while dbt Charts is not ready), and the way to the file.
 *
 * The live board needs the project's `dct serve`. It is started when the
 * card moves into the side panel, not before: one server runs for all of
 * Studio, so starting it stops the one of another project.
 */

const STUDIO_SCOPE = 'studio';

/** The board a finished call worked on, with what its validation counted. */
export const boardOfCall = (
  call: ChatToolCall,
): {
  relativePath: string;
  errorCount?: number;
  warningCount?: number;
} | null => {
  const result = call.result as Record<string, unknown> | undefined;
  if (!result || result.ok !== true) return null;
  if (call.toolName === 'studio_charts_refresh_preview') {
    return result.mutation === DBT_CHARTS_REFRESH_MUTATION &&
      typeof result.relativePath === 'string'
      ? { relativePath: result.relativePath }
      : null;
  }
  const data = result.data as Record<string, unknown> | undefined;
  if (!data || typeof data.path !== 'string') return null;
  return {
    relativePath: data.path,
    errorCount: typeof data.errorCount === 'number' ? data.errorCount : 0,
    warningCount: typeof data.warningCount === 'number' ? data.warningCount : 0,
  };
};

const countText = (count: number, one: string): string =>
  `${count} ${count === 1 ? one : `${one}s`}`;

/** How a validation came out, in a few words; nothing for a refresh. */
const validationText = (board: {
  errorCount?: number;
  warningCount?: number;
}): string | undefined => {
  if (board.errorCount === undefined) return undefined;
  if (board.errorCount > 0) return countText(board.errorCount, 'error');
  if (board.warningCount) return countText(board.warningCount, 'warning');
  return 'Valid';
};

/** The live board. Mounted only while the card is in the side panel. */
const BoardPanel: React.FC<{
  projectPath: string;
  filePath: string;
  relativePath: string;
  errorCount: number;
  onOpen: () => void;
}> = ({ projectPath, filePath, relativePath, errorCount, onOpen }) => {
  const { server, setup } = useChartsBoardServer(projectPath);

  // A later studio_charts_refresh_preview of this board reloads it here
  // too, as it does in the board view of the project screen.
  const [reloadKey, setReloadKey] = React.useState(0);
  const reload = React.useCallback(() => setReloadKey((key) => key + 1), []);
  React.useEffect(
    () =>
      subscribeToToolResult((payload) => {
        if (payload.toolName !== 'studio_charts_refresh_preview') return;
        const result = payload.result as Record<string, unknown> | undefined;
        if (result?.ok === true && result.relativePath === relativePath) {
          reload();
        }
      }),
    [relativePath, reload],
  );

  return (
    <Box
      data-testid="charts-chat-board"
      sx={{
        height: '100%',
        minHeight: 480,
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
      }}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <Typography
          variant="caption"
          color="text.secondary"
          noWrap
          sx={{ flex: 1, minWidth: 0 }}
        >
          {relativePath}
        </Typography>
        <Button size="small" startIcon={<OpenInNewIcon />} onClick={onOpen}>
          Open in IDE
        </Button>
      </Box>
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: 1,
          overflow: 'hidden',
        }}
      >
        <ChartsPreviewPane
          boardPath={boardUrlPath(projectPath, filePath)}
          folderPath={folderUrlPath(projectPath, filePath)}
          isPartial={isChartsPartial(filePath)}
          serverState={server.state}
          serverUrl={server.url}
          reloadKey={reloadKey}
          errorCount={errorCount}
          setup={setup}
          onReload={reload}
        />
      </Box>
    </Box>
  );
};

const BoardCard: React.FC<ChatToolWidgetProps> = ({ call, projectPath }) => {
  const board = React.useMemo(() => boardOfCall(call), [call]);
  const preview = useChatPreview(call.id);
  const openFileInIde = useOpenFileInIde(projectPath);
  if (!board || !projectPath) return null;

  const filePath = `${projectPath}/${board.relativePath}`;
  // A path outside charts/ is no board: nothing to show for it.
  if (!isChartsBoardPath(projectPath, filePath)) return null;
  const open = () => openFileInIde(filePath);
  const validation = validationText(board);

  const actions: ChatCodeCardAction[] = [
    ...(preview.available
      ? [
          {
            id: 'side-panel',
            label: preview.isShown
              ? 'Close in the side panel'
              : 'Show the board in the side panel',
            icon: <ViewSidebarOutlinedIcon />,
            active: preview.isShown,
            onClick: preview.toggle,
          },
        ]
      : []),
    {
      id: 'open-in-ide',
      label: 'Open in IDE',
      icon: <OpenInNewIcon />,
      onClick: open,
    },
  ];

  return (
    <ChatCodeCard
      icon={<ChatToolIcon kind="chart" />}
      title="Chart board"
      subtitle={
        validation
          ? `${board.relativePath} · ${validation}`
          : board.relativePath
      }
      actions={actions}
    >
      {preview.place(
        null,
        <BoardPanel
          projectPath={projectPath}
          filePath={filePath}
          relativePath={board.relativePath}
          errorCount={board.errorCount ?? 0}
          onOpen={open}
        />,
      )}
      {preview.isShown && (
        <Box sx={{ p: 1 }}>
          <Typography variant="caption" color="text.secondary" role="status">
            The board is in the side panel.
          </Typography>
        </Box>
      )}
    </ChatCodeCard>
  );
};

/** The card of a board, under the calls of the board tools. */
export const chartsChatWidget: ChatToolWidget = {
  id: 'dbt-charts.board-card',
  tools: ['studio_charts_validate', 'studio_charts_refresh_preview'],
  when: ({ scope }) => scope === STUDIO_SCOPE,
  Component: BoardCard,
};

import React from 'react';
import { Box, Typography } from '@mui/material';
import { PlayArrow, Stop, ViewSidebarOutlined } from '@mui/icons-material';
import { v4 as uuidV4 } from 'uuid';
import { isMutationSql } from '../../../shared/sqlMutation';
import { connectorsServices } from '../../services';
import { ChatCodeCard, type ChatCodeCardAction } from './ChatCodeCard';
import { ChatRunConfirmDialog } from './ChatRunConfirmDialog';
import { ChatToolIcon } from './chatToolIcons';
import { useChatPreview } from './chatPreviewPanel';
import {
  QueryResultTableView,
  tableOfQueryResponse,
  type QueryResultTable,
} from './queryResultWidget';

export interface ChatSqlCardProps {
  /**
   * Names the card among the cards of the conversation: the id of its tool
   * call. The side panel goes by it.
   */
  cardKey: string;
  /** "SQL" when left out. */
  title?: string;
  /** Dimmed, after the title: the name of the connection. */
  subtitle?: string;
  sql: string;
  /**
   * The connection Run runs the statement on. Without one the card has no
   * Run: it shows the statement and what `initialTable` holds.
   */
  connectionId?: string;
  /**
   * The rows the assistant's own run came back with. Shown until the user
   * runs the statement again.
   */
  initialTable?: QueryResultTable | null;
  /** More buttons, after Run: "Open in SQL Editor". */
  actions?: ReadonlyArray<ChatCodeCardAction>;
}

type RunState =
  | { status: 'idle' }
  | { status: 'running'; queryId: string }
  | {
      status: 'done';
      table: QueryResultTable | null;
      message: string;
    }
  | { status: 'error'; message: string };

const messageOf = (response: {
  isCommand?: boolean;
  commandType?: string;
  rowCount?: number;
  duration?: number;
}): string => {
  const took =
    response.duration === undefined ? '' : ` in ${response.duration}ms`;
  if (response.isCommand) {
    const affected =
      response.rowCount === undefined
        ? ''
        : `, ${response.rowCount} row(s) affected`;
    return `${response.commandType ?? 'Statement'} ran${affected}${took}.`;
  }
  return `No rows${took}.`;
};

/**
 * A SQL statement of the conversation as a card: the statement, a Run
 * button that runs it on its connection, and the rows under it (or in the
 * side panel of the full-window chat). Running is the user's own act, like
 * Run in the SQL Editor: the assistant is not told about the result.
 */
export const ChatSqlCard: React.FC<ChatSqlCardProps> = ({
  cardKey,
  title = 'SQL',
  subtitle,
  sql,
  connectionId,
  initialTable = null,
  actions = [],
}) => {
  const [run, setRun] = React.useState<RunState>({ status: 'idle' });
  const [isConfirming, setIsConfirming] = React.useState(false);
  const preview = useChatPreview(cardKey);
  // An answer that comes back after the card went away is dropped.
  const isMounted = React.useRef(true);
  React.useEffect(
    () => () => {
      isMounted.current = false;
    },
    [],
  );

  const execute = React.useCallback(async () => {
    if (!connectionId) return;
    const queryId = uuidV4();
    setRun({ status: 'running', queryId });
    try {
      const response = await connectorsServices.executeQueryForConnection({
        connectionId,
        query: sql,
        queryId,
      });
      if (!isMounted.current) return;
      if (response.error || response.success === false) {
        setRun({
          status: 'error',
          message: response.error ?? 'The statement failed.',
        });
        return;
      }
      const table = tableOfQueryResponse(response);
      setRun({
        status: 'done',
        table,
        message: table
          ? `Ran${response.duration === undefined ? '' : ` in ${response.duration}ms`}.`
          : messageOf(response),
      });
    } catch (error) {
      if (!isMounted.current) return;
      setRun({
        status: 'error',
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }, [connectionId, sql]);

  const isRunning = run.status === 'running';
  const runningQueryId = run.status === 'running' ? run.queryId : undefined;

  // The rows on show: the user's own run once there is one, the
  // assistant's until then.
  const table = run.status === 'done' ? run.table : initialTable;
  const showsOwnRun = run.status === 'done' || run.status === 'error';

  const cardActions: ChatCodeCardAction[] = [
    ...(connectionId
      ? [
          isRunning
            ? {
                id: 'stop',
                label: 'Stop',
                icon: <Stop />,
                onClick: () => {
                  if (runningQueryId) {
                    connectorsServices
                      .cancelQuery(runningQueryId)
                      .catch(() => undefined);
                  }
                },
              }
            : {
                id: 'run',
                label: 'Run',
                icon: <PlayArrow />,
                onClick: () => {
                  if (isMutationSql(sql)) setIsConfirming(true);
                  else execute();
                },
              },
        ]
      : []),
    ...(preview.available && table
      ? [
          {
            id: 'side-panel',
            label: preview.isShown
              ? 'Show the result under the statement'
              : 'Show the result in the side panel',
            icon: <ViewSidebarOutlined />,
            active: preview.isShown,
            onClick: preview.toggle,
          },
        ]
      : []),
    ...actions,
  ];

  const status =
    (isRunning && 'Running…') || (showsOwnRun && run.message) || null;

  return (
    <>
      <ChatCodeCard
        icon={<ChatToolIcon kind="sql" />}
        title={title}
        subtitle={subtitle}
        code={sql}
        language="sql"
        actions={cardActions}
      >
        {(status || table) && (
          <Box
            sx={{ p: 1, display: 'flex', flexDirection: 'column', gap: 0.75 }}
          >
            {status && (
              <Typography
                variant="caption"
                role={run.status === 'error' ? 'alert' : 'status'}
                sx={{
                  color:
                    run.status === 'error' ? 'error.main' : 'text.secondary',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                }}
              >
                {status}
              </Typography>
            )}
            {table &&
              run.status !== 'error' &&
              preview.place(
                <QueryResultTableView table={table} />,
                <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
                  <Typography variant="caption" color="text.secondary" noWrap>
                    {subtitle ? `${title} · ${subtitle}` : title}
                  </Typography>
                  <QueryResultTableView table={table} maxHeight="none" />
                </Box>,
              )}
            {table && run.status !== 'error' && preview.isShown && (
              <Typography variant="caption" color="text.secondary">
                The result is in the side panel.
              </Typography>
            )}
          </Box>
        )}
      </ChatCodeCard>
      <ChatRunConfirmDialog
        open={isConfirming}
        code={sql}
        target={subtitle ? `on ${subtitle}` : undefined}
        onCancel={() => setIsConfirming(false)}
        onConfirm={() => {
          setIsConfirming(false);
          execute();
        }}
      />
    </>
  );
};

import React from 'react';
import { Box, Button, Typography, useTheme } from '@mui/material';
import Editor, { type OnMount } from '@monaco-editor/react';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import RestartAltIcon from '@mui/icons-material/RestartAlt';
import StopIcon from '@mui/icons-material/Stop';
import ViewSidebarOutlinedIcon from '@mui/icons-material/ViewSidebarOutlined';
import { v4 as uuidV4 } from 'uuid';
import { ChatToolIcon } from '../../../extensionApi/studio/chatToolCallDisplay';
import {
  ChatCodeCard,
  ChatRunConfirmDialog,
  QueryResultTableView,
  useChatPreview,
  type ChatCodeCardAction,
  type QueryResultTable,
} from '../../../extensionApi/studio/chatWidgets';
import { connectorsServices } from '../../../extensionApi/studio/services';
import { isMutationSql } from '../../../extensionApi/studio/sqlStatements';
import type {
  QueryResponseType,
  SupportedConnectionTypes,
} from '../../../extensionApi/studio/types';
import { QueryResult } from './queryResult';

/**
 * A query of the full-window chat as the SQL Editor shows it.
 *
 * The card in the conversation is the record: the statement the assistant
 * wrote and the rows it got stay as they are. What the user does with the
 * statement (change it, run it, page through the rows, chart them, export
 * them) is the working copy, and the working copy is what moves into the
 * side panel: there it is a small SQL Editor on the same connection.
 */

export interface SqlChatCardProps {
  /**
   * Names the card among the cards of the conversation: the id of its tool
   * call. The side panel goes by it.
   */
  cardKey: string;
  /** "SQL" when left out. */
  title?: string;
  /** The statement the assistant wrote. */
  sql: string;
  /** The name of the connection, dimmed after the title. */
  connectionName?: string;
  /**
   * The connection Run runs a statement on. Without one the card runs
   * nothing: it shows the statement and what `initialTable` holds.
   */
  connectionId?: string;
  /** What kind of connection that is: what its result can be exported as. */
  connectionType?: SupportedConnectionTypes;
  /** The rows the assistant's own run came back with. */
  initialTable?: QueryResultTable | null;
  /** Opens a statement in the SQL Editor, where the connection is known. */
  openInSqlEditor?: (sql: string) => void;
}

/** What a run came back with, and the statement it was. */
type RanResponse = QueryResponseType & { originalSql: string };

type RunState =
  | { status: 'idle' }
  | { status: 'running'; queryId: string }
  | { status: 'done'; response: RanResponse }
  | { status: 'error'; message: string };

const messageOf = (response: QueryResponseType): string => {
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

const hasRows = (response: QueryResponseType): boolean =>
  Array.isArray(response.data) && response.data.length > 0;

const Note: React.FC<{ error?: boolean; children: React.ReactNode }> = ({
  error = false,
  children,
}) => (
  <Typography
    variant="caption"
    role={error ? 'alert' : 'status'}
    sx={{
      color: error ? 'error.main' : 'text.secondary',
      whiteSpace: 'pre-wrap',
      wordBreak: 'break-word',
    }}
  >
    {children}
  </Typography>
);

/**
 * What the user's own run came to: the rows as the SQL Editor shows them
 * (pages, chart, export), or what it said instead of rows.
 */
const RunOutcome: React.FC<{
  run: RunState;
  connectionId?: string;
  connectionType?: SupportedConnectionTypes;
  /** The room the rows get: a height under the card, the rest in the panel. */
  rowsSx: Record<string, unknown>;
}> = ({ run, connectionId, connectionType, rowsSx }) => {
  if (run.status === 'idle') return null;
  if (run.status === 'running') return <Note>Running…</Note>;
  if (run.status === 'error') return <Note error>{run.message}</Note>;
  if (!hasRows(run.response)) return <Note>{messageOf(run.response)}</Note>;
  return (
    <Box
      sx={{
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: 1,
        overflow: 'hidden',
        minWidth: 0,
        ...rowsSx,
      }}
    >
      <QueryResult
        compact
        results={run.response}
        exportContext={
          connectionType
            ? {
                connectionType,
                connectionId,
                originalSql: run.response.originalSql,
              }
            : undefined
        }
      />
    </Box>
  );
};

const EDITOR_HEIGHT = 150;

export const SqlChatCard: React.FC<SqlChatCardProps> = ({
  cardKey,
  title = 'SQL',
  sql,
  connectionName,
  connectionId,
  connectionType,
  initialTable = null,
  openInSqlEditor,
}) => {
  const theme = useTheme();
  const preview = useChatPreview(cardKey);
  // The working copy of the statement. The card keeps showing `sql`.
  const [draft, setDraft] = React.useState(sql);
  const [run, setRun] = React.useState<RunState>({ status: 'idle' });
  // The statement that waits for the user's yes, or null.
  const [confirming, setConfirming] = React.useState<string | null>(null);
  // An answer that comes back after the card went away is dropped.
  const isMounted = React.useRef(true);
  React.useEffect(
    () => () => {
      isMounted.current = false;
    },
    [],
  );

  const execute = React.useCallback(
    async (statement: string) => {
      if (!connectionId) return;
      const queryId = uuidV4();
      setRun({ status: 'running', queryId });
      try {
        const response = await connectorsServices.executeQueryForConnection({
          connectionId,
          query: statement,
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
        setRun({
          status: 'done',
          response: { ...response, originalSql: statement },
        });
      } catch (error) {
        if (!isMounted.current) return;
        setRun({
          status: 'error',
          message: error instanceof Error ? error.message : String(error),
        });
      }
    },
    [connectionId],
  );

  const isRunning = run.status === 'running';
  const runningQueryId = run.status === 'running' ? run.queryId : undefined;

  const start = React.useCallback(
    (statement: string) => {
      if (!statement.trim() || isRunning) return;
      if (isMutationSql(statement)) setConfirming(statement);
      else execute(statement);
    },
    [execute, isRunning],
  );

  const stop = React.useCallback(() => {
    if (runningQueryId) {
      connectorsServices.cancelQuery(runningQueryId).catch(() => undefined);
    }
  }, [runningQueryId]);

  // Ctrl/Cmd+Enter in the editor runs what is typed. The editor keeps the
  // command it was given when it mounted, so it reads the latest through a
  // ref.
  const runDraft = React.useRef<() => void>(() => undefined);
  React.useEffect(() => {
    runDraft.current = () => start(draft);
  }, [start, draft]);
  const onEditorMount: OnMount = (editor, monaco) => {
    editor.addCommand(
      // eslint-disable-next-line no-bitwise
      monaco.KeyMod.CtrlCmd | monaco.KeyCode.Enter,
      () => runDraft.current(),
    );
  };

  const isEdited = draft.trim() !== sql.trim();
  const ownRun = run.status !== 'idle';

  const cardActions: ChatCodeCardAction[] = [
    ...(connectionId
      ? [
          isRunning
            ? { id: 'stop', label: 'Stop', icon: <StopIcon />, onClick: stop }
            : {
                id: 'run',
                label: 'Run',
                icon: <PlayArrowIcon />,
                // The card runs what the card shows.
                onClick: () => start(sql),
              },
        ]
      : []),
    ...(preview.available && (connectionId || initialTable)
      ? [
          {
            id: 'side-panel',
            label: preview.isShown
              ? 'Close in the side panel'
              : 'Open in the side panel',
            icon: <ViewSidebarOutlinedIcon />,
            active: preview.isShown,
            onClick: preview.toggle,
          },
        ]
      : []),
    ...(openInSqlEditor
      ? [
          {
            id: 'open-in-sql-editor',
            label: 'Open in SQL Editor',
            icon: <OpenInNewIcon />,
            onClick: () => openInSqlEditor(sql),
          },
        ]
      : []),
  ];

  const sample = initialTable && (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      {(ownRun || preview.isShown) && (
        <Typography variant="caption" color="text.secondary">
          What the assistant got
        </Typography>
      )}
      <QueryResultTableView table={initialTable} />
    </Box>
  );

  // Under the card: the user's own run, once there is one.
  const inline = ownRun ? (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.5 }}>
      <Typography variant="caption" color="text.secondary">
        {run.status === 'done' && run.response.originalSql.trim() !== sql.trim()
          ? 'Your run of the statement you changed'
          : 'Your run'}
      </Typography>
      <RunOutcome
        run={run}
        connectionId={connectionId}
        connectionType={connectionType}
        rowsSx={{ height: 360 }}
      />
    </Box>
  ) : null;

  // In the side panel: the statement to work on, and what it comes to.
  const inPanel = (
    <Box
      data-testid="sql-chat-workbench"
      sx={{
        height: '100%',
        minHeight: 420,
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
      }}
    >
      <Typography variant="caption" color="text.secondary" noWrap>
        {connectionName ? `${title} · ${connectionName}` : title}
      </Typography>
      {connectionId && (
        <>
          <Box
            sx={{
              border: '1px solid',
              borderColor: 'divider',
              borderRadius: 1,
              overflow: 'hidden',
              flexShrink: 0,
            }}
          >
            <Editor
              height={`${EDITOR_HEIGHT}px`}
              defaultLanguage="sql"
              value={draft}
              onChange={(value) => setDraft(value ?? '')}
              onMount={onEditorMount}
              theme={
                theme.palette.mode === 'dark'
                  ? 'sql-enhanced-dark'
                  : 'sql-enhanced-light'
              }
              options={{
                minimap: { enabled: false },
                lineNumbers: 'on',
                lineNumbersMinChars: 3,
                scrollBeyondLastLine: false,
                wordWrap: 'on',
                fontSize: 12,
                tabSize: 2,
                automaticLayout: true,
                padding: { top: 4, bottom: 4 },
                occurrencesHighlight: 'off',
              }}
            />
          </Box>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 0.75,
              flexShrink: 0,
            }}
          >
            {isRunning ? (
              <Button
                size="small"
                variant="outlined"
                startIcon={<StopIcon />}
                onClick={stop}
              >
                Stop
              </Button>
            ) : (
              <Button
                size="small"
                variant="contained"
                disableElevation
                startIcon={<PlayArrowIcon />}
                disabled={!draft.trim()}
                onClick={() => start(draft)}
              >
                Run
              </Button>
            )}
            {isEdited && (
              <Button
                size="small"
                startIcon={<RestartAltIcon />}
                onClick={() => setDraft(sql)}
              >
                Reset to the assistant&apos;s statement
              </Button>
            )}
            <Box sx={{ flex: 1 }} />
            {openInSqlEditor && (
              <Button
                size="small"
                startIcon={<OpenInNewIcon />}
                onClick={() => openInSqlEditor(draft)}
              >
                Open in SQL Editor
              </Button>
            )}
          </Box>
        </>
      )}
      {ownRun ? (
        <RunOutcome
          run={run}
          connectionId={connectionId}
          connectionType={connectionType}
          rowsSx={{ flex: 1, minHeight: 240 }}
        />
      ) : (
        <>
          {initialTable && (
            <>
              <Note>
                {connectionId
                  ? 'These are the rows the assistant got. Run the statement for the full result.'
                  : 'These are the rows the assistant got.'}
              </Note>
              <QueryResultTableView table={initialTable} maxHeight="none" />
            </>
          )}
          {!initialTable && connectionId && (
            <Note>Run the statement to see its result.</Note>
          )}
        </>
      )}
    </Box>
  );

  const hasBody = Boolean(sample) || ownRun || preview.isShown;

  return (
    <>
      <ChatCodeCard
        icon={<ChatToolIcon kind="sql" />}
        title={title}
        subtitle={connectionName}
        code={sql}
        language="sql"
        actions={cardActions}
      >
        {hasBody && (
          <Box
            sx={{ p: 1, display: 'flex', flexDirection: 'column', gap: 0.75 }}
          >
            {sample}
            {preview.place(inline, inPanel)}
            {preview.isShown && <Note>Open in the side panel.</Note>}
          </Box>
        )}
      </ChatCodeCard>
      <ChatRunConfirmDialog
        open={confirming !== null}
        code={confirming ?? ''}
        target={connectionName ? `on ${connectionName}` : undefined}
        onCancel={() => setConfirming(null)}
        onConfirm={() => {
          const statement = confirming;
          setConfirming(null);
          if (statement !== null) execute(statement);
        }}
      />
    </>
  );
};

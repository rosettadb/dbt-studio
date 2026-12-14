import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import RefreshIcon from '@mui/icons-material/Refresh';
import ViewSidebarOutlinedIcon from '@mui/icons-material/ViewSidebarOutlined';
import type {
  ChatToolCall,
  ChatToolWidget,
  ChatToolWidgetProps,
} from '../../../extensionApi/renderer';
import {
  ChatToolCode,
  ChatToolIcon,
} from '../../../extensionApi/studio/chatToolCallDisplay';
import {
  ChatCodeCard,
  ChatRunConfirmDialog,
  QueryResultTableView,
  useChatPreview,
  useOpenInIde,
  type ChatCodeCardAction,
  type QueryResultTable,
} from '../../../extensionApi/studio/chatWidgets';
import type { CellOutput } from '../../../extensionApi/studio/notebooksTypes';
import type {
  AgentCellResult,
  AgentOutput,
} from '../../../extensionApi/studio/pythonNotebooksTypes';
import {
  CHAT_CELL_RESULT_CHANNEL,
  CHAT_CELL_RUN_CHANNEL,
  type ChatCellOutcome,
  type ChatCellRunRequest,
  type ChatCellTarget,
} from '../shared/chatCell';
import { ipc } from './ipc';
import { OutputPanel } from './notebook/OutputPanel';
import { PythonCellOutputs } from './notebook/python/PythonCellOutputs';
import {
  notebookCellKindOf,
  notebookCellSourceOf,
  type NotebookCellKind,
} from './notebooksToolCalls';

/**
 * The card of a notebook cell in the full-window chat (scope `studio`),
 * under the calls of the tools that add, change, run or read a cell: the
 * source the call gave the cell, "Run cell", what the cell came back with,
 * and the way to the cell in the Notebooks screen.
 *
 * In the side panel the cell is shown as the notebook shows it: the output
 * panel of a SQL cell (pages, chart, export) and the outputs of a Python
 * cell (images, HTML, tables), read from the notebook when the card moves
 * there. The cell is the notebook's: it is changed in the notebook.
 */

const STUDIO_SCOPE = 'studio';

export const NOTEBOOKS_PATH = '/app/notebooks';

/**
 * What the Notebooks screen is asked to open when a chat sends the user
 * there (`location.state.open`): a notebook, and the cell to show in it.
 */
export interface NotebookOpenRequest {
  connectionId: string;
  notebookId: string;
  cellId?: string;
}

const CELL_TITLES: Record<NotebookCellKind, string> = {
  sql: 'SQL cell',
  python: 'Python cell',
  markdown: 'Markdown cell',
};

/** A cell that came back with something to show. */
type DoneOutcome = Extract<ChatCellOutcome, { status: 'done' }>;

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value.trim() : undefined;

/**
 * The cell of a call: the ids the call named, else the ones its result
 * reports (the notebook of the chat, the cell it added).
 */
const cellOfCall = (call: ChatToolCall): Partial<ChatCellTarget> => {
  const result = call.result as
    | { meta?: Record<string, unknown>; data?: Record<string, unknown> }
    | undefined;
  return {
    connectionId:
      text(call.args.connectionId) ?? text(result?.meta?.connectionId),
    notebookId: text(call.args.notebookId) ?? text(result?.meta?.notebookId),
    cellId: text(call.args.cellId) ?? text(result?.data?.cellId),
  };
};

/**
 * What the call itself came back with, when that is the result of a cell:
 * the outputs of a Python cell, the output of a SQL cell.
 */
const outcomeOfCall = (call: ChatToolCall): DoneOutcome | null => {
  const data = (call.result as { data?: unknown } | undefined)?.data as
    | Record<string, any>
    | undefined;
  if (!data || typeof data !== 'object') return null;
  if (Array.isArray(data.outputs)) {
    return {
      status: 'done',
      kind: 'python',
      result: data as AgentCellResult & { finished?: boolean },
    };
  }
  if (data.type === 'table' || data.type === 'error' || data.type === 'empty') {
    return { status: 'done', kind: 'sql', output: data as CellOutput };
  }
  return null;
};

const tableOfSqlOutput = (output: CellOutput): QueryResultTable | null => {
  const rows = Array.isArray(output.data) ? output.data : [];
  const columns =
    output.columns ??
    (rows[0] && typeof rows[0] === 'object' ? Object.keys(rows[0]) : []);
  if (rows.length === 0 || columns.length === 0) return null;
  return {
    columns,
    rows,
    totalRowCount: Math.max(
      output.totalRows ?? output.rowCount ?? 0,
      rows.length,
    ),
  };
};

const tableOfDataFrame = (
  output: Extract<AgentOutput, { kind: 'dataframe' }>,
): QueryResultTable | null => {
  const columns = output.columns.map((column) => column.name);
  if (columns.length === 0 || output.rows.length === 0) return null;
  return {
    columns,
    rows: output.rows.map((row) =>
      Object.fromEntries(columns.map((name, index) => [name, row[index]])),
    ),
    totalRowCount: Math.max(output.totalRows, output.rows.length),
  };
};

const preSx = {
  m: 0,
  p: 1,
  borderRadius: 1,
  bgcolor: 'background.default',
  fontSize: '0.72rem',
  whiteSpace: 'pre-wrap',
  wordBreak: 'break-word',
  overflow: 'auto',
} as const;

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

const PythonOutputView: React.FC<{
  output: AgentOutput;
  maxHeight: number | string;
}> = ({ output, maxHeight }) => {
  switch (output.kind) {
    case 'stream':
      return (
        <Box
          component="pre"
          sx={{
            ...preSx,
            maxHeight,
            color: output.name === 'stderr' ? 'warning.main' : 'text.primary',
          }}
        >
          {output.text}
          {output.truncated ? '\n…' : ''}
        </Box>
      );
    case 'error':
      return (
        <Box component="pre" sx={{ ...preSx, maxHeight, color: 'error.main' }}>
          {`${output.ename}: ${output.evalue}\n${output.traceback}`}
        </Box>
      );
    case 'dataframe': {
      const table = tableOfDataFrame(output);
      return table ? (
        <QueryResultTableView table={table} maxHeight={maxHeight} />
      ) : (
        <Note>
          An empty DataFrame ({output.totalRows} × {output.totalColumns}).
        </Note>
      );
    }
    case 'sql_without_pandas':
      return (
        <Note>
          {output.rowCount} row(s) in {output.variable}.
        </Note>
      );
    case 'image':
      return (
        <Note>An image ({output.mime}): open the notebook to see it.</Note>
      );
    default:
      return (
        <Box component="pre" sx={{ ...preSx, maxHeight }}>
          {output.text}
          {output.truncated ? '\n…' : ''}
        </Box>
      );
  }
};

/** What a cell came back with. `maxHeight` is of each table or text. */
const CellResultView: React.FC<{
  outcome: DoneOutcome;
  maxHeight?: number | string;
}> = ({ outcome, maxHeight = 280 }) => {
  if (outcome.kind === 'sql') {
    const { output } = outcome;
    if (!output) return <Note>The cell has not been run yet.</Note>;
    if (output.type === 'error') {
      return <Note error>{output.error ?? 'The cell failed.'}</Note>;
    }
    const table = tableOfSqlOutput(output);
    return table ? (
      <QueryResultTableView table={table} maxHeight={maxHeight} />
    ) : (
      <Note>No rows.</Note>
    );
  }

  const { result } = outcome;
  if (result.outputs.length === 0) {
    return (
      <Note>
        {result.status === 'never_run'
          ? 'The cell has not been run yet.'
          : 'The cell has no output.'}
      </Note>
    );
  }
  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 0.75 }}>
      {result.outputs.map((output, index) => (
        <PythonOutputView
          // The outputs of one result never change order.
          // eslint-disable-next-line react/no-array-index-key
          key={index}
          output={output}
          maxHeight={maxHeight}
        />
      ))}
      {result.omittedOutputs > 0 && (
        <Note>
          {result.omittedOutputs} more output(s): open the notebook to see them.
        </Note>
      )}
    </Box>
  );
};

/**
 * What a cell came back with, as the notebook shows it. Falls back to the
 * summary the conversation has when the notebook's own view has nothing to
 * go by (no table, no outputs read yet).
 */
const CellFullResultView: React.FC<{
  outcome: DoneOutcome;
  target?: ChatCellTarget;
  source?: string;
}> = ({ outcome, target, source }) => {
  if (
    outcome.kind === 'sql' &&
    outcome.output?.type === 'table' &&
    target &&
    source !== undefined
  ) {
    return (
      <OutputPanel
        compact
        output={outcome.output}
        connectionId={target.connectionId}
        notebookId={target.notebookId}
        cellId={target.cellId}
        sql={source}
      />
    );
  }
  if (outcome.kind === 'python' && outcome.outputs?.length) {
    return <PythonCellOutputs outputs={outcome.outputs} />;
  }
  return <CellResultView outcome={outcome} maxHeight="none" />;
};

type RunState = ChatCellOutcome | { status: 'idle' } | { status: 'running' };

const NotebookCellCard: React.FC<ChatToolWidgetProps> = ({
  call,
  conversationId,
}) => {
  const kind = notebookCellKindOf(call);
  const source = notebookCellSourceOf(call);
  const { connectionId, notebookId, cellId } = cellOfCall(call);
  const openInIde = useOpenInIde();
  const preview = useChatPreview(call.id);
  const [run, setRun] = React.useState<RunState>({ status: 'idle' });
  const [confirmSource, setConfirmSource] = React.useState<string | null>(null);
  // An answer that comes back after the card went away is dropped.
  const isMounted = React.useRef(true);
  React.useEffect(
    () => () => {
      isMounted.current = false;
    },
    [],
  );

  const target =
    connectionId && notebookId && cellId
      ? { conversationId, connectionId, notebookId, cellId }
      : undefined;

  const ask = async (work: () => Promise<ChatCellOutcome>) => {
    setRun({ status: 'running' });
    let outcome: ChatCellOutcome;
    try {
      outcome = await work();
    } catch (error) {
      outcome = {
        status: 'error',
        error: error instanceof Error ? error.message : String(error),
      };
    }
    if (!isMounted.current) return;
    if (outcome.status === 'needs-confirmation') {
      setConfirmSource(outcome.source);
      setRun({ status: 'idle' });
      return;
    }
    setRun(outcome);
  };

  const runCell = (confirmed = false) => {
    if (!target || source === undefined) return;
    const request: ChatCellRunRequest = {
      ...target,
      expectedSource: source,
      confirmed,
    };
    ask(() => ipc.invoke(CHAT_CELL_RUN_CHANNEL, request));
  };

  const readResult = () => {
    if (!target) return;
    ask(() => ipc.invoke(CHAT_CELL_RESULT_CHANNEL, target));
  };

  // In the side panel the cell shows what the notebook has for it now: the
  // call only carries the summary the assistant read. Read once when the
  // card moves there, and only while the user has run nothing themselves.
  // A notebook that cannot be read leaves what the call came back with.
  const { isShown } = preview;
  React.useEffect(() => {
    if (!isShown || !target || run.status !== 'idle') return;
    ipc
      .invoke(CHAT_CELL_RESULT_CHANNEL, target)
      .then((outcome: ChatCellOutcome) => {
        if (!isMounted.current || outcome.status !== 'done') return undefined;
        // The user may have pressed Run cell meanwhile: theirs stays.
        setRun((current) => (current.status === 'idle' ? outcome : current));
        return undefined;
      })
      .catch(() => undefined);
    // Moving into the panel is what asks; a run or another render is not.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isShown]);

  // The result on show: of the user's own run once there is one, of the
  // call until then.
  const fromCall = React.useMemo(() => outcomeOfCall(call), [call]);
  const shown: DoneOutcome | null = run.status === 'done' ? run : fromCall;
  const stillRunning =
    run.status === 'started' ||
    (shown?.kind === 'python' && shown.result.finished === false);

  // Nothing to show and nowhere to go (a conversation from before the
  // tools reported their notebook).
  if (source === undefined && !shown && !(connectionId && notebookId)) {
    return null;
  }

  const canRun = Boolean(target) && source !== undefined && kind !== 'markdown';
  const openInNotebooks =
    connectionId && notebookId
      ? () => {
          const open: NotebookOpenRequest = {
            connectionId,
            notebookId,
            cellId,
          };
          openInIde(NOTEBOOKS_PATH, { open });
        }
      : undefined;

  const actions: ChatCodeCardAction[] = [
    ...(canRun
      ? [
          {
            id: 'run-cell',
            label: 'Run cell',
            icon: <PlayArrowIcon />,
            busy: run.status === 'running',
            onClick: () => runCell(),
          },
        ]
      : []),
    ...(preview.available && (shown || target)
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
    ...(openInNotebooks
      ? [
          {
            id: 'open-in-notebooks',
            label: 'Open in Notebooks',
            icon: <OpenInNewIcon />,
            onClick: openInNotebooks,
          },
        ]
      : []),
  ];

  const title = kind ? CELL_TITLES[kind] : 'Cell';
  const hasBody =
    run.status === 'running' ||
    run.status === 'error' ||
    stillRunning ||
    preview.isShown ||
    Boolean(shown);

  // In the side panel: the cell as the notebook shows it.
  const inPanel = (
    <Box
      data-testid="notebook-chat-cell"
      sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}
    >
      <Typography variant="caption" color="text.secondary" noWrap>
        {title}
      </Typography>
      {source !== undefined && (
        <ChatToolCode
          code={source}
          language={kind ?? 'text'}
          highlight
          preSx={{
            overflowX: 'auto',
            maxHeight: 180,
            fontSize: '0.75rem',
          }}
        />
      )}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 0.75,
        }}
      >
        {canRun && (
          <Button
            size="small"
            variant="contained"
            disableElevation
            startIcon={<PlayArrowIcon />}
            disabled={run.status === 'running'}
            onClick={() => runCell()}
          >
            Run cell
          </Button>
        )}
        {target && (
          <Button size="small" startIcon={<RefreshIcon />} onClick={readResult}>
            Read the output again
          </Button>
        )}
        <Box sx={{ flex: 1 }} />
        {openInNotebooks && (
          <Button
            size="small"
            startIcon={<OpenInNewIcon />}
            onClick={openInNotebooks}
          >
            Open in Notebooks
          </Button>
        )}
      </Box>
      {run.status === 'running' && <Note>Running…</Note>}
      {run.status === 'error' && <Note error>{run.error}</Note>}
      {shown ? (
        <CellFullResultView outcome={shown} target={target} source={source} />
      ) : (
        run.status === 'idle' && <Note>The cell has no output yet.</Note>
      )}
    </Box>
  );

  return (
    <>
      <ChatCodeCard
        icon={<ChatToolIcon kind={kind ?? 'notebook'} />}
        title={title}
        code={source}
        language={kind ?? 'text'}
        actions={actions}
      >
        {hasBody && (
          <Box
            sx={{ p: 1, display: 'flex', flexDirection: 'column', gap: 0.75 }}
          >
            {run.status === 'running' && <Note>Running…</Note>}
            {run.status === 'error' && <Note error>{run.error}</Note>}
            {stillRunning && (
              <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                <Note>
                  {run.status === 'started'
                    ? 'The cell was started in the open notebook.'
                    : 'The cell is still running.'}
                </Note>
                <Button
                  size="small"
                  onClick={readResult}
                  sx={{ fontSize: '0.7rem', py: 0, minWidth: 0 }}
                >
                  Show result
                </Button>
              </Box>
            )}
            {(shown || preview.isShown) &&
              preview.place(
                shown && run.status !== 'error' && run.status !== 'running' ? (
                  <CellResultView outcome={shown} />
                ) : null,
                inPanel,
              )}
            {preview.isShown && <Note>The cell is in the side panel.</Note>}
          </Box>
        )}
      </ChatCodeCard>
      <ChatRunConfirmDialog
        open={confirmSource !== null}
        code={confirmSource ?? ''}
        onCancel={() => setConfirmSource(null)}
        onConfirm={() => {
          setConfirmSource(null);
          runCell(true);
        }}
      />
    </>
  );
};

/** The card of a cell, under the calls of the cell tools. */
export const notebookCellWidget: ChatToolWidget = {
  id: 'notebooks.cell-card',
  tools: [
    'notebooks_cell_add',
    'notebooks_cell_update',
    'notebooks_cell_run',
    'notebooks_cell_result',
  ],
  when: ({ scope }) => scope === STUDIO_SCOPE,
  Component: NotebookCellCard,
};

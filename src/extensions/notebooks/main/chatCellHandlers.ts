/**
 * A cell the user runs from a card of the chat
 *
 * The card under a call of the notebook tools has "Run cell". It runs the
 * cell where the agent's tools would: in the editor when the notebook is
 * open in the window (which owns the cells), on the stored notebook
 * otherwise. The output is the notebook's, so the chat and the notebook
 * show the same thing.
 */

import type { ExtensionMainApi } from '../../../extensionApi/main';
import { isMutationSql } from '../../../extensionApi/studioMain/sqlMutation';
import {
  CHAT_CELL_RESULT_CHANNEL,
  CHAT_CELL_RUN_CHANNEL,
  type ChatCellOutcome,
  type ChatCellRunRequest,
  type ChatCellTarget,
} from '../shared/chatCell';
import { NotebookAgentBridge } from './notebookAgentBridge';
import { notebookKindOf, type NotebookTarget } from './notebookTarget';

/** How long a run is waited for before the card is told it still runs. */
const RUN_WAIT_MS = 120_000;
/** Extra time for the round trip to the window on top of the wait. */
const BRIDGE_GRACE_MS = 15_000;

const CHANGED =
  'The cell has changed since this message. Open the notebook to run it.';

const targetOf = (request: ChatCellTarget): NotebookTarget => {
  if (!request?.connectionId || !request?.notebookId || !request?.cellId) {
    throw new Error('The notebook of this cell is not known.');
  }
  return {
    connectionId: request.connectionId,
    notebookId: request.notebookId,
  };
};

// The conversation names the window that is asked for the open notebook;
// without one every window is asked.
const conversationOf = (request: ChatCellTarget): number =>
  request.conversationId ?? 0;

const sameSource = (a: string, b: string): boolean => a.trim() === b.trim();

/** The outputs of a Python cell as the notebook holds them. */
const pythonOutputsOf = async (
  conversationId: number,
  target: NotebookTarget,
  cellId: string,
) =>
  (
    await NotebookAgentBridge.requestPythonNotebook(
      conversationId,
      target,
      'cell-outputs',
      { cellId },
    )
  ).outputs;

export async function readChatCellResult(
  request: ChatCellTarget,
): Promise<ChatCellOutcome> {
  const target = targetOf(request);
  const conversationId = conversationOf(request);
  const { cellId } = request;

  if ((await notebookKindOf(target)) === 'python') {
    const result = await NotebookAgentBridge.requestPythonNotebook(
      conversationId,
      target,
      'cell-result',
      { cellId },
    );
    return {
      status: 'done',
      kind: 'python',
      result,
      outputs: await pythonOutputsOf(conversationId, target, cellId),
    };
  }
  const { result } = await NotebookAgentBridge.requestSqlNotebook(
    conversationId,
    target,
    'cell-result',
    { cellId },
  );
  return { status: 'done', kind: 'sql', output: result };
}

export async function runChatCell(
  request: ChatCellRunRequest,
): Promise<ChatCellOutcome> {
  const target = targetOf(request);
  const conversationId = conversationOf(request);
  const { cellId, expectedSource, confirmed } = request;

  if ((await notebookKindOf(target)) === 'python') {
    const cell = await NotebookAgentBridge.requestPythonNotebook(
      conversationId,
      target,
      'cell-read',
      { cellId },
    );
    if (cell.type === 'markdown') {
      return { status: 'error', error: 'Markdown cells have nothing to run.' };
    }
    if (!sameSource(cell.source, expectedSource)) {
      return { status: 'error', error: CHANGED };
    }
    if (cell.blocked) return { status: 'error', error: cell.blocked };
    if (cell.type === 'sql' && isMutationSql(cell.source) && !confirmed) {
      return { status: 'needs-confirmation', source: cell.source };
    }
    const result = await NotebookAgentBridge.requestPythonNotebook(
      conversationId,
      target,
      'cell-run',
      {
        cellId,
        expectedSource: cell.source,
        expectedType: cell.type,
        waitMs: RUN_WAIT_MS,
      },
      RUN_WAIT_MS + BRIDGE_GRACE_MS,
    );
    if (result.blocked) return { status: 'error', error: result.blocked };
    return {
      status: 'done',
      kind: 'python',
      result,
      outputs: await pythonOutputsOf(conversationId, target, cellId),
    };
  }

  const { content } = await NotebookAgentBridge.requestSqlNotebook(
    conversationId,
    target,
    'cell-read',
    { cellId },
  );
  if (!sameSource(content ?? '', expectedSource)) {
    return { status: 'error', error: CHANGED };
  }
  if (isMutationSql(content) && !confirmed) {
    return { status: 'needs-confirmation', source: content };
  }
  const { status } = await NotebookAgentBridge.requestSqlNotebook(
    conversationId,
    target,
    'cell-run',
    { cellId },
  );
  if (status === 'triggered') return { status: 'started' };
  return readChatCellResult(request);
}

/** An error of the notebook is the card's to show, not a failed call. */
const answer = async (
  work: () => Promise<ChatCellOutcome>,
): Promise<ChatCellOutcome> => {
  try {
    return await work();
  } catch (error) {
    return {
      status: 'error',
      error: error instanceof Error ? error.message : String(error),
    };
  }
};

export function registerChatCellHandlers(api: Pick<ExtensionMainApi, 'ipc'>) {
  api.ipc.handle(CHAT_CELL_RUN_CHANNEL, (_event, request: ChatCellRunRequest) =>
    answer(() => runChatCell(request)),
  );
  api.ipc.handle(CHAT_CELL_RESULT_CHANNEL, (_event, request: ChatCellTarget) =>
    answer(() => readChatCellResult(request)),
  );
}

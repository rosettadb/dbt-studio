import { z } from 'zod';
import AgentService from '../../../extensionApi/studioMain/agentService';
import PythonNotebooksService from './pythonNotebooks.service';

/** The ids of a notebook, as far as they are known. */
export interface NotebookIds {
  connectionId?: string;
  notebookId?: string;
}

/** A notebook a tool works on. */
export interface NotebookTarget {
  connectionId: string;
  notebookId: string;
}

export type NotebookKind = 'python' | 'sql';

export const NO_NOTEBOOK =
  'No notebook is attached to this chat. Pass notebookId (and connectionId) of the notebook to work on.';
export const NO_CONNECTION =
  'The connection of the notebook is not known. Pass connectionId along with notebookId.';

/** The optional inputs every notebook tool takes to name its notebook. */
export const notebookIdInputs = {
  connectionId: z
    .string()
    .optional()
    .describe(
      'Connection the notebook belongs to. Omit to use the notebook this chat is attached to.',
    ),
  notebookId: z
    .string()
    .optional()
    .describe(
      'Notebook to work on. Omit to use the notebook this chat is attached to.',
    ),
};

const given = (value?: string): string | undefined =>
  value?.trim() || undefined;

/**
 * The notebook a tool call works on: the ids the call names, else the ones
 * its tools were built with, else what the chat has open.
 */
export function resolveNotebookIds(
  conversationId: number,
  defaults: NotebookIds = {},
  input: NotebookIds = {},
): NotebookIds {
  const context = AgentService.getAgentContext(conversationId);
  return {
    connectionId:
      given(input.connectionId) ??
      given(defaults.connectionId) ??
      given(context?.connectionId),
    notebookId:
      given(input.notebookId) ??
      given(defaults.notebookId) ??
      given(context?.notebookId),
  };
}

/** Both ids of a notebook, or an error that says which one is needed. */
export function requireNotebookTarget(ids: NotebookIds): NotebookTarget {
  if (!ids.notebookId) throw new Error(NO_NOTEBOOK);
  if (!ids.connectionId) throw new Error(NO_CONNECTION);
  return { connectionId: ids.connectionId, notebookId: ids.notebookId };
}

/** Python notebooks are <id>.ipynb; legacy SQL notebooks are <id>.json. */
export async function notebookKindOf(
  target: NotebookTarget,
): Promise<NotebookKind> {
  return (await PythonNotebooksService.notebookExists(
    target.connectionId,
    target.notebookId,
  ))
    ? 'python'
    : 'sql';
}

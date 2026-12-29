import type { AiToolset, ExtensionMainApi } from '../../../extensionApi/main';
import { createStudioNotebooksTools } from './notebooks.tools';
import { studioNotebooksGuide } from './notebooksAgent.prompts';
import { createPythonNotebookTools } from './pythonNotebook.tools';
import { createNotebookLibraryTools } from './notebookLibrary.tools';
import {
  notebookKindOf,
  resolveNotebookIds,
  type NotebookIds,
  type NotebookKind,
} from './notebookTarget';

type Tools = Record<string, any>;
type ToolInput = Record<string, any>;

const refuse = (error: string) => ({ ok: false, error });

/**
 * The answer of a cell tool, with the notebook it worked on in `meta`: a
 * call that named none worked on the notebook of the chat, and the chat
 * shows a way to that notebook under the call.
 */
const withNotebook = (result: unknown, ids: NotebookIds): unknown => {
  if (!result || typeof result !== 'object' || Array.isArray(result)) {
    return result;
  }
  if (!ids.connectionId || !ids.notebookId) return result;
  const answer = result as { meta?: Record<string, unknown> };
  return {
    ...answer,
    meta: {
      ...answer.meta,
      connectionId: ids.connectionId,
      notebookId: ids.notebookId,
    },
  };
};

// Sends an event to every window: `api.ipc.send`, bound in `activate`.
let sendToWindows: ExtensionMainApi['ipc']['send'] | undefined;

/** Lets the tools tell the windows which notebook the assistant worked on. */
export const bindNotebookWorkEvents = (api: Pick<ExtensionMainApi, 'ipc'>) => {
  sendToWindows = api.ipc.send;
};

/** The event the UI half gets after the assistant changed or ran a notebook. */
export const NOTEBOOK_AGENT_WORK_CHANNEL = 'notebooks:agent:worked';

// The tools that create a notebook, change its cells or run one.
const TOOLS_THAT_CHANGE_A_NOTEBOOK = new Set([
  'notebooks_create',
  'notebooks_cell_add',
  'notebooks_cell_update',
  'notebooks_cell_run',
]);

const textOf = (value: unknown): string | undefined =>
  typeof value === 'string' && value ? value : undefined;

/**
 * Tells the windows the notebook and cell a call that worked created,
 * changed or ran, so the Notebooks entry of the sidebar opens it there.
 * Returns the answer as it is.
 */
const reportNotebookWork = (
  toolName: string,
  input: ToolInput,
  answer: unknown,
  ids: NotebookIds,
): unknown => {
  if (!TOOLS_THAT_CHANGE_A_NOTEBOOK.has(toolName)) return answer;
  const result = answer as {
    ok?: unknown;
    data?: Record<string, unknown>;
  } | null;
  if (!result || result.ok !== true) return answer;
  // A new notebook is the one in the answer, not the one of the chat.
  const work =
    toolName === 'notebooks_create'
      ? {
          connectionId: textOf(result.data?.connectionId),
          notebookId: textOf(result.data?.notebookId),
        }
      : {
          connectionId: ids.connectionId,
          notebookId: ids.notebookId,
          cellId: textOf(input?.cellId) ?? textOf(result.data?.cellId),
        };
  if (work.connectionId && work.notebookId) {
    sendToWindows?.(NOTEBOOK_AGENT_WORK_CHANNEL, work);
  }
  return answer;
};

const SQL_NOTEBOOK = 'This is a SQL notebook';

/**
 * What a call written for one kind of notebook becomes for the other kind:
 * the input of the same tool there, or the reason it cannot be done. The
 * tools share their names; only the inputs differ (a SQL notebook has
 * `content`, a Python notebook `source` with a cell type).
 */
const forOtherKind: Record<
  NotebookKind,
  Record<string, (input: ToolInput) => ToolInput | string>
> = {
  // A tool of a Python notebook, called on a SQL notebook.
  python: {
    notebooks_cell_add: ({ cellType, source, connectionId, notebookId }) =>
      cellType === 'sql'
        ? { content: source, connectionId, notebookId }
        : `${SQL_NOTEBOOK}: it takes SQL cells only.`,
    notebooks_cell_update: ({
      cellId,
      source,
      cellType,
      connectionId,
      notebookId,
    }) => {
      if (cellType !== undefined && cellType !== 'sql') {
        return `${SQL_NOTEBOOK}: its cells stay SQL cells.`;
      }
      if (source === undefined) {
        return `${SQL_NOTEBOOK}: pass \`source\`, the only thing of a cell that can change.`;
      }
      return { cellId, content: source, connectionId, notebookId };
    },
    notebooks_cell_run: ({ cellId, connectionId, notebookId }) => ({
      cellId,
      connectionId,
      notebookId,
    }),
    notebooks_variables: () => `${SQL_NOTEBOOK}: it has no Python kernel.`,
    notebooks_packages_list: () =>
      `${SQL_NOTEBOOK}: it has no Python environment.`,
    notebooks_packages_install: () =>
      `${SQL_NOTEBOOK}: it has no Python environment.`,
  },
  // A tool of a SQL notebook, called on a Python notebook.
  sql: {
    notebooks_cell_add: ({ content, connectionId, notebookId }) => ({
      cellType: 'sql',
      source: content,
      connectionId,
      notebookId,
    }),
    notebooks_cell_update: ({ cellId, content, connectionId, notebookId }) => ({
      cellId,
      source: content,
      connectionId,
      notebookId,
    }),
  },
};

/**
 * The tools of a notebook, by tool name. `isPython` picks whose inputs the
 * model is shown: those of the notebook the chat is attached to. A call that
 * names another notebook follows that notebook: when it is of the other
 * kind, the call is handed to the same tool of that kind.
 */
export const createNotebookTools = (
  conversationId: number,
  isPython: boolean,
  defaults: NotebookIds = {},
): Tools => {
  const byKind: Record<NotebookKind, Tools> = {
    python: createPythonNotebookTools(conversationId, defaults),
    sql: createStudioNotebooksTools(conversationId, defaults),
  };
  const shown: NotebookKind = isPython ? 'python' : 'sql';
  const other: NotebookKind = isPython ? 'sql' : 'python';

  const kindOf = async (input: ToolInput): Promise<NotebookKind> => {
    const ids = resolveNotebookIds(conversationId, defaults, input ?? {});
    // Not enough to find the notebook: the tool itself says what is missing.
    if (!ids.connectionId || !ids.notebookId) return shown;
    // The notebook the tools were built for is of the kind that is shown.
    if (
      ids.connectionId === defaults.connectionId &&
      ids.notebookId === defaults.notebookId
    ) {
      return shown;
    }
    return notebookKindOf({
      connectionId: ids.connectionId,
      notebookId: ids.notebookId,
    });
  };

  const cellTools = Object.fromEntries(
    Object.entries(byKind[shown]).map(([name, shownTool]) => [
      name,
      {
        ...shownTool,
        execute: async (input: ToolInput, options: unknown) => {
          const ids = resolveNotebookIds(conversationId, defaults, input ?? {});
          if ((await kindOf(input)) === shown) {
            return reportNotebookWork(
              name,
              input,
              withNotebook(await shownTool.execute(input, options), ids),
              ids,
            );
          }
          const translate = forOtherKind[shown][name];
          const otherInput = translate ? translate(input) : input;
          if (typeof otherInput === 'string') return refuse(otherInput);
          return reportNotebookWork(
            name,
            input,
            withNotebook(
              await byKind[other][name].execute(otherInput, options),
              ids,
            ),
            ids,
          );
        },
      },
    ]),
  );

  // Listing and creating notebooks is the same for both kinds.
  const libraryTools: Tools = createNotebookLibraryTools(
    conversationId,
    defaults,
  );
  const createTool = libraryTools.notebooks_create;

  return {
    ...libraryTools,
    notebooks_create: {
      ...createTool,
      execute: async (input: ToolInput, options: unknown) =>
        reportNotebookWork(
          'notebooks_create',
          input,
          await createTool.execute(input, options),
          {},
        ),
    },
    ...cellTools,
  };
};

/** The tools that work on notebooks and on the cells of one. */
export const notebookToolset: AiToolset = {
  id: 'notebooks.cells',
  title: 'Notebooks',
  description:
    'Work on SQL and Python notebooks: list them, create a Python notebook, read, add, change and run cells, read their results, inspect variables and packages.',
  tools: [
    {
      name: 'notebooks_list',
      description:
        'List the notebooks of a connection, or of every connection, with their ids',
      readOnly: true,
    },
    {
      name: 'notebooks_create',
      description: 'Create a new, empty Python notebook on a connection',
      readOnly: false,
    },
    {
      name: 'notebooks_get_state',
      description:
        'List the cells in the open notebook with their type, status and output',
      readOnly: true,
    },
    {
      name: 'notebooks_cell_read',
      description: 'Read the source of a Python, SQL or Markdown cell',
      readOnly: true,
    },
    {
      name: 'notebooks_cell_result',
      description: "Read a cell's status and outputs",
      readOnly: true,
    },
    {
      name: 'notebooks_variables',
      description:
        'Inspect DataFrames and other variables in the Python kernel',
      readOnly: true,
    },
    {
      name: 'notebooks_packages_list',
      description: "List the packages in a Python notebook's environment",
      readOnly: true,
    },
    {
      name: 'notebooks_cell_add',
      description: 'Add a Python, SQL or Markdown cell to the notebook',
      readOnly: false,
    },
    {
      name: 'notebooks_cell_update',
      description: "Change a cell's source, type or SQL result variable",
      readOnly: false,
    },
    {
      name: 'notebooks_cell_run',
      description:
        'Run a cell. Python, shell commands and SQL that changes data ask first, unless the user allowed them for the chat or switched Autopilot on',
      readOnly: false,
    },
    {
      name: 'notebooks_packages_install',
      description:
        "pip install packages into a Python notebook's environment (asks first, unless the user allowed installs for the chat or switched Autopilot on)",
      readOnly: false,
    },
  ],
  // The inputs shown are those of the notebook the run is about. With no
  // notebook to go by they are the Python ones, which cover every tool; a
  // call on a SQL notebook is handed over when it is made.
  createTools: async ({ conversationId, connectionId, notebookId }) =>
    createNotebookTools(
      conversationId,
      !connectionId ||
        !notebookId ||
        (await notebookKindOf({ connectionId, notebookId })) === 'python',
      { connectionId, notebookId },
    ),
  // For the Studio agent, which has no Notebooks prompt of its own.
  guide: () => studioNotebooksGuide,
};

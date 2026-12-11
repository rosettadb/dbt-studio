/**
 * Notebook library agent tools
 *
 * What the agent does with notebooks as a whole, where the cell tools work
 * inside one: list the notebooks of a connection (or of every connection)
 * and create a new Python notebook. Dependencies are injected
 * (`createNotebookLibraryToolDeps` builds the real ones) so tests pass
 * fakes.
 */

import { tool } from 'ai';
import { z } from 'zod';
import AgentService from '../../../extensionApi/studioMain/agentService';
import ConnectorsService from '../../../extensionApi/studioMain/connectorsService';
import DuckLakeService from '../../../extensionApi/studioMain/duckLakeService';
import { broadcastToRenderers } from '../../../extensionApi/studioMain/rendererBroadcast';
import PythonRuntimesService from '../../../extensionApi/studioMain/pythonRuntimesService';
import { RECOMMENDED_PYTHON_VERSION } from '../../../extensionApi/studioMain/settingsService';
import type { CreatePythonNotebookInput } from '../../../extensionApi/studioMain/pythonNotebooksTypes';
import { NotebooksService } from './notebooks.service';
import PythonNotebooksService from './pythonNotebooks.service';
import type { NotebookIds } from './notebookTarget';

/** Tells the windows that the Python notebooks of a connection changed. */
export const PYTHON_NOTEBOOK_LIST_CHANGED_CHANNEL =
  'pythonNotebooks:list:changed';

const MAX_NAME_CHARS = 120;

/** A connection notebooks can belong to. */
export interface NotebookConnection {
  id: string;
  name: string;
  type: string;
}

/** A notebook as the list shows it. */
export interface ListedNotebook {
  id: string;
  name: string;
  description?: string;
  /** `python` (.ipynb) or `sql` (an older SQL-only notebook). */
  kind: 'python' | 'sql';
  cellCount: number;
  updatedAt: string;
}

export interface NotebookLibraryToolDeps {
  /** The connection of the chat or of the notebook it has open, if any. */
  defaultConnectionId(): string | undefined;
  /** Every database connection and DuckLake instance of Studio. */
  listConnections(): Promise<NotebookConnection[]>;
  /** The notebooks of one connection, both kinds, newest change first. */
  listNotebooks(connectionId: string): Promise<ListedNotebook[]>;
  /** The Python versions a notebook environment can be built on. */
  pythonVersions(): Promise<string[]>;
  /** Creates a Python notebook; its environment is built in the background. */
  create(
    connectionId: string,
    input: CreatePythonNotebookInput,
  ): Promise<{ id: string; name: string; pythonVersion: string }>;
  /** Called after a notebook was created on a connection. */
  changed(connectionId: string): void;
}

export function createNotebookLibraryToolDeps(
  conversationId: number,
  defaults: NotebookIds = {},
): NotebookLibraryToolDeps {
  return {
    defaultConnectionId: () =>
      defaults.connectionId?.trim() ||
      AgentService.getAgentContext(conversationId)?.connectionId?.trim() ||
      undefined,

    listConnections: async () => {
      const [connections, instances] = await Promise.all([
        ConnectorsService.loadConnections(true),
        DuckLakeService.listInstances(),
      ]);
      return [
        ...connections.map((row) => ({
          id: row.id,
          name: row.connection.name,
          type: row.connection.type,
        })),
        ...instances.map((instance) => ({
          id: `ducklake-${instance.id}`,
          name: instance.name,
          type: 'ducklake',
        })),
      ];
    },

    listNotebooks: async (connectionId) => {
      const [python, sql] = await Promise.all([
        PythonNotebooksService.listNotebooks(connectionId),
        NotebooksService.listNotebooks(connectionId),
      ]);
      const listed: ListedNotebook[] = [
        ...python.map((notebook) => ({
          id: notebook.id,
          name: notebook.name,
          description: notebook.description,
          kind: 'python' as const,
          cellCount: notebook.cells.length,
          updatedAt: notebook.updatedAt,
        })),
        ...sql.map((notebook) => ({
          id: notebook.id,
          name: notebook.name,
          description: notebook.description,
          kind: 'sql' as const,
          cellCount: notebook.cells?.length ?? 0,
          updatedAt: notebook.updatedAt,
        })),
      ];
      return listed.sort(
        (a, b) =>
          new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime(),
      );
    },

    pythonVersions: async () =>
      (await PythonRuntimesService.listRuntimes()).map(
        (runtime) => runtime.version,
      ),

    create: async (connectionId, input) => {
      const notebook = await PythonNotebooksService.createNotebook(
        connectionId,
        input,
      );
      return {
        id: notebook.id,
        name: notebook.name,
        pythonVersion: notebook.runtime.pythonVersion,
      };
    },

    changed: (connectionId) => {
      try {
        broadcastToRenderers(PYTHON_NOTEBOOK_LIST_CHANGED_CHANNEL, {
          connectionId,
        });
      } catch {
        // No window is open; the list is read again when one opens it.
      }
    },
  };
}

const toolMs = (startedAt: number) => ({ toolMs: Date.now() - startedAt });

const failure = (error: unknown, fallback: string, startedAt: number) => ({
  ok: false as const,
  error: error instanceof Error && error.message ? error.message : fallback,
  meta: toolMs(startedAt),
});

const NO_CONNECTION_FOR_CREATE =
  'A notebook belongs to a connection. Pass connectionId: studio_connections_list shows the ids (notebooks_list shows them too).';

export function createNotebookLibraryTools(
  conversationId: number,
  defaults: NotebookIds = {},
  deps: NotebookLibraryToolDeps = createNotebookLibraryToolDeps(
    conversationId,
    defaults,
  ),
): Record<string, any> {
  /** The connection with this id, or an error that says there is none. */
  const requireConnection = async (
    connectionId: string,
  ): Promise<NotebookConnection> => {
    const connection = (await deps.listConnections()).find(
      (candidate) => candidate.id === connectionId,
    );
    if (!connection) {
      throw new Error(
        `There is no connection with the id "${connectionId}". notebooks_list without a connectionId shows the connections and their ids.`,
      );
    }
    return connection;
  };

  return {
    notebooks_list: tool({
      description:
        'List notebooks with their id, name, kind (python or sql), number of cells and last change. With a connectionId: the notebooks of that connection. Without one: those of the connection this chat is attached to, or, when it has none, of every connection. Use the ids with the other notebooks_ tools.',
      inputSchema: z.object({
        connectionId: z
          .string()
          .optional()
          .describe(
            'The connection whose notebooks to list. Omit for the connection of this chat, or for every connection when the chat has none.',
          ),
        allConnections: z
          .boolean()
          .optional()
          .describe(
            'True to list the notebooks of every connection, also when this chat is attached to one.',
          ),
      }),
      execute: async ({ connectionId, allConnections }) => {
        const startedAt = Date.now();
        try {
          const asked = connectionId?.trim() || undefined;
          const only = allConnections
            ? asked
            : (asked ?? deps.defaultConnectionId());
          const connections = only
            ? [await requireConnection(only)]
            : await deps.listConnections();

          const groups = await Promise.all(
            connections.map(async (connection) => ({
              connectionId: connection.id,
              connectionName: connection.name,
              connectionType: connection.type,
              notebooks: await deps.listNotebooks(connection.id),
            })),
          );
          return {
            ok: true as const,
            data: {
              connections: groups,
              total: groups.reduce(
                (count, group) => count + group.notebooks.length,
                0,
              ),
            },
            meta: toolMs(startedAt),
          };
        } catch (error) {
          return failure(error, 'Failed to list the notebooks', startedAt);
        }
      },
    }),

    notebooks_create: tool({
      description:
        'Create a new, empty Python notebook on a connection. It starts with one empty code cell; its Python environment is built in the background, so the first run may have to wait for it. Returns the notebookId to use with the other notebooks_ tools. Ask the user for a name when they did not give one.',
      inputSchema: z.object({
        name: z.string().describe('The name of the notebook'),
        connectionId: z
          .string()
          .optional()
          .describe(
            'The connection the notebook belongs to; its SQL cells run there. Omit to use the connection this chat is attached to.',
          ),
        description: z
          .string()
          .optional()
          .describe('What the notebook is for, in a sentence'),
        pythonVersion: z
          .string()
          .optional()
          .describe(
            `The Python version of its environment, like 3.12. Omit for the recommended one (${RECOMMENDED_PYTHON_VERSION}).`,
          ),
      }),
      execute: async ({
        name: rawName,
        connectionId,
        description,
        pythonVersion,
      }) => {
        const startedAt = Date.now();
        try {
          const name = rawName.trim();
          if (!name) throw new Error('A notebook needs a name.');
          if (name.length > MAX_NAME_CHARS) {
            throw new Error(
              `A notebook name has at most ${MAX_NAME_CHARS} characters.`,
            );
          }
          const target = connectionId?.trim() || deps.defaultConnectionId();
          if (!target) throw new Error(NO_CONNECTION_FOR_CREATE);
          const connection = await requireConnection(target);

          // `3.12` means the 3.12 Studio offers (`3.12.10`).
          const askedVersion = pythonVersion?.trim();
          let version = RECOMMENDED_PYTHON_VERSION;
          if (askedVersion) {
            const offered = await deps.pythonVersions();
            const match = offered.find(
              (candidate) =>
                candidate === askedVersion ||
                candidate.startsWith(`${askedVersion}.`),
            );
            if (!match) {
              throw new Error(
                `Python ${askedVersion} is not offered for notebooks. The versions are: ${offered.join(', ')}.`,
              );
            }
            version = match;
          }

          const existing = await deps.listNotebooks(connection.id);
          if (
            existing.some(
              (notebook) => notebook.name.toLowerCase() === name.toLowerCase(),
            )
          ) {
            throw new Error(
              `The connection "${connection.name}" already has a notebook named "${name}". Choose another name, or work on that notebook (notebooks_list shows its id).`,
            );
          }

          const notebook = await deps.create(connection.id, {
            name,
            description: description?.trim() || undefined,
            pythonVersion: version,
          });
          deps.changed(connection.id);
          return {
            ok: true as const,
            data: {
              notebookId: notebook.id,
              name: notebook.name,
              kind: 'python' as const,
              connectionId: connection.id,
              connectionName: connection.name,
              pythonVersion: notebook.pythonVersion,
            },
            message: `Created the Python notebook "${notebook.name}" on the connection "${connection.name}". Pass its notebookId and connectionId to the other notebooks_ tools to work on it. Its environment is being built in the background.`,
            meta: toolMs(startedAt),
          };
        } catch (error) {
          return failure(error, 'Failed to create the notebook', startedAt);
        }
      },
    }),
  };
}

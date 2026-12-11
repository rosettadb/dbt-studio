import type {
  ExtensionMainApi,
  ExtensionMainModule,
} from '../../../extensionApi/main';
import { SavedQueriesService } from './savedQueries.service';
import { createSqlAgent } from './sqlAgent';
import { bindDbtTools } from './dbtTools';
import { sqlEditorToolset } from './sqlToolset';
import { bindSqlEditorBridge } from './sqlEditorBridge';

/**
 * Main-process half of the SQL Editor extension: the saved queries of each
 * connection, the AI agent of the SQL Editor screen, and the agents' way to
 * the editor that is open in a window. Running queries is Studio's
 * connections layer.
 */

const activate = (api: ExtensionMainApi): void => {
  // The dbt tools of a linked dbt project come from the dbt extension.
  bindDbtTools(api);
  // The open editor of a window, for this extension's tools and for
  // Studio's query tools (which show and run their SQL in it).
  bindSqlEditorBridge(api);

  // The assistant of the SQL Editor screen, and its tools for the open
  // editor (which Studio's other agents can be given too).
  api.ai.tools.add(sqlEditorToolset);
  api.ai.agents.add('sql', (base, context) =>
    createSqlAgent(base, {
      connectionMeta: context.connectionMeta,
      enabledTools: context.enabledTools,
      skills: context.skills,
      conversationId: context.conversationId,
      toolMode: context.toolMode,
    }),
  );

  api.ipc.handle('savedQueries:list', async (_event, connectionId: string) => {
    return SavedQueriesService.list(connectionId);
  });

  api.ipc.handle(
    'savedQueries:create',
    async (
      _event,
      {
        connectionId,
        name,
        query,
      }: {
        connectionId: string;
        name: string;
        query: string;
      },
    ) => {
      return SavedQueriesService.create(connectionId, name, query);
    },
  );

  api.ipc.handle(
    'savedQueries:update',
    async (
      _event,
      {
        connectionId,
        queryId,
        updates,
      }: {
        connectionId: string;
        queryId: string;
        updates: { name?: string; query?: string };
      },
    ) => {
      return SavedQueriesService.update(connectionId, queryId, updates);
    },
  );

  api.ipc.handle(
    'savedQueries:delete',
    async (
      _event,
      { connectionId, queryId }: { connectionId: string; queryId: string },
    ) => {
      return SavedQueriesService.delete(connectionId, queryId);
    },
  );
};

export const sqlMain: ExtensionMainModule = { activate };

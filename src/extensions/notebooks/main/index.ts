import type {
  ExtensionMainApi,
  ExtensionMainModule,
} from '../../../extensionApi/main';
import { toDisposable } from '../../../extensionApi/shared';
import { setNotebookLister } from '../../../extensionApi/studioMain/notebookCatalog';
import NotebookKernelService from './notebookKernel.service';
import { NotebooksService } from './notebooks.service';
import { registerNotebooksHandlers } from './notebooksHandlers';
import { registerPythonNotebooksHandlers } from './pythonNotebooksHandlers';
import { registerChatCellHandlers } from './chatCellHandlers';
import { createNotebooksAgent } from './notebooksAgent';
import { describeInspectedNotebook } from './notebookEmptyAnswer';
import { bindNotebookBridge } from './notebookAgentBridge';
import { bindDbtTools } from './dbtTools';
import { bindNotebookWorkEvents, notebookToolset } from './notebooksToolset';

/**
 * Main-process half of the Notebooks extension: SQL notebooks, Python
 * notebooks with their environments and kernels, the managed Python
 * interpreters they run on, and the AI agent of the Notebooks screen.
 */
const activate = (api: ExtensionMainApi): void => {
  // The dbt tools of a linked dbt project come from the dbt extension.
  bindDbtTools(api);
  // The agent reaches a notebook that is open in a window through
  // `api.bridge`.
  bindNotebookBridge(api);
  // The tools tell the windows which notebook the assistant worked on.
  bindNotebookWorkEvents(api);

  registerNotebooksHandlers(api);
  registerPythonNotebooksHandlers(api);
  // "Run cell" on a card of the chat.
  registerChatCellHandlers(api);

  // The assistant of the Notebooks screen, and its tools for the cells of a
  // notebook (which Studio's other agents can be given too).
  api.ai.tools.add(notebookToolset);
  api.ai.agents.add(
    'notebooks',
    (base, context) =>
      createNotebooksAgent(base, {
        connectionMeta: context.connectionMeta,
        notebookId: context.notebookId,
        connectionId: context.connectionId,
        enabledTools: context.enabledTools,
        disabledTools: context.disabledTools,
        skills: context.skills,
        conversationId: context.conversationId,
        toolMode: context.toolMode,
      }),
    { emptyAnswerFallback: describeInspectedNotebook },
  );

  // A connection's notebooks are archived before it is deleted. If that
  // fails the deletion stops, so no notebook is left without a connection.
  api.connections.onWillDelete((connectionId) =>
    NotebooksService.archiveConnectionNotebooks(connectionId),
  );

  // Studio's second brain reports on the notebooks of a connection.
  api.subscriptions.push(
    toDisposable(
      setNotebookLister((connectionId) =>
        NotebooksService.listNotebooks(connectionId),
      ),
    ),
  );
};

// When Studio quits (or the extension is switched off) no kernel is left
// running.
const deactivate = async (): Promise<void> => {
  await NotebookKernelService.shutdownAll().catch(() => undefined);
};

export const notebooksMain: ExtensionMainModule = { activate, deactivate };

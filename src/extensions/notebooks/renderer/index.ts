import type {
  ExtensionRendererApi,
  ExtensionRendererModule,
} from '../../../extensionApi/renderer';
import NotebooksScreen from './NotebooksScreen';
import { listenToNotebookAgentWork } from './agentNotebookWork';
import {
  notebooksDashboardCard,
  notebooksNavigationItem,
} from './contributions';
import { ipc } from './ipc';
import { bindSqlNotebookBridge } from './notebookBridge.service';
import { notebooksChatScope } from './notebooksChat';
import { notebookToolCalls } from './notebooksToolCalls';
import { notebookCellWidget } from './notebookCellWidget';
import { bindPythonNotebookBridge } from './pythonNotebookBridge.service';
import { notePythonNotebookListChanged } from './pythonNotebooks.controller';
import { pythonNotebooksService } from './pythonNotebooks.service';

/**
 * UI half of the Notebooks extension: the Notebooks screen with its sidebar
 * entry and Home card.
 */
const activate = (api: ExtensionRendererApi): void => {
  // The extension's own code reaches the main process through `api.ipc`.
  ipc.bind(api.ipc);

  api.navigation.addItem(notebooksNavigationItem);

  api.screens.add({
    id: 'notebooks',
    paths: ['notebooks'],
    Component: NotebooksScreen,
    assistant: true,
  });

  api.dashboard.addCard(notebooksDashboardCard);

  // The assistant of the screen: its badge, when it can be used and its
  // empty text.
  api.ai.chat.addScope(notebooksChatScope);
  // How the chat shows the calls of the notebook tools.
  notebookToolCalls.forEach((renderer) =>
    api.ai.chat.renderers.addToolCall({
      ...renderer,
      navigationItemId: notebooksNavigationItem.id,
    }),
  );
  // In the full-window chat a cell is a card under its call: its source,
  // "Run cell", its output, and the way to it in the Notebooks screen.
  api.ai.chat.widgets.add(notebookCellWidget);

  // What the agent asks the notebooks that are open in this window: one
  // `api.bridge` operation for SQL notebooks and one for Python notebooks.
  bindSqlNotebookBridge(api);
  bindPythonNotebookBridge(api);

  // A notebook the AI assistant created shows up in the notebook list
  // (`api.ipc` removes the listener when the extension is switched off).
  pythonNotebooksService.onListChanged(notePythonNotebookListChanged);
  // A notebook the AI assistant created or worked on is where the sidebar
  // entry opens next, until the user opened it.
  listenToNotebookAgentWork();
};

export const notebooksRenderer: ExtensionRendererModule = { activate };

import type {
  ExtensionRendererApi,
  ExtensionRendererModule,
} from '../../../extensionApi/renderer';
import NotebooksScreen from './NotebooksScreen';
import {
  notebooksDashboardCard,
  notebooksNavigationItem,
} from './contributions';
import { ipc } from './ipc';
import { bindSqlNotebookBridge } from './notebookBridge.service';
import { notebooksChatScope } from './notebooksChat';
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

  // What the agent asks the notebooks that are open in this window: one
  // `api.bridge` operation for SQL notebooks and one for Python notebooks.
  bindSqlNotebookBridge(api);
  bindPythonNotebookBridge(api);

  // A notebook the AI assistant created shows up in the notebook list
  // (`api.ipc` removes the listener when the extension is switched off).
  pythonNotebooksService.onListChanged(notePythonNotebookListChanged);
};

export const notebooksRenderer: ExtensionRendererModule = { activate };

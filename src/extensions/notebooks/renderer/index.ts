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
};

export const notebooksRenderer: ExtensionRendererModule = { activate };

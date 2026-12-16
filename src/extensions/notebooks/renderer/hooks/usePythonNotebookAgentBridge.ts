/**
 * Python notebook agent bridge of the open editor
 *
 * While a PythonNotebookEditor is mounted, the Notebooks agent's ops
 * (`shared/pythonNotebookAgentOps`) work on it through the editor's port.
 */

import { useEffect, useRef } from 'react';
import { registerPythonNotebookBridge } from '../pythonNotebookBridge.service';
import {
  createAgentOps,
  type PythonNotebookEditorPort,
} from '../../shared/pythonNotebookAgentOps';

/**
 * Answer the Notebooks agent for `notebookId` while the editor is mounted.
 * The port is read on every request, so editor re-renders don't re-subscribe.
 */
export function usePythonNotebookAgentBridge(
  notebookId: string,
  port: PythonNotebookEditorPort,
): void {
  const portRef = useRef(port);
  portRef.current = port;
  useEffect(
    () =>
      registerPythonNotebookBridge(
        notebookId,
        createAgentOps(notebookId, () => portRef.current),
      ),
    [notebookId],
  );
}

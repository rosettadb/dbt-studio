import { useEffect, useRef } from 'react';
import {
  NotebookBridgeHandlers,
  registerNotebookBridge,
} from '../notebookBridge.service';

/**
 * Makes the SQL notebook of a mounted editor reachable for the AI agent.
 * The handlers are read on every request, so a re-render of the editor does
 * not take the notebook out and put it back.
 */
export const useNotebookBridge = (
  notebookId: string,
  handlers: NotebookBridgeHandlers,
  enabled: boolean = true,
) => {
  const handlersRef = useRef(handlers);
  handlersRef.current = handlers;

  useEffect(() => {
    if (!enabled || !notebookId) return undefined;
    return registerNotebookBridge(notebookId, {
      getNotebookState: () => handlersRef.current.getNotebookState(),
      getCellContent: (cellId) => handlersRef.current.getCellContent(cellId),
      addCell: (content) => handlersRef.current.addCell(content),
      setCellContent: (cellId, content) =>
        handlersRef.current.setCellContent(cellId, content),
      runCell: (cellId) => handlersRef.current.runCell(cellId),
      getCellResult: (cellId) => handlersRef.current.getCellResult(cellId),
    });
  }, [notebookId, enabled]);
};

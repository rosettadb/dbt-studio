import { useSyncExternalStore } from 'react';
import { ipc } from './ipc';
import type { NotebookOpenRequest } from './notebookCellWidget';

/**
 * The last notebook the AI assistant created, changed or ran a cell of, that
 * the user has not opened since. While there is one, the Notebooks entry of
 * the sidebar opens that notebook at that cell.
 */
let lastWork: NotebookOpenRequest | null = null;
const listeners = new Set<() => void>();
const tellListeners = () => listeners.forEach((listener) => listener());

const rememberNotebookAgentWork = (payload: unknown): void => {
  const work = payload as Partial<NotebookOpenRequest> | undefined;
  if (!work?.connectionId || !work.notebookId) return;
  lastWork = {
    connectionId: work.connectionId,
    notebookId: work.notebookId,
    cellId: work.cellId || undefined,
  };
  tellListeners();
};

/**
 * Listens to the main half: `notebooks:agent:worked` comes after the
 * assistant created, changed or ran a notebook. Returns the function that
 * stops listening (`api.ipc` also removes it when the extension is
 * switched off).
 */
export const listenToNotebookAgentWork = (): (() => void) =>
  ipc.on('notebooks:agent:worked', (...args: unknown[]) =>
    rememberNotebookAgentWork(args[0]),
  );

/** The notebook is open: the sidebar opens the Notebooks screen as usual. */
export const forgetNotebookAgentWork = (notebookId: string): void => {
  if (lastWork?.notebookId !== notebookId) return;
  lastWork = null;
  tellListeners();
};

const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
};
const getLastWork = () => lastWork;

/** The notebook the assistant last worked on and the user has not opened. */
export const useNotebookAgentWork = (): NotebookOpenRequest | null =>
  useSyncExternalStore(subscribe, getLastWork);

/** The query of `/app/notebooks?connection=…&notebook=…&cell=…`. */
export const openRequestToSearch = (open: NotebookOpenRequest): string =>
  new URLSearchParams({
    connection: open.connectionId,
    notebook: open.notebookId,
    ...(open.cellId ? { cell: open.cellId } : {}),
  }).toString();

/** The notebook a `/app/notebooks?connection=…&notebook=…` address opens. */
export const openRequestFromSearch = (
  search: string,
): NotebookOpenRequest | undefined => {
  const params = new URLSearchParams(search);
  const connectionId = params.get('connection');
  const notebookId = params.get('notebook');
  if (!connectionId || !notebookId) return undefined;
  return {
    connectionId,
    notebookId,
    cellId: params.get('cell') || undefined,
  };
};

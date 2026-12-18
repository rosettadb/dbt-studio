import { useSyncExternalStore } from 'react';
import { ipc } from './ipc';
import type { AnalyticsOpenRequest } from './analyticsChatWidget';

/**
 * The last Analytics page the AI assistant created, changed or ran, that the
 * user has not opened since. While there is one, the Analytics entry of the
 * sidebar opens that page on its connection.
 */
let lastWork: AnalyticsOpenRequest | null = null;
const listeners = new Set<() => void>();
const tellListeners = () => listeners.forEach((listener) => listener());

const rememberAnalyticsAgentWork = (payload: unknown): void => {
  const work = payload as Partial<AnalyticsOpenRequest> | undefined;
  if (!work?.connectionId || !work.pageId) return;
  lastWork = { connectionId: work.connectionId, pageId: work.pageId };
  tellListeners();
};

/**
 * Listens to the main half: `analytics:agent:worked` comes after the
 * assistant created, changed or ran a page. Returns the function that stops
 * listening (`api.ipc` also removes it when the extension is switched off).
 */
export const listenToAnalyticsAgentWork = (): (() => void) =>
  ipc.on('analytics:agent:worked', (...args: unknown[]) =>
    rememberAnalyticsAgentWork(args[0]),
  );

/** The page is open: the sidebar opens the Analytics screen as usual. */
export const forgetAnalyticsAgentWork = (open: AnalyticsOpenRequest): void => {
  // Example pages have the same id on every connection.
  if (
    lastWork?.pageId !== open.pageId ||
    lastWork.connectionId !== open.connectionId
  ) {
    return;
  }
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

/** The page the assistant last worked on and the user has not opened. */
export const useAnalyticsAgentWork = (): AnalyticsOpenRequest | null =>
  useSyncExternalStore(subscribe, getLastWork);

/** The query of `/app/analytics?connection=…&page=…`. */
export const openRequestToSearch = (open: AnalyticsOpenRequest): string =>
  new URLSearchParams({
    connection: open.connectionId,
    page: open.pageId,
  }).toString();

/** The page a `/app/analytics?connection=…&page=…` address opens. */
export const openRequestFromSearch = (
  search: string,
): AnalyticsOpenRequest | undefined => {
  const params = new URLSearchParams(search);
  const connectionId = params.get('connection');
  const pageId = params.get('page');
  if (!connectionId || !pageId) return undefined;
  return { connectionId, pageId };
};

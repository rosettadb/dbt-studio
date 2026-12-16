/**
 * The Analytics pages that are open in this window, for the AI agent.
 *
 * The main half of the extension asks for an open page over `api.bridge`
 * (one operation, `page`). An editor that is mounted registers its page here;
 * a request for a page that is not open is answered at once with
 * `open: false`, and the main half then works on the stored page.
 */
import type { ExtensionRendererApi } from '../../../extensionApi/renderer';
import {
  ANALYTICS_PAGE_OPERATION,
  type AnalyticsPageAnswer,
  type AnalyticsPageRequest,
  type AnalyticsPageResultsSummary,
} from '../shared/pageBridge';

export type {
  AnalyticsQueryResultSummary,
  AnalyticsPageResultsSummary as AnalyticsEditorResultsSummary,
} from '../shared/pageBridge';

export interface AnalyticsEditorBridgeHandlers {
  getContent: () => string;
  setContent: (markdownContent: string) => Promise<void> | void;
  runQueries: () => Promise<void>;
  getResults: () => AnalyticsPageResultsSummary;
}

interface OpenPage {
  connectionId: string;
  handlers: AnalyticsEditorBridgeHandlers;
}

// The mounted editors, by the id of their page.
const openPages = new Map<string, OpenPage>();

/**
 * Makes the page of a mounted editor reachable for the agent, until the
 * returned function is called.
 */
export const registerAnalyticsEditorBridge = (
  page: { connectionId: string; pageId: string },
  handlers: AnalyticsEditorBridgeHandlers,
): (() => void) => {
  const entry: OpenPage = { connectionId: page.connectionId, handlers };
  openPages.set(page.pageId, entry);
  return () => {
    if (openPages.get(page.pageId) === entry) openPages.delete(page.pageId);
  };
};

/**
 * Answers a request of the main half. An error of the editor (a read-only
 * example that is written to) is thrown, and fails the request with its text.
 */
export const answerAnalyticsPageRequest = async (
  request: AnalyticsPageRequest,
): Promise<AnalyticsPageAnswer> => {
  const page = openPages.get(request?.pageId);
  if (!page || page.connectionId !== request.connectionId) {
    return { open: false };
  }
  const { handlers } = page;

  switch (request.op) {
    case 'read':
      return {
        open: true,
        data: { markdownContent: handlers.getContent() },
      };
    case 'write':
      await handlers.setContent(request.args?.markdownContent ?? '');
      return { open: true, data: { applied: true } };
    case 'run':
      await handlers.runQueries();
      return { open: true, data: {} };
    case 'results':
      return { open: true, data: handlers.getResults() };
    default:
      throw new Error(`Unknown Analytics page request: ${String(request.op)}`);
  }
};

/** Called once in `activate`. */
export const bindAnalyticsPageBridge = (api: ExtensionRendererApi): void => {
  api.bridge.handle(ANALYTICS_PAGE_OPERATION, answerAnalyticsPageRequest);
};

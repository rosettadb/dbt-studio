import type { ExtensionMainApi } from '../../../extensionApi/main';
import AgentService from '../../../extensionApi/studioMain/agentService';
import {
  ANALYTICS_PAGE_OPERATION,
  type AnalyticsPageAnswer,
  type AnalyticsPageOp,
  type AnalyticsPageRequest,
} from '../shared/pageBridge';

/** Sent to the windows after the agent changed a stored page. */
export const ANALYTICS_PAGES_CHANGED_CHANNEL = 'analyticsPages:changed';

/**
 * How long `run` waits for the queries of an open page. The page runs them
 * one after the other and answers when the last one is done, so this is much
 * longer than the 15 s a bridge request gets by default.
 */
export const ANALYTICS_RUN_TIMEOUT_MS = 120_000;
// The host gives up a little later, so the text below is what the agent gets.
const HOST_TIMEOUT_MARGIN_MS = 5_000;

let api: Pick<ExtensionMainApi, 'bridge' | 'ipc'> | null = null;

/** Called once in `activate`. */
export const bindAnalyticsBridge = (
  mainApi: Pick<ExtensionMainApi, 'bridge' | 'ipc'>,
): void => {
  api = mainApi;
};

/**
 * The AI agent's way to an Analytics page that is open in the window of its
 * chat: asks the Analytics editor over `api.bridge`. The window answers
 * `open: false` at once when the page is not open there; the page tools then
 * work on the stored page. An error of the editor is thrown with its text.
 */
export const askOpenAnalyticsPage = async <T>(
  conversationId: number,
  page: { connectionId: string; pageId: string },
  op: AnalyticsPageOp,
  args?: AnalyticsPageRequest['args'],
): Promise<AnalyticsPageAnswer<T>> => {
  if (!api) {
    throw new Error('The Analytics extension is not running');
  }
  const request: AnalyticsPageRequest = { ...page, op, ...(args && { args }) };
  // The window the chat is in; every window when the chat is not known.
  const target = AgentService.getAgentContext(conversationId)?.event.sender;

  if (op !== 'run') {
    return api.bridge.request<AnalyticsPageAnswer<T>>(
      ANALYTICS_PAGE_OPERATION,
      request,
      { target },
    );
  }

  let timer: ReturnType<typeof setTimeout> | undefined;
  const stillRunning = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(
      () =>
        reject(
          new Error(
            `The queries of the page are still running after ${
              ANALYTICS_RUN_TIMEOUT_MS / 1000
            } s. Read their state with analytics_active_page_get_results.`,
          ),
        ),
      ANALYTICS_RUN_TIMEOUT_MS,
    );
  });
  const answer = api.bridge.request<AnalyticsPageAnswer<T>>(
    ANALYTICS_PAGE_OPERATION,
    request,
    { target, timeoutMs: ANALYTICS_RUN_TIMEOUT_MS + HOST_TIMEOUT_MARGIN_MS },
  );
  // Whichever loses the race still settles: nobody is left to hear it.
  answer.catch(() => undefined);
  try {
    return await Promise.race([answer, stillRunning]);
  } finally {
    if (timer) clearTimeout(timer);
  }
};

/**
 * Tells the windows that a stored page changed, so the page list they hold
 * is read again before the page is opened.
 */
export const notifyAnalyticsPagesChanged = (
  connectionId: string,
  pageId: string,
): void => {
  api?.ipc.send(ANALYTICS_PAGES_CHANGED_CHANNEL, { connectionId, pageId });
};

/** Sent to the windows after the agent created, changed or ran a page. */
export const ANALYTICS_AGENT_WORK_CHANNEL = 'analytics:agent:worked';

/**
 * Tells the windows the page the agent just created, changed or ran, so the
 * Analytics entry of the sidebar opens it there.
 */
export const reportAnalyticsPageWork = (
  connectionId: string,
  pageId: string,
): void => {
  api?.ipc.send(ANALYTICS_AGENT_WORK_CHANNEL, { connectionId, pageId });
};

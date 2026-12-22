import { tool } from 'ai';
import { z } from 'zod';
import AgentService from '../../../extensionApi/studioMain/agentService';
import { TerminalConfirmGate } from '../../../extensionApi/studioMain/terminalConfirmGate';
import {
  askOpenAnalyticsPage,
  notifyAnalyticsPagesChanged,
} from './analyticsAgentBridge';
import { getStoredPageRun, runStoredPage } from './analyticsPageRun';
import { AnalyticsPagesService } from './analyticsPages.service';
import { formatWarnings, validatePage } from '../shared/analyticsBi';
import {
  folderOfRoute,
  joinRoute,
  normalizeFolderPath,
  slugifySegment,
  uniqueRoute,
} from '../shared/analyticsLibrary';
import { isExamplePageId } from '../shared/examplePages';
import type { AnalyticsPageResultsSummary } from '../shared/pageBridge';

/** The connection and page a chat is attached to, when it is. */
export interface AnalyticsToolDefaults {
  connectionId?: string;
  pageId?: string;
}

type Failure = { ok: false; error: string };

const NO_CONNECTION: Failure = {
  ok: false,
  error:
    'connectionId is required: this chat is not attached to a connection. Pass the connectionId of the Analytics pages (studio_connections_list lists the connections).',
};
const NO_PAGE: Failure = {
  ok: false,
  error:
    'pageId is required: this chat is not attached to an Analytics page. Pass the pageId (analytics_pages_list lists the pages of a connection).',
};
// The example dashboards are part of the Analytics screen, not stored pages.
const EXAMPLE_NOT_OPEN: Failure = {
  ok: false,
  error:
    'This is a bundled example page. It is only available while it is open in Analytics.',
};
const EXAMPLE_READ_ONLY: Failure = {
  ok: false,
  error:
    'Example pages are read-only. Ask the user to click "Duplicate to my pages" and open the copy first.',
};

const CONNECTION_ID_INPUT = z
  .string()
  .optional()
  .describe(
    'The connection of the page. Omit to use the connection this chat is attached to.',
  );
const PAGE_ID_INPUT = z
  .string()
  .optional()
  .describe(
    'The Analytics page. Omit to use the page this chat is attached to.',
  );

function extractSqlBlockNames(markdownContent: string): string[] {
  const names = new Set<string>();
  const regex = /^```sql\s+([A-Za-z_][A-Za-z0-9_]*)/gm;
  let match = regex.exec(markdownContent);
  while (match) {
    names.add(match[1]);
    match = regex.exec(markdownContent);
  }
  return [...names];
}

function extractComponentNames(markdownContent: string): string[] {
  const names = new Set<string>();
  const regex = /<([A-Z][A-Za-z0-9]*)\b/g;
  let match = regex.exec(markdownContent);
  while (match) {
    names.add(match[1]);
    match = regex.exec(markdownContent);
  }
  return [...names];
}

/**
 * Which page a call worked on, on its result. The ids are often not in the
 * input (the page the chat is attached to is used then), and the card of
 * the page in the chat has to know them to show the page.
 */
const pageMeta = (connectionId: string, pageId: string) => ({
  meta: { connectionId, pageId },
});

const NOT_RUN_YET: AnalyticsPageResultsSummary = {
  statuses: {},
  errors: {},
  durations: {},
  results: {},
};

/**
 * The agent's tools for the Analytics pages. A page is named by its ids:
 * the ones the tool is called with, else `defaults` (the page the chat was
 * opened on), else the ones of the running chat. A page that is open in the
 * window of the chat is worked on in its editor; any other page in the store.
 */
/** A route path for a new page that no page of the connection has yet. */
function uniqueRoutePath(title: string, taken: ReadonlySet<string>): string {
  const slug =
    title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/(^-|-$)+/g, '') || 'untitled';
  let route = `/${slug}`;
  for (let suffix = 2; taken.has(route); suffix += 1) {
    route = `/${slug}-${suffix}`;
  }
  return route;
}

/**
 * The tool that creates an Analytics page, for the Studio agent: the screen
 * agent works on the page that is open, the Studio agent has none.
 */
export function createStudioAnalyticsPageCreateTool(
  conversationId: number,
  defaults: AnalyticsToolDefaults = {},
) {
  return {
    analytics_page_create: tool({
      description:
        'Create a new Analytics page on a connection, as the "Create Page" button does. Returns its pageId; write its Markdown with analytics_active_page_write next.',
      inputSchema: z.object({
        title: z.string().min(1).describe('The title of the page'),
        folder: z
          .string()
          .optional()
          .describe(
            'Folder (section) to create the page in, as a path like "sales-reports" or "sales-reports/emea". Created if missing. Omit for the top level.',
          ),
        connectionId: CONNECTION_ID_INPUT,
      }),
      execute: async ({ title, folder, connectionId: requested }) => {
        const connectionId =
          requested ||
          defaults.connectionId ||
          AgentService.getAgentContext(conversationId)?.connectionId;
        if (!connectionId) return NO_CONNECTION;
        const trimmed = title.trim();
        let folderPath = '';
        try {
          folderPath = normalizeFolderPath(folder ?? '');
        } catch (error) {
          return { success: false, error: (error as Error).message };
        }
        const pages = await AnalyticsPagesService.list(connectionId);
        const taken = new Set(pages.map((existing) => existing.routePath));
        const page = await AnalyticsPagesService.create(connectionId, {
          title: trimmed,
          routePath: folderPath
            ? uniqueRoute(joinRoute(folderPath, slugifySegment(trimmed)), taken)
            : uniqueRoutePath(trimmed, taken),
          markdownContent: `---\ntitle: "${trimmed.replace(/"/g, '\\"').replace(/\n/g, ' ')}"\n---\n`,
        });
        notifyAnalyticsPagesChanged(connectionId, page.id);
        return {
          success: true,
          pageId: page.id,
          title: page.title,
          routePath: page.routePath,
          ...pageMeta(connectionId, page.id),
        };
      },
    }),
  };
}

export function createStudioAnalyticsPagesTools(
  conversationId: number,
  defaults: AnalyticsToolDefaults = {},
) {
  const resolveConnectionId = (requested?: string): string | undefined =>
    requested ||
    defaults.connectionId ||
    AgentService.getAgentContext(conversationId)?.connectionId ||
    undefined;

  const resolvePage = (requested: {
    connectionId?: string;
    pageId?: string;
  }): { ok: true; connectionId: string; pageId: string } | Failure => {
    const connectionId = resolveConnectionId(requested.connectionId);
    if (!connectionId) return NO_CONNECTION;
    const pageId =
      requested.pageId ||
      defaults.pageId ||
      AgentService.getAgentContext(conversationId)?.pageId;
    if (!pageId) return NO_PAGE;
    return { ok: true, connectionId, pageId };
  };

  return {
    analytics_active_page_read: tool({
      description:
        'Read the Markdown of an Analytics page: the live editor content, including unsaved changes, when the page is open in Analytics, otherwise the stored page. Omit connectionId and pageId to read the page this chat is attached to.',
      inputSchema: z.object({
        connectionId: CONNECTION_ID_INPUT,
        pageId: PAGE_ID_INPUT,
      }),
      execute: async (input) => {
        const page = resolvePage(input);
        if (!page.ok) return page;
        const { connectionId, pageId } = page;

        const answer = await askOpenAnalyticsPage<{ markdownContent: string }>(
          conversationId,
          { connectionId, pageId },
          'read',
        );
        if (answer.open) {
          return {
            success: true,
            source: 'editor',
            markdownContent: answer.data.markdownContent,
            ...pageMeta(connectionId, pageId),
          };
        }
        if (isExamplePageId(pageId)) return EXAMPLE_NOT_OPEN;
        const stored = await AnalyticsPagesService.get(connectionId, pageId);
        return {
          success: true,
          source: 'stored',
          markdownContent: stored.markdownContent,
          ...pageMeta(connectionId, pageId),
        };
      },
    }),

    analytics_active_page_write: tool({
      description:
        'Overwrite the Markdown of an Analytics page: in the editor when the page is open in Analytics, otherwise the stored page. Use only after analytics_active_page_read. Omit connectionId and pageId to write the page this chat is attached to.',
      inputSchema: z.object({
        markdownContent: z.string(),
        connectionId: CONNECTION_ID_INPUT,
        pageId: PAGE_ID_INPUT,
      }),
      execute: async ({ markdownContent, ...ids }) => {
        const page = resolvePage(ids);
        if (!page.ok) return page;
        const { connectionId, pageId } = page;

        const answer = await askOpenAnalyticsPage<{ applied: boolean }>(
          conversationId,
          { connectionId, pageId },
          'write',
          { markdownContent },
        );
        let source: 'editor' | 'stored' = 'editor';
        if (!answer.open) {
          if (isExamplePageId(pageId)) return EXAMPLE_READ_ONLY;
          await AnalyticsPagesService.update(connectionId, pageId, {
            markdownContent,
          });
          notifyAnalyticsPagesChanged(connectionId, pageId);
          source = 'stored';
        }
        const result = {
          success: true,
          applied: true,
          source,
          ...pageMeta(connectionId, pageId),
        };

        // Report page problems so the agent can fix them on its next turn.
        const warnings = validatePage(markdownContent);
        if (warnings.length === 0) return result;
        return {
          ...result,
          pageWarnings: formatWarnings(warnings),
          hint: 'Fix these page warnings and write the page again.',
        };
      },
    }),

    analytics_active_page_run: tool({
      description:
        'Run all SQL blocks of an Analytics page and wait for them to finish: in the Analytics UI when the page is open there, otherwise in the background on the stored page, with the default values of its inputs (a block that is not a plain read then asks the user first). Omit connectionId and pageId to run the page this chat is attached to.',
      inputSchema: z.object({
        connectionId: CONNECTION_ID_INPUT,
        pageId: PAGE_ID_INPUT,
      }),
      execute: async (input) => {
        const page = resolvePage(input);
        if (!page.ok) return page;
        const { connectionId, pageId } = page;

        const answer = await askOpenAnalyticsPage(
          conversationId,
          { connectionId, pageId },
          'run',
        );
        if (answer.open) {
          return {
            success: true,
            source: 'editor',
            ...pageMeta(connectionId, pageId),
          };
        }
        if (isExamplePageId(pageId)) return EXAMPLE_NOT_OPEN;
        const stored = await AnalyticsPagesService.get(connectionId, pageId);
        // The page is not on screen, so a block that is not a plain read
        // asks the user before it runs.
        const context = AgentService.getAgentContext(conversationId);
        await runStoredPage(
          connectionId,
          pageId,
          stored.markdownContent ?? '',
          async (blockName, sql) =>
            !!context &&
            TerminalConfirmGate.request({
              event: context.event,
              conversationId,
              toolName: 'analytics_active_page_run',
              command: `⚠️ The block "${blockName}" of the Analytics page "${stored.title}" is not a plain read and may modify your database.\n\n${sql}`,
              cwd: `connection:${connectionId}`,
            }),
        );
        return {
          success: true,
          source: 'stored',
          ...pageMeta(connectionId, pageId),
        };
      },
    }),

    analytics_active_page_get_results: tool({
      description:
        'Read the query statuses, errors, durations, row counts, columns, and compact row previews of an Analytics page: what its preview shows when the page is open in Analytics, otherwise the outcome of the last analytics_active_page_run of the stored page. Does not re-run queries. Omit connectionId and pageId to read the page this chat is attached to.',
      inputSchema: z.object({
        connectionId: CONNECTION_ID_INPUT,
        pageId: PAGE_ID_INPUT,
      }),
      execute: async (input) => {
        const page = resolvePage(input);
        if (!page.ok) return page;
        const { connectionId, pageId } = page;

        const answer = await askOpenAnalyticsPage<AnalyticsPageResultsSummary>(
          conversationId,
          { connectionId, pageId },
          'results',
        );
        if (answer.open) {
          return {
            success: true,
            source: 'editor',
            ...answer.data,
            ...pageMeta(connectionId, pageId),
          };
        }
        if (isExamplePageId(pageId)) return EXAMPLE_NOT_OPEN;
        const lastRun = getStoredPageRun(connectionId, pageId);
        if (!lastRun) {
          return {
            success: true,
            source: 'stored',
            ...NOT_RUN_YET,
            note: 'The queries of this page have not been run yet. Run them with analytics_active_page_run.',
            ...pageMeta(connectionId, pageId),
          };
        }
        return {
          success: true,
          source: 'stored',
          ...lastRun,
          ...pageMeta(connectionId, pageId),
        };
      },
    }),

    analytics_pages_list: tool({
      description:
        'List the stored Analytics pages of a database connection. Returns metadata and detected SQL/component names, not full markdown. Omit connectionId to list the pages of the connection this chat is attached to.',
      inputSchema: z.object({
        connectionId: CONNECTION_ID_INPUT,
      }),
      execute: async ({ connectionId: requested }) => {
        const connectionId = resolveConnectionId(requested);
        if (!connectionId) return NO_CONNECTION;
        const pages = await AnalyticsPagesService.list(connectionId);
        return pages.map((page) => ({
          id: page.id,
          title: page.title,
          routePath: page.routePath,
          // The folder (section) the page is in; '' at the top level.
          folder: folderOfRoute(page.routePath),
          connectionId: page.connectionId,
          createdAt: page.createdAt,
          updatedAt: page.updatedAt,
          sqlBlocks: extractSqlBlockNames(page.markdownContent),
          components: extractComponentNames(page.markdownContent),
        }));
      },
    }),

    analytics_page_db_read: tool({
      description:
        'Read a stored Analytics page by pageId. Use for pages that are not open, as reference context. For a page that is open in Analytics, use analytics_active_page_read, which reads its live content.',
      inputSchema: z.object({
        pageId: z.string(),
        connectionId: CONNECTION_ID_INPUT,
      }),
      execute: async ({ pageId, connectionId: requested }) => {
        const connectionId = resolveConnectionId(requested);
        if (!connectionId) return NO_CONNECTION;

        // The stored copy of an open page lags behind its editor. When the
        // window cannot be asked, the stored copy is all there is.
        const open = await askOpenAnalyticsPage(
          conversationId,
          { connectionId, pageId },
          'read',
        ).then(
          (answer) => answer.open,
          () => false,
        );
        if (open) {
          return {
            warning:
              'Requested pageId is open in Analytics. Use analytics_active_page_read for live Monaco content, including unsaved changes.',
            activePage: true,
          };
        }

        const page = await AnalyticsPagesService.get(connectionId, pageId);
        return {
          id: page.id,
          title: page.title,
          routePath: page.routePath,
          connectionId: page.connectionId,
          markdownContent: page.markdownContent,
          createdAt: page.createdAt,
          updatedAt: page.updatedAt,
        };
      },
    }),
  };
}

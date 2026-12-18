import type { AiToolset } from '../../../extensionApi/main';
import { studioAnalyticsGuide } from './analyticsAgent.prompts';
import {
  createStudioAnalyticsPageCreateTool,
  createStudioAnalyticsPagesTools,
} from './analyticsPages.tools';

/** The tools that work on the Analytics pages of a connection. */
export const analyticsPagesToolset: AiToolset = {
  id: 'analytics.pages',
  title: 'Analytics',
  description:
    'Work on the Analytics pages (dashboards written in Markdown) of a connection: list, read, write and run them.',
  tools: [
    {
      name: 'analytics_active_page_read',
      description: 'Read the Markdown of an Analytics page',
      readOnly: true,
    },
    {
      name: 'analytics_active_page_write',
      description: 'Replace the Markdown of an Analytics page',
      readOnly: false,
    },
    {
      name: 'analytics_active_page_run',
      description: 'Run all SQL blocks of an Analytics page',
      readOnly: false,
    },
    {
      name: 'analytics_active_page_get_results',
      description:
        'Read the statuses, errors and row previews of the queries of an Analytics page',
      readOnly: true,
    },
    {
      name: 'analytics_pages_list',
      description: 'List the stored Analytics pages of a connection',
      readOnly: true,
    },
    {
      name: 'analytics_page_db_read',
      description: 'Read a stored Analytics page of a connection',
      readOnly: true,
    },
    {
      name: 'analytics_page_create',
      description:
        'Create an Analytics page on a connection (AI workspace only)',
      readOnly: false,
    },
  ],
  // A chat that was opened on a page works on that page unless a tool is
  // called with other ids. The Studio agent (AI workspace) can also create
  // pages; the Analytics screen agent works on the open one.
  createTools: ({ conversationId, connectionId, pageId, studioAgent }) => ({
    ...createStudioAnalyticsPagesTools(conversationId, {
      connectionId,
      pageId,
    }),
    ...(studioAgent
      ? createStudioAnalyticsPageCreateTool(conversationId, { connectionId })
      : {}),
  }),
  // For the Studio agent, which has no Analytics prompt of its own.
  guide: () => studioAnalyticsGuide,
};

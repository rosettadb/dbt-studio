import React from 'react';
import { Box } from '@mui/material';
import type { ChatToolCallRenderer } from '../../../extensionApi/renderer';
import {
  ChatToolCode,
  ChatToolIcon,
  toolCallLabel,
} from '../../../extensionApi/studio/chatToolCallDisplay';

/**
 * How the chat shows the calls of the Analytics page tools
 * (`analyticsPages.tools.ts` of the main half).
 */

const pageIcon = <ChatToolIcon kind="page" />;
const listSx = { mt: 0.5, mb: 0, pl: 2, maxHeight: 150, overflowY: 'auto' };

export const analyticsToolCalls: ChatToolCallRenderer[] = [
  {
    id: 'analytics.pages-list',
    tools: ['analytics_pages_list'],
    kind: 'read',
    summary: (call) => ({
      icon: pageIcon,
      label: toolCallLabel(call, {
        done: 'Listed Analytics pages',
        error: 'Failed listing Analytics pages',
        running: 'Listing Analytics pages',
      }),
    }),
    renderResult: (call) => {
      const pages = call.result;
      if (!Array.isArray(pages)) return undefined;
      return (
        <Box>
          Found {pages.length} page(s):
          <Box component="ul" sx={listSx}>
            {pages.map((page: any) => (
              <li key={page.id}>{page.title || page.id}</li>
            ))}
          </Box>
        </Box>
      );
    },
  },
  {
    id: 'analytics.page-read',
    tools: ['analytics_active_page_read', 'analytics_page_db_read'],
    kind: 'read',
    summary: (call) => ({
      icon: pageIcon,
      label: toolCallLabel(call, {
        done: 'Read Analytics page',
        error: 'Failed reading Analytics page',
        running: 'Reading Analytics page',
      }),
    }),
  },
  {
    // A new page, made by the Studio agent (AI workspace).
    id: 'analytics.page-create',
    tools: ['analytics_page_create'],
    kind: 'write',
    summary: (call) => {
      const title =
        typeof call.args.title === 'string' && call.args.title.trim()
          ? ` ${call.args.title.trim()}`
          : '';
      return {
        icon: pageIcon,
        label: toolCallLabel(call, {
          done: `Created Analytics page${title}`,
          error: `Failed creating Analytics page${title}`,
          running: `Creating Analytics page${title}`,
        }),
      };
    },
  },
  {
    id: 'analytics.page-write',
    tools: ['analytics_active_page_write'],
    kind: 'write',
    summary: (call) => ({
      icon: pageIcon,
      label: toolCallLabel(call, {
        done: 'Updated Analytics page',
        error: 'Failed updating Analytics page',
        running: 'Updating Analytics page',
      }),
    }),
    renderArguments: (call) =>
      typeof call.args.markdownContent === 'string' ? (
        <ChatToolCode
          code={call.args.markdownContent}
          language="markdown"
          preSx={{ overflowX: 'auto', maxHeight: 200 }}
        />
      ) : undefined,
  },
  {
    id: 'analytics.page-run',
    tools: ['analytics_active_page_run'],
    kind: 'run',
    summary: (call) => ({
      icon: pageIcon,
      label: toolCallLabel(call, {
        done: 'Ran the queries of the Analytics page',
        error: 'Failed running the Analytics page',
        running: 'Running the queries of the Analytics page',
      }),
    }),
  },
  {
    id: 'analytics.page-results',
    tools: ['analytics_active_page_get_results'],
    kind: 'read',
    summary: (call) => ({
      icon: pageIcon,
      label: toolCallLabel(call, {
        done: 'Read the results of the Analytics page',
        error: 'Failed reading the results of the Analytics page',
        running: 'Reading the results of the Analytics page',
      }),
    }),
  },
];

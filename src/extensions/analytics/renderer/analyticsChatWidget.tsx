import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import OpenInNewIcon from '@mui/icons-material/OpenInNew';
import PlayArrowIcon from '@mui/icons-material/PlayArrow';
import ViewSidebarOutlinedIcon from '@mui/icons-material/ViewSidebarOutlined';
import type {
  ChatToolCall,
  ChatToolWidget,
  ChatToolWidgetProps,
} from '../../../extensionApi/renderer';
import { ChatToolIcon } from '../../../extensionApi/studio/chatToolCallDisplay';
import {
  ChatCodeCard,
  useChatPreview,
  useOpenInIde,
  type ChatCodeCardAction,
} from '../../../extensionApi/studio/chatWidgets';
import { parsePage } from '../shared/analyticsBi';
import { AnalyticsPreview } from './AnalyticsPreview';
import { AnalyticsPreviewErrorBoundary } from './AnalyticsPreviewErrorBoundary';
import { useGetAnalyticsPage } from './analyticsPages.controller';
import { executeExampleQuery, getExamplePage } from './bi/examples';
import {
  useAnalyticsPageRuntime,
  type QueryExecutor,
} from './bi/runtime/useAnalyticsPageRuntime';
import { ANALYTICS_SCREEN_PATH } from './contributions';
import { executeAnalyticsQuery } from './utils/analyticsQueryEngine';

/**
 * The card of an Analytics page in the full-window chat (scope `studio`),
 * under the calls that read, wrote or ran a page: which page it is, the
 * page rendered in the side panel (its charts, tables and inputs, with
 * "Run all"), and the way to the page in the Analytics screen.
 *
 * The page is rendered with the preview of the Analytics screen and its
 * query runtime, never with its editor: an editor that is mounted becomes
 * the page the agent's tools work on, and the one of the screen would lose
 * that. Nothing runs by itself: the queries of a stored page run when the
 * user presses "Run all", as in the screen.
 */

const STUDIO_SCOPE = 'studio';

/**
 * What the Analytics screen is asked to open when a chat sends the user
 * there (`location.state.open`): a page on its connection.
 */
export interface AnalyticsOpenRequest {
  connectionId: string;
  pageId: string;
}

const text = (value: unknown): string | undefined =>
  typeof value === 'string' && value.trim() ? value : undefined;

/** The page a finished call worked on, with its Markdown when it has it. */
export const pageOfCall = (
  call: ChatToolCall,
): {
  connectionId?: string;
  pageId?: string;
  markdown?: string;
  title?: string;
} | null => {
  const result = call.result as Record<string, unknown> | undefined;
  if (!result || typeof result !== 'object') return null;

  if (call.toolName === 'analytics_page_db_read') {
    // The stored page itself; a page that is open answers with a pointer
    // to its live content instead.
    const markdown = text(result.markdownContent);
    if (!text(result.id) || markdown === undefined) return null;
    return {
      connectionId: text(result.connectionId) ?? text(call.args.connectionId),
      pageId: text(result.id),
      markdown,
      title: text(result.title),
    };
  }

  if (result.success !== true) return null;
  // The ids the call named, else the ones its result reports (the page the
  // chat is attached to).
  const meta = (result.meta ?? {}) as Record<string, unknown>;
  const connectionId = text(call.args.connectionId) ?? text(meta.connectionId);
  const pageId = text(call.args.pageId) ?? text(meta.pageId);
  // What a write was given, what a read came back with.
  const markdown =
    call.toolName === 'analytics_active_page_write'
      ? text(call.args.markdownContent)
      : text(result.markdownContent);
  // Nothing to show and nowhere to read it from (a conversation from
  // before the tools reported their page).
  if (markdown === undefined && !(connectionId && pageId)) return null;
  return { connectionId, pageId, markdown };
};

const titleOf = (markdown: string | undefined): string | undefined => {
  if (!markdown) return undefined;
  try {
    return text(parsePage(markdown).frontmatter.title);
  } catch {
    return undefined;
  }
};

/** The rendered page. Mounted only while the card is in the side panel. */
const PagePanel: React.FC<{
  connectionId?: string;
  pageId?: string;
  /** The Markdown of the call; without it the stored page is read. */
  markdown?: string;
  title?: string;
  onOpen?: () => void;
}> = ({ connectionId, pageId, markdown, title, onOpen }) => {
  // Read-only example dashboards are bundled, not stored.
  const example = React.useMemo(
    () => (pageId ? getExamplePage(pageId) : undefined),
    [pageId],
  );
  const needsStored = markdown === undefined && !example;
  const stored = useGetAnalyticsPage(
    needsStored ? connectionId : undefined,
    needsStored ? pageId : undefined,
  );
  const content =
    markdown ?? example?.markdown ?? stored.data?.markdownContent ?? undefined;

  const execute = React.useCallback<QueryExecutor>(
    ({ queryName, sql, inputs }) => {
      if (example) return executeExampleQuery(example, { queryName, inputs });
      if (!connectionId) {
        return Promise.reject(
          new Error('The connection of this page is not known.'),
        );
      }
      return executeAnalyticsQuery({ queryName, sql, connectionId });
    },
    [example, connectionId],
  );
  const runtime = useAnalyticsPageRuntime({
    markdown: content ?? '',
    execute,
    cacheScope: `chat|${connectionId ?? ''}|${pageId ?? ''}`,
    // An example runs on its bundled data; a stored page runs on its
    // connection, which is the user's to start.
    autoRun: Boolean(example) && content !== undefined,
  });
  const { runQuery } = runtime;
  const runOne = React.useCallback(
    (queryName: string) => {
      runQuery(queryName).catch(() => undefined);
    },
    [runQuery],
  );
  const canRun = Boolean(example) || Boolean(connectionId);

  let body: React.ReactNode;
  if (content !== undefined) {
    body = (
      <AnalyticsPreviewErrorBoundary>
        <AnalyticsPreview
          markdownContent={content}
          queryCache={runtime.results}
          queryStatuses={runtime.statuses}
          queryErrors={runtime.errors}
          queryDurations={runtime.durations}
          onRunQuery={canRun ? runOne : undefined}
          pageId={pageId}
          inputs={runtime.inputs}
          onInputChange={runtime.setInput}
          showWarnings={false}
        />
      </AnalyticsPreviewErrorBoundary>
    );
  } else {
    body = (
      <Box sx={{ p: 2 }}>
        <Typography
          variant="caption"
          color={stored.isError ? 'error.main' : 'text.secondary'}
          role={stored.isError ? 'alert' : 'status'}
        >
          {stored.isError
            ? 'The page could not be read: it may have been deleted.'
            : 'Loading…'}
        </Typography>
      </Box>
    );
  }

  return (
    <Box
      data-testid="analytics-chat-page"
      sx={{
        height: '100%',
        minHeight: 480,
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
      }}
    >
      <Box
        sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1 }}
      >
        <Typography
          variant="caption"
          color="text.secondary"
          noWrap
          sx={{ flex: 1, minWidth: 0 }}
        >
          {title ?? titleOf(content) ?? 'Analytics page'}
          {markdown !== undefined ? ' · as in this message' : ''}
        </Typography>
        {canRun && (
          <Button
            size="small"
            variant="contained"
            disableElevation
            startIcon={<PlayArrowIcon />}
            disabled={content === undefined || runtime.isRunning}
            onClick={() => {
              runtime.runAll().catch(() => undefined);
            }}
          >
            {runtime.isRunning ? 'Running…' : 'Run all'}
          </Button>
        )}
        {onOpen && (
          <Button size="small" startIcon={<OpenInNewIcon />} onClick={onOpen}>
            Open in Analytics
          </Button>
        )}
      </Box>
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          border: '1px solid',
          borderColor: 'divider',
          borderRadius: 1,
          overflow: 'hidden',
        }}
      >
        {body}
      </Box>
    </Box>
  );
};

const PageCard: React.FC<ChatToolWidgetProps> = ({ call }) => {
  const page = React.useMemo(() => pageOfCall(call), [call]);
  const preview = useChatPreview(call.id);
  const openInIde = useOpenInIde();
  if (!page) return null;

  const { connectionId, pageId, markdown } = page;
  const title = page.title ?? titleOf(markdown);
  const open =
    connectionId && pageId
      ? () => {
          const request: AnalyticsOpenRequest = { connectionId, pageId };
          openInIde(ANALYTICS_SCREEN_PATH, { open: request });
        }
      : undefined;

  const actions: ChatCodeCardAction[] = [
    ...(preview.available
      ? [
          {
            id: 'side-panel',
            label: preview.isShown
              ? 'Close in the side panel'
              : 'Show the page in the side panel',
            icon: <ViewSidebarOutlinedIcon />,
            active: preview.isShown,
            onClick: preview.toggle,
          },
        ]
      : []),
    ...(open
      ? [
          {
            id: 'open-in-analytics',
            label: 'Open in Analytics',
            icon: <OpenInNewIcon />,
            onClick: open,
          },
        ]
      : []),
  ];

  return (
    <ChatCodeCard
      icon={<ChatToolIcon kind="page" />}
      title="Analytics page"
      subtitle={title}
      actions={actions}
    >
      {preview.place(
        null,
        <PagePanel
          connectionId={connectionId}
          pageId={pageId}
          markdown={markdown}
          title={title}
          onOpen={open}
        />,
      )}
      {preview.isShown && (
        <Box sx={{ p: 1 }}>
          <Typography variant="caption" color="text.secondary" role="status">
            The page is in the side panel.
          </Typography>
        </Box>
      )}
    </ChatCodeCard>
  );
};

/** The card of a page, under the calls that read, wrote or ran one. */
export const analyticsPageChatWidget: ChatToolWidget = {
  id: 'analytics.page-card',
  tools: [
    'analytics_active_page_read',
    'analytics_active_page_write',
    'analytics_active_page_run',
    'analytics_active_page_get_results',
    'analytics_page_db_read',
  ],
  when: ({ scope }) => scope === STUDIO_SCOPE,
  Component: PageCard,
};

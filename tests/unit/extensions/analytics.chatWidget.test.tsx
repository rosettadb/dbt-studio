import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import {
  analyticsPageChatWidget,
  pageOfCall,
} from '../../../src/extensions/analytics/renderer/analyticsChatWidget';
import { analyticsToolCalls } from '../../../src/extensions/analytics/renderer/analyticsToolCalls';
import {
  ChatPreviewProvider,
  type ChatPreviewHost,
} from '../../../src/renderer/components/chat/chatPreviewPanel';
import type {
  ChatToolCall,
  ChatToolWidgetProps,
} from '../../../src/extensionApi/renderer';

jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-raw', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);
jest.mock('rehype-sanitize', () => () => undefined);

// The preview of the Analytics screen: here it says what it was given.
const mockPreview = jest.fn();
jest.mock(
  '../../../src/extensions/analytics/renderer/AnalyticsPreview',
  () => ({
    AnalyticsPreview: (props: { markdownContent: string }) => {
      mockPreview(props);
      const { markdownContent } = props;
      return <div data-testid="page-preview">{markdownContent}</div>;
    },
  }),
);
// The query runtime of a page.
const mockRunAll = jest.fn(async () => undefined);
const mockRuntime = jest.fn();
jest.mock(
  '../../../src/extensions/analytics/renderer/bi/runtime/useAnalyticsPageRuntime',
  () => ({
    useAnalyticsPageRuntime: (options: unknown) => mockRuntime(options),
  }),
);
const mockExecuteQuery = jest.fn();
jest.mock(
  '../../../src/extensions/analytics/renderer/utils/analyticsQueryEngine',
  () => ({
    executeAnalyticsQuery: (...args: unknown[]) => mockExecuteQuery(...args),
  }),
);
jest.mock('../../../src/extensions/analytics/renderer/bi/examples', () => ({
  getExamplePage: () => undefined,
  executeExampleQuery: jest.fn(),
}));
// The stored page.
const mockStoredPage = jest.fn();
jest.mock(
  '../../../src/extensions/analytics/renderer/analyticsPages.controller',
  () => ({
    useGetAnalyticsPage: (connectionId?: string, pageId?: string) =>
      mockStoredPage(connectionId, pageId),
  }),
);
const mockSetIsAiWorkspace = jest.fn();
jest.mock('../../../src/renderer/hooks/useAppContext', () => ({
  __esModule: true,
  default: () => ({ setIsAiWorkspace: mockSetIsAiWorkspace }),
}));

// The card of an Analytics page in the full-window chat: which page a call
// read, wrote or ran, the page rendered in the side panel, the way to it.

const PAGE = '---\ntitle: Sales\n---\n```sql orders\nselect 1\n```\n';
const META = { connectionId: 'c1', pageId: 'p1' };

const callOf = (
  toolName: string,
  args: Record<string, unknown>,
  result: unknown,
): ChatToolCall => ({ id: 'call-1', toolName, args, result, status: 'done' });

const read = callOf(
  'analytics_active_page_read',
  {},
  { success: true, source: 'stored', markdownContent: PAGE, meta: META },
);
const ran = callOf(
  'analytics_active_page_run',
  {},
  { success: true, source: 'stored', meta: META },
);

let location: ReturnType<typeof useLocation> | undefined;
const LocationProbe = () => {
  location = useLocation();
  return null;
};

let target: HTMLElement;
beforeEach(() => {
  location = undefined;
  mockPreview.mockClear();
  mockRunAll.mockClear();
  mockExecuteQuery.mockReset();
  mockSetIsAiWorkspace.mockReset();
  mockRuntime.mockReset();
  mockRuntime.mockReturnValue({
    results: {},
    statuses: {},
    errors: {},
    durations: {},
    inputs: {},
    isRunning: false,
    runAll: mockRunAll,
    runQuery: jest.fn(async () => undefined),
    setInput: jest.fn(),
  });
  mockStoredPage.mockReset();
  mockStoredPage.mockReturnValue({ data: undefined, isError: false });
  target = document.createElement('div');
  document.body.appendChild(target);
});
afterEach(() => target.remove());

const hostOf = (shown: boolean): ChatPreviewHost => ({
  available: true,
  target: shown ? target : null,
  ownerKey: shown ? 'call-1' : null,
  setTarget: jest.fn(),
  show: jest.fn(),
  hide: jest.fn(),
});

const renderCard = (call: ChatToolCall, host: ChatPreviewHost) => {
  const props: ChatToolWidgetProps = {
    scope: 'studio',
    toolMode: 'agent',
    isStreaming: false,
    call,
  };
  return render(
    <MemoryRouter initialEntries={['/app']}>
      <LocationProbe />
      <ChatPreviewProvider value={host}>
        {/* eslint-disable-next-line react/jsx-props-no-spreading */}
        <analyticsPageChatWidget.Component {...props} />
      </ChatPreviewProvider>
    </MemoryRouter>,
  );
};

describe('pageOfCall', () => {
  it('is the page a call read, by the ids its result reports', () => {
    expect(pageOfCall(read)).toEqual({ ...META, markdown: PAGE });
  });

  it('goes by the ids the call named before the ones of its result', () => {
    expect(
      pageOfCall(
        callOf(
          'analytics_active_page_run',
          { connectionId: 'c2', pageId: 'p2' },
          { success: true, source: 'stored', meta: META },
        ),
      ),
    ).toEqual({ connectionId: 'c2', pageId: 'p2', markdown: undefined });
  });

  it('is the page a call wrote, with the Markdown it was given', () => {
    expect(
      pageOfCall(
        callOf(
          'analytics_active_page_write',
          { markdownContent: PAGE },
          { success: true, applied: true, source: 'editor', meta: META },
        ),
      ),
    ).toEqual({ ...META, markdown: PAGE });
  });

  it('is the stored page a call read by its id', () => {
    expect(
      pageOfCall(
        callOf(
          'analytics_page_db_read',
          { pageId: 'p2' },
          {
            id: 'p2',
            title: 'Two',
            connectionId: 'c1',
            markdownContent: PAGE,
          },
        ),
      ),
    ).toEqual({
      connectionId: 'c1',
      pageId: 'p2',
      markdown: PAGE,
      title: 'Two',
    });
  });

  it('is nothing for a failed call, a pointer to an open page, and a call that names no page', () => {
    expect(
      pageOfCall(
        callOf(
          'analytics_active_page_read',
          {},
          { ok: false, error: 'pageId is required' },
        ),
      ),
    ).toBeNull();
    expect(
      pageOfCall(
        callOf(
          'analytics_page_db_read',
          { pageId: 'p1' },
          { warning: 'Requested pageId is open', activePage: true },
        ),
      ),
    ).toBeNull();
    // A conversation from before the tools reported their page
    expect(
      pageOfCall(
        callOf(
          'analytics_active_page_run',
          {},
          { success: true, source: 'stored' },
        ),
      ),
    ).toBeNull();
  });
});

describe('the card of an Analytics page', () => {
  it('is for the full-window chat only', () => {
    const chat = { toolMode: 'agent' as const, isStreaming: false };
    expect(analyticsPageChatWidget.when?.({ ...chat, scope: 'studio' })).toBe(
      true,
    );
    expect(
      analyticsPageChatWidget.when?.({ ...chat, scope: 'analytics' }),
    ).toBe(false);
  });

  it('names the page, and renders and reads nothing in the conversation', () => {
    const host = hostOf(false);
    renderCard(read, host);

    expect(screen.getByText('Sales')).toBeTruthy();
    expect(mockPreview).not.toHaveBeenCalled();
    expect(mockRuntime).not.toHaveBeenCalled();
    expect(mockStoredPage).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: 'Show the page in the side panel' }),
    );
    expect(host.show).toHaveBeenCalledWith('call-1');
  });

  it('renders the page of the call in the side panel, and runs its queries only when asked', () => {
    renderCard(read, hostOf(true));
    const panel = within(target);

    expect(panel.getByTestId('page-preview').textContent).toBe(PAGE);
    // The Markdown is the call's: the stored page is not read
    expect(mockStoredPage).toHaveBeenCalledWith(undefined, undefined);
    expect(mockRuntime).toHaveBeenLastCalledWith(
      expect.objectContaining({
        markdown: PAGE,
        cacheScope: 'chat|c1|p1',
        autoRun: false,
      }),
    );
    expect(mockRunAll).not.toHaveBeenCalled();

    fireEvent.click(panel.getByRole('button', { name: 'Run all' }));

    expect(mockRunAll).toHaveBeenCalledTimes(1);
  });

  it('runs the queries on the connection of the page', async () => {
    renderCard(read, hostOf(true));
    const { execute } = mockRuntime.mock.calls[0][0] as {
      execute: (params: {
        queryName: string;
        sql: string;
        inputs: Record<string, unknown>;
      }) => Promise<unknown>;
    };
    mockExecuteQuery.mockResolvedValue({ name: 'orders', status: 'success' });

    await execute({ queryName: 'orders', sql: 'select 1', inputs: {} });

    expect(mockExecuteQuery).toHaveBeenCalledWith({
      queryName: 'orders',
      sql: 'select 1',
      connectionId: 'c1',
    });
  });

  it('reads the stored page for a call that carries no Markdown', () => {
    mockStoredPage.mockReturnValue({
      data: { id: 'p1', markdownContent: PAGE },
      isError: false,
    });
    renderCard(ran, hostOf(true));

    expect(mockStoredPage).toHaveBeenCalledWith('c1', 'p1');
    expect(within(target).getByTestId('page-preview').textContent).toBe(PAGE);
  });

  it('says so when the stored page cannot be read', () => {
    mockStoredPage.mockReturnValue({ data: undefined, isError: true });
    renderCard(ran, hostOf(true));

    expect(within(target).getByRole('alert').textContent).toBe(
      'The page could not be read: it may have been deleted.',
    );
    expect(mockPreview).not.toHaveBeenCalled();
  });

  it('opens the page in the Analytics screen and leaves the AI workspace', () => {
    renderCard(read, hostOf(false));

    fireEvent.click(screen.getByRole('button', { name: 'Open in Analytics' }));

    expect(location?.pathname).toBe('/app/analytics');
    expect(location?.state).toEqual({ open: META });
    expect(mockSetIsAiWorkspace).toHaveBeenCalledWith(false);
  });

  it('is left out for a call that failed', () => {
    const { container } = renderCard(
      callOf(
        'analytics_active_page_read',
        {},
        { ok: false, error: 'pageId is required' },
      ),
      hostOf(false),
    );

    expect(container.textContent).toBe('');
  });
});

describe('the line of an analytics_page_create call', () => {
  const createLine = analyticsToolCalls.find(
    (renderer) => renderer.id === 'analytics.page-create',
  )!;
  const labelOf = (status: ChatToolCall['status'], title?: unknown) =>
    (
      createLine.summary!({
        id: 'c',
        toolName: 'analytics_page_create',
        status,
        args: { title, connectionId: 'c1' },
      }) as { label: string }
    ).label;

  it('names the page it created, as a change for the sidebar dot', () => {
    expect(createLine.tools).toEqual(['analytics_page_create']);
    expect(createLine.kind).toBe('write');
    expect(labelOf('done', ' Icon page ')).toBe(
      'Created Analytics page Icon page',
    );
    expect(labelOf('running', 'Icon page')).toBe(
      'Creating Analytics page Icon page',
    );
    expect(labelOf('error', 'Icon page')).toBe(
      'Failed creating Analytics page Icon page',
    );
  });

  it('leaves the title out when there is none yet', () => {
    expect(labelOf('running')).toBe('Creating Analytics page');
    expect(labelOf('done', '  ')).toBe('Created Analytics page');
  });
});

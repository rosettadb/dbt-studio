import AgentService from '../../../src/main/services/agent.service';
import { AnalyticsPagesService } from '../../../src/extensions/analytics/main/analyticsPages.service';
import {
  ANALYTICS_RUN_TIMEOUT_MS,
  askOpenAnalyticsPage,
  bindAnalyticsBridge,
} from '../../../src/extensions/analytics/main/analyticsAgentBridge';
import {
  getStoredPageRun,
  runStoredPage,
} from '../../../src/extensions/analytics/main/analyticsPageRun';
import {
  createStudioAnalyticsPageCreateTool,
  createStudioAnalyticsPagesTools,
} from '../../../src/extensions/analytics/main/analyticsPages.tools';
import { evidenceComponentRef } from '../../../src/extensions/analytics/main/analyticsAgent.prompts';
import { analyticsPagesToolset } from '../../../src/extensions/analytics/main/analyticsToolset';
import { TerminalConfirmGate } from '../../../src/main/services/ai/tools/terminalConfirmGate';

// The Analytics page tools of the AI agent: a page is named by its ids, a
// page that is open in the window of the chat is worked on in its editor,
// any other page in the store.

// Studio's agent runtime has its own tests; here only the chat it knows.
jest.mock('../../../src/main/services/agent.service', () => ({
  __esModule: true,
  default: { getAgentContext: jest.fn() },
}));
jest.mock(
  '../../../src/extensions/analytics/main/analyticsPages.service',
  () => ({
    AnalyticsPagesService: {
      list: jest.fn(),
      get: jest.fn(),
      update: jest.fn(),
      create: jest.fn(),
    },
  }),
);
// The banner that asks the user is Studio's.
jest.mock('../../../src/main/services/ai/tools/terminalConfirmGate', () => ({
  TerminalConfirmGate: { request: jest.fn() },
}));
// Running the queries of a stored page has its own tests.
jest.mock('../../../src/extensions/analytics/main/analyticsPageRun', () => ({
  runStoredPage: jest.fn(),
  getStoredPageRun: jest.fn(),
}));

const getAgentContext = AgentService.getAgentContext as jest.Mock;
const pages = AnalyticsPagesService as jest.Mocked<
  typeof AnalyticsPagesService
>;
const runPage = runStoredPage as jest.Mock;
const lastRunOf = getStoredPageRun as jest.Mock;

const chatWindow = { id: 'the window of the chat' };
const request = jest.fn();
const send = jest.fn();

const storedPage = (id: string, markdownContent: string) => ({
  id,
  title: `Page ${id}`,
  routePath: `/${id}`,
  connectionId: 'c1',
  markdownContent,
  createdAt: 'created',
  updatedAt: 'updated',
});

const run = (tool: any, input: Record<string, unknown> = {}) =>
  tool.execute(input, {} as never);

beforeEach(() => {
  jest.clearAllMocks();
  bindAnalyticsBridge({ bridge: { request }, ipc: { send } } as never);
  // A chat of the Analytics screen, on page p1 of connection c1.
  getAgentContext.mockReturnValue({
    event: { sender: chatWindow },
    conversationId: 7,
    scope: 'analytics',
    connectionId: 'c1',
    pageId: 'p1',
  });
  // No page is open in the window.
  request.mockResolvedValue({ open: false });
});

describe('asking the window for an open Analytics page', () => {
  it('asks the window of the chat, with the ids of the page', async () => {
    request.mockResolvedValue({ open: true, data: { markdownContent: '# A' } });

    await expect(
      askOpenAnalyticsPage(7, { connectionId: 'c1', pageId: 'p1' }, 'read'),
    ).resolves.toEqual({ open: true, data: { markdownContent: '# A' } });

    expect(getAgentContext).toHaveBeenCalledWith(7);
    expect(request).toHaveBeenCalledWith(
      'page',
      { connectionId: 'c1', pageId: 'p1', op: 'read' },
      { target: chatWindow },
    );
  });

  it('asks every window when the chat is not running', async () => {
    getAgentContext.mockReturnValue(null);

    await askOpenAnalyticsPage(
      7,
      { connectionId: 'c1', pageId: 'p1' },
      'write',
      { markdownContent: '# B' },
    );

    expect(request).toHaveBeenCalledWith(
      'page',
      {
        connectionId: 'c1',
        pageId: 'p1',
        op: 'write',
        args: { markdownContent: '# B' },
      },
      { target: undefined },
    );
  });

  it('gives the queries of an open page time to finish, and says so when they do not', async () => {
    jest.useFakeTimers();
    try {
      // The page never answers.
      request.mockReturnValue(new Promise(() => undefined));

      const answer = askOpenAnalyticsPage(
        7,
        { connectionId: 'c1', pageId: 'p1' },
        'run',
      );
      const failure = expect(answer).rejects.toThrow(
        'The queries of the page are still running after 120 s. Read their state with analytics_active_page_get_results.',
      );
      jest.advanceTimersByTime(ANALYTICS_RUN_TIMEOUT_MS);
      await failure;

      // The host waits a little longer than the tool does.
      expect(request.mock.calls[0][2]).toEqual({
        target: chatWindow,
        timeoutMs: ANALYTICS_RUN_TIMEOUT_MS + 5000,
      });
    } finally {
      jest.useRealTimers();
    }
  });

  it('fails with the error of the editor', async () => {
    request.mockRejectedValue(new Error('"Sales" is a read-only example.'));

    await expect(
      askOpenAnalyticsPage(7, { connectionId: 'c1', pageId: 'p1' }, 'write'),
    ).rejects.toThrow('"Sales" is a read-only example.');
  });
});

describe('the Analytics page tools', () => {
  const tools = () => createStudioAnalyticsPagesTools(7);

  describe('which page they work on', () => {
    it('is the page of the running chat when nothing else is given', async () => {
      await run(tools().analytics_active_page_get_results);

      expect(request.mock.calls[0][1]).toMatchObject({
        connectionId: 'c1',
        pageId: 'p1',
      });
    });

    it('is the page the tools were made for, before the one of the running chat', async () => {
      const made = createStudioAnalyticsPagesTools(7, {
        connectionId: 'c2',
        pageId: 'p2',
      });

      await run(made.analytics_active_page_get_results);

      expect(request.mock.calls[0][1]).toMatchObject({
        connectionId: 'c2',
        pageId: 'p2',
      });
    });

    it('is the page the tool is called with, before both', async () => {
      const made = createStudioAnalyticsPagesTools(7, {
        connectionId: 'c2',
        pageId: 'p2',
      });

      await run(made.analytics_active_page_get_results, {
        connectionId: 'c3',
        pageId: 'p3',
      });
      // Only the page: its connection is the one the tools were made for.
      await run(made.analytics_active_page_get_results, { pageId: 'p4' });

      expect(request.mock.calls[0][1]).toMatchObject({
        connectionId: 'c3',
        pageId: 'p3',
      });
      expect(request.mock.calls[1][1]).toMatchObject({
        connectionId: 'c2',
        pageId: 'p4',
      });
    });

    it('works in a chat of another screen: only the ids matter', async () => {
      getAgentContext.mockReturnValue({
        event: { sender: chatWindow },
        conversationId: 7,
        scope: 'project',
      });
      pages.get.mockResolvedValue(storedPage('p9', '# Nine') as never);

      await expect(
        run(tools().analytics_active_page_read, {
          connectionId: 'c1',
          pageId: 'p9',
        }),
      ).resolves.toEqual({
        success: true,
        source: 'stored',
        markdownContent: '# Nine',
        // Which page it was, for the card of the page in the chat
        meta: { connectionId: 'c1', pageId: 'p9' },
      });
    });

    it('says which id is missing when the chat is on no page', async () => {
      getAgentContext.mockReturnValue({
        event: { sender: chatWindow },
        conversationId: 7,
        scope: 'project',
      });
      const all = tools();

      await expect(run(all.analytics_active_page_read)).resolves.toEqual({
        ok: false,
        error: expect.stringContaining('connectionId is required'),
      });
      await expect(
        run(all.analytics_active_page_run, { connectionId: 'c1' }),
      ).resolves.toEqual({
        ok: false,
        error: expect.stringContaining('pageId is required'),
      });
      await expect(run(all.analytics_pages_list)).resolves.toEqual({
        ok: false,
        error: expect.stringContaining('connectionId is required'),
      });
      await expect(
        run(all.analytics_page_db_read, { pageId: 'p1' }),
      ).resolves.toEqual({
        ok: false,
        error: expect.stringContaining('connectionId is required'),
      });
      expect(request).not.toHaveBeenCalled();
      expect(pages.get).not.toHaveBeenCalled();
    });

    it('gives the toolset the ids of its chat as the page to work on', async () => {
      getAgentContext.mockReturnValue(null);
      const made = await analyticsPagesToolset.createTools({
        conversationId: 7,
        connectionId: 'c5',
        pageId: 'p5',
      });

      await run(made.analytics_active_page_get_results);

      expect(request.mock.calls[0][1]).toMatchObject({
        connectionId: 'c5',
        pageId: 'p5',
      });
    });
  });

  describe('analytics_active_page_read', () => {
    it('reads the editor of an open page, unsaved changes included', async () => {
      request.mockResolvedValue({
        open: true,
        data: { markdownContent: '# Live' },
      });

      await expect(run(tools().analytics_active_page_read)).resolves.toEqual({
        success: true,
        source: 'editor',
        markdownContent: '# Live',
        meta: { connectionId: 'c1', pageId: 'p1' },
      });
      expect(request.mock.calls[0][1]).toEqual({
        connectionId: 'c1',
        pageId: 'p1',
        op: 'read',
      });
      expect(pages.get).not.toHaveBeenCalled();
    });

    it('reads the stored page when it is not open', async () => {
      pages.get.mockResolvedValue(storedPage('p1', '# Stored') as never);

      await expect(run(tools().analytics_active_page_read)).resolves.toEqual({
        success: true,
        source: 'stored',
        markdownContent: '# Stored',
        meta: { connectionId: 'c1', pageId: 'p1' },
      });
      expect(pages.get).toHaveBeenCalledWith('c1', 'p1');
    });

    it('has no stored copy of an example page', async () => {
      await expect(
        run(tools().analytics_active_page_read, { pageId: 'example:sales' }),
      ).resolves.toEqual({
        ok: false,
        error: expect.stringContaining('only available while it is open'),
      });
      expect(pages.get).not.toHaveBeenCalled();
    });
  });

  describe('analytics_active_page_write', () => {
    it('writes into the editor of an open page', async () => {
      request.mockResolvedValue({ open: true, data: { applied: true } });

      await expect(
        run(tools().analytics_active_page_write, { markdownContent: '# New' }),
      ).resolves.toEqual({
        success: true,
        applied: true,
        source: 'editor',
        meta: { connectionId: 'c1', pageId: 'p1' },
      });

      expect(request.mock.calls[0][1]).toEqual({
        connectionId: 'c1',
        pageId: 'p1',
        op: 'write',
        args: { markdownContent: '# New' },
      });
      expect(pages.update).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    });

    it('writes the stored page when it is not open, and tells the windows', async () => {
      pages.update.mockResolvedValue(storedPage('p2', '# New') as never);

      await expect(
        run(tools().analytics_active_page_write, {
          markdownContent: '# New',
          pageId: 'p2',
        }),
      ).resolves.toEqual({
        success: true,
        applied: true,
        source: 'stored',
        meta: { connectionId: 'c1', pageId: 'p2' },
      });

      expect(pages.update).toHaveBeenCalledWith('c1', 'p2', {
        markdownContent: '# New',
      });
      expect(send).toHaveBeenCalledWith('analyticsPages:changed', {
        connectionId: 'c1',
        pageId: 'p2',
      });
    });

    it('reports the problems of the page on both ways', async () => {
      // A chart that reads a query the page does not have.
      const markdownContent = '<BarChart data={missing} x="a" y="b" />';

      request.mockResolvedValue({ open: true, data: { applied: true } });
      const inEditor = await run(tools().analytics_active_page_write, {
        markdownContent,
      });
      request.mockResolvedValue({ open: false });
      pages.update.mockResolvedValue(
        storedPage('p1', markdownContent) as never,
      );
      const inStore = await run(tools().analytics_active_page_write, {
        markdownContent,
      });

      expect(inEditor).toMatchObject({
        success: true,
        applied: true,
        source: 'editor',
        hint: 'Fix these page warnings and write the page again.',
      });
      expect(inEditor.pageWarnings).toBeTruthy();
      expect(inStore).toMatchObject({
        source: 'stored',
        pageWarnings: inEditor.pageWarnings,
      });
    });

    it('fails with the error of the editor of a read-only example', async () => {
      request.mockRejectedValue(new Error('"Sales" is a read-only example.'));

      await expect(
        run(tools().analytics_active_page_write, {
          markdownContent: '# New',
          pageId: 'example:sales',
        }),
      ).rejects.toThrow('"Sales" is a read-only example.');
      expect(pages.update).not.toHaveBeenCalled();
    });

    it('never writes an example page that is not open', async () => {
      await expect(
        run(tools().analytics_active_page_write, {
          markdownContent: '# New',
          pageId: 'example:sales',
        }),
      ).resolves.toEqual({
        ok: false,
        error: expect.stringContaining('Example pages are read-only'),
      });
      expect(pages.update).not.toHaveBeenCalled();
      expect(send).not.toHaveBeenCalled();
    });
  });

  describe('analytics_active_page_run', () => {
    it('runs an open page in its window', async () => {
      request.mockResolvedValue({ open: true, data: {} });

      await expect(run(tools().analytics_active_page_run)).resolves.toEqual({
        success: true,
        source: 'editor',
        meta: { connectionId: 'c1', pageId: 'p1' },
      });
      expect(request.mock.calls[0][1]).toMatchObject({ op: 'run' });
      expect(runPage).not.toHaveBeenCalled();
    });

    it('runs the stored page in the background when it is not open', async () => {
      pages.get.mockResolvedValue(
        storedPage('p1', '```sql a\nselect 1\n```') as never,
      );

      await expect(run(tools().analytics_active_page_run)).resolves.toEqual({
        success: true,
        source: 'stored',
        meta: { connectionId: 'c1', pageId: 'p1' },
      });
      expect(runPage).toHaveBeenCalledWith(
        'c1',
        'p1',
        '```sql a\nselect 1\n```',
        expect.any(Function),
      );
    });

    it('asks the user before a block of a stored page that is not a plain read', async () => {
      pages.get.mockResolvedValue(
        storedPage('p1', '```sql a\ndelete from t\n```') as never,
      );
      const ask = TerminalConfirmGate.request as jest.Mock;
      ask.mockResolvedValue(true);
      await run(tools().analytics_active_page_run);
      const confirmWrite = runPage.mock.calls[0][3];

      await expect(confirmWrite('a', 'delete from t')).resolves.toBe(true);
      expect(ask).toHaveBeenCalledWith(
        expect.objectContaining({
          conversationId: 7,
          toolName: 'analytics_active_page_run',
          cwd: 'connection:c1',
          command: expect.stringContaining('delete from t'),
        }),
      );

      ask.mockResolvedValue(false);
      await expect(confirmWrite('a', 'delete from t')).resolves.toBe(false);
    });

    it('cannot run an example page that is not open', async () => {
      await expect(
        run(tools().analytics_active_page_run, { pageId: 'example:sales' }),
      ).resolves.toMatchObject({ ok: false });
      expect(runPage).not.toHaveBeenCalled();
    });
  });

  describe('analytics_active_page_get_results', () => {
    const summary = {
      statuses: { a: 'success' },
      errors: { a: null },
      durations: { a: 4 },
      results: { a: { rowCount: 1, columns: ['n'], rowsPreview: [{ n: 1 }] } },
    };

    it('reads what the preview of an open page shows', async () => {
      request.mockResolvedValue({ open: true, data: summary });

      await expect(
        run(tools().analytics_active_page_get_results),
      ).resolves.toEqual({
        success: true,
        source: 'editor',
        ...summary,
        meta: { connectionId: 'c1', pageId: 'p1' },
      });
      expect(lastRunOf).not.toHaveBeenCalled();
    });

    it('reads the last background run of a page that is not open', async () => {
      lastRunOf.mockReturnValue(summary);

      await expect(
        run(tools().analytics_active_page_get_results),
      ).resolves.toEqual({
        success: true,
        source: 'stored',
        ...summary,
        meta: { connectionId: 'c1', pageId: 'p1' },
      });
      expect(lastRunOf).toHaveBeenCalledWith('c1', 'p1');
    });

    it('says so when the page was not run yet, and runs nothing', async () => {
      lastRunOf.mockReturnValue(undefined);

      await expect(
        run(tools().analytics_active_page_get_results),
      ).resolves.toEqual({
        success: true,
        source: 'stored',
        statuses: {},
        errors: {},
        durations: {},
        results: {},
        note: expect.stringContaining('have not been run yet'),
        meta: { connectionId: 'c1', pageId: 'p1' },
      });
      expect(runPage).not.toHaveBeenCalled();
    });
  });

  describe('the stored pages', () => {
    it('lists the pages of the chat connection, or of the one asked for', async () => {
      pages.list.mockResolvedValue([
        storedPage('p1', '```sql orders\nselect 1\n```\n<BarChart />'),
      ] as never);

      await expect(run(tools().analytics_pages_list)).resolves.toEqual([
        {
          id: 'p1',
          title: 'Page p1',
          routePath: '/p1',
          // The folder (section) it is in: the top level
          folder: '',
          connectionId: 'c1',
          createdAt: 'created',
          updatedAt: 'updated',
          sqlBlocks: ['orders'],
          components: ['BarChart'],
        },
      ]);
      expect(pages.list).toHaveBeenLastCalledWith('c1');

      // Another connection than the one the chat is on is no longer refused.
      await run(tools().analytics_pages_list, { connectionId: 'c2' });
      expect(pages.list).toHaveBeenLastCalledWith('c2');
    });

    it('reads a stored page that is not open', async () => {
      pages.get.mockResolvedValue(storedPage('p2', '# Two') as never);

      await expect(
        run(tools().analytics_page_db_read, { pageId: 'p2' }),
      ).resolves.toEqual(storedPage('p2', '# Two'));
      expect(pages.get).toHaveBeenCalledWith('c1', 'p2');
    });

    it('reads the stored copy of the page of the chat too, when it is not open', async () => {
      pages.get.mockResolvedValue(storedPage('p1', '# One') as never);

      await expect(
        run(tools().analytics_page_db_read, { pageId: 'p1' }),
      ).resolves.toMatchObject({ id: 'p1', markdownContent: '# One' });
    });

    it('points to the live content of a page that is open', async () => {
      request.mockResolvedValue({
        open: true,
        data: { markdownContent: '# Live' },
      });

      await expect(
        run(tools().analytics_page_db_read, { pageId: 'p1' }),
      ).resolves.toEqual({
        warning: expect.stringContaining('analytics_active_page_read'),
        activePage: true,
      });
      expect(pages.get).not.toHaveBeenCalled();
    });

    it('reads the stored page when the window cannot be asked', async () => {
      request.mockRejectedValue(new Error('No window is open'));
      pages.get.mockResolvedValue(storedPage('p2', '# Two') as never);

      await expect(
        run(tools().analytics_page_db_read, { pageId: 'p2' }),
      ).resolves.toMatchObject({ id: 'p2' });
    });
  });
});

describe('the Analytics toolset for the AI workspace (Studio agent)', () => {
  const screenTools = [
    'analytics_active_page_read',
    'analytics_active_page_write',
    'analytics_active_page_run',
    'analytics_active_page_get_results',
    'analytics_pages_list',
    'analytics_page_db_read',
  ];

  it('gives the Analytics screen agent the same tools as before', async () => {
    const tools = await analyticsPagesToolset.createTools({
      conversationId: 1,
      connectionId: 'c1',
      pageId: 'p1',
    });
    expect(Object.keys(tools).sort()).toEqual([...screenTools].sort());
  });

  it('adds the create tool for the Studio agent', async () => {
    const tools = await analyticsPagesToolset.createTools({
      conversationId: 1,
      studioAgent: true,
    });
    expect(Object.keys(tools).sort()).toEqual(
      [...screenTools, 'analytics_page_create'].sort(),
    );
  });

  it('has a guide with the page format and the component reference', async () => {
    const guide = await analyticsPagesToolset.guide!({ conversationId: 1 });
    expect(guide).toContain('analytics_page_create');
    expect(guide).toContain('## Analytics Page Format');
    expect(guide).toContain('<Row>');
    expect(guide).toContain(evidenceComponentRef.trim().slice(0, 200));
  });

  it('creates a page with a route no page of the connection has', async () => {
    getAgentContext.mockReturnValue(undefined);
    pages.list.mockResolvedValue([
      { routePath: '/university-overview' },
    ] as any);
    pages.create.mockImplementation(async (connectionId, data) => ({
      id: 'new-page',
      connectionId,
      createdAt: '',
      updatedAt: '',
      ...data,
    }));
    const { analytics_page_create: create } =
      createStudioAnalyticsPageCreateTool(1);

    const result = await (create as any).execute(
      { title: 'University Overview', connectionId: 'c1' },
      { toolCallId: 't', messages: [] },
    );

    expect(pages.create).toHaveBeenCalledWith('c1', {
      title: 'University Overview',
      routePath: '/university-overview-2',
      markdownContent: '---\ntitle: "University Overview"\n---\n',
    });
    expect(send).toHaveBeenCalledWith('analyticsPages:changed', {
      connectionId: 'c1',
      pageId: 'new-page',
    });
    expect(result).toMatchObject({ success: true, pageId: 'new-page' });
  });

  it('creates the page in a folder when one is named', async () => {
    pages.list.mockResolvedValue([storedPage('q4', '# Q4')] as never);
    pages.list.mockResolvedValueOnce([
      { ...storedPage('q4', '# Q4'), routePath: '/sales-reports/q4-review' },
    ] as never);
    pages.create.mockImplementation(async (connectionId, data) => ({
      id: 'new-page',
      connectionId,
      createdAt: '',
      updatedAt: '',
      ...data,
    }));
    const { analytics_page_create: create } =
      createStudioAnalyticsPageCreateTool(1);

    const result = await (create as any).execute(
      { title: 'Q4 Review', folder: 'sales-reports', connectionId: 'c1' },
      { toolCallId: 't', messages: [] },
    );
    expect(pages.create).toHaveBeenCalledWith(
      'c1',
      expect.objectContaining({ routePath: '/sales-reports/q4-review-2' }),
    );
    expect(result).toMatchObject({ success: true });

    // A folder name that cannot be a folder is refused before anything is written.
    pages.create.mockClear();
    await expect(
      (create as any).execute(
        { title: 'X', folder: '../out', connectionId: 'c1' },
        { toolCallId: 't', messages: [] },
      ),
    ).resolves.toMatchObject({ success: false });
    expect(pages.create).not.toHaveBeenCalled();
  });

  it('keeps the file name of a long top-level title within limits', async () => {
    pages.list.mockResolvedValue([] as never);
    pages.create.mockImplementation(async (connectionId, data) => ({
      id: 'new-page',
      connectionId,
      createdAt: '',
      updatedAt: '',
      ...data,
    }));
    const { analytics_page_create: create } =
      createStudioAnalyticsPageCreateTool(1);
    await (create as any).execute(
      { title: 'a'.repeat(121), connectionId: 'c1' },
      { toolCallId: 't', messages: [] },
    );
    const { routePath } = pages.create.mock.calls[0][1];
    expect(routePath.length - 1).toBeLessThanOrEqual(80);
  });

  it('asks for a connection when the chat has none', async () => {
    getAgentContext.mockReturnValue(undefined);
    const { analytics_page_create: create } =
      createStudioAnalyticsPageCreateTool(1);
    await expect(
      (create as any).execute(
        { title: 'X' },
        { toolCallId: 't', messages: [] },
      ),
    ).resolves.toMatchObject({ ok: false });
  });
});

describe('telling the windows which page the assistant worked on', () => {
  const studioTools = () =>
    analyticsPagesToolset.createTools({
      conversationId: 7,
      studioAgent: true,
    }) as Promise<Record<string, any>>;
  const workSent = () =>
    send.mock.calls.filter(([channel]) => channel === 'analytics:agent:worked');

  it('names the page after it was written or run', async () => {
    request.mockResolvedValue({ open: true, data: { applied: true } });
    const tools = await studioTools();

    await run(tools.analytics_active_page_write, { markdownContent: '# New' });
    await run(tools.analytics_active_page_run, { pageId: 'p2' });

    expect(workSent()).toEqual([
      ['analytics:agent:worked', { connectionId: 'c1', pageId: 'p1' }],
      ['analytics:agent:worked', { connectionId: 'c1', pageId: 'p2' }],
    ]);
  });

  it('names the new page after a create, on the connection it was made on', async () => {
    pages.list.mockResolvedValue([] as any);
    pages.create.mockImplementation(async (connectionId, data) => ({
      id: 'new-page',
      connectionId,
      createdAt: '',
      updatedAt: '',
      ...data,
    }));
    const tools = await studioTools();

    await run(tools.analytics_page_create, {
      title: 'Icon page',
      connectionId: 'c3',
    });

    expect(workSent()).toEqual([
      ['analytics:agent:worked', { connectionId: 'c3', pageId: 'new-page' }],
    ]);
  });

  it('says nothing after a read or a call that failed', async () => {
    pages.get.mockResolvedValue(storedPage('p1', '# Stored') as never);
    const tools = await studioTools();

    await run(tools.analytics_active_page_read);
    await run(tools.analytics_active_page_write, {
      markdownContent: '# New',
      pageId: 'example:sales',
    });

    expect(workSent()).toEqual([]);
  });
});

import {
  answerAnalyticsPageRequest,
  registerAnalyticsEditorBridge,
  type AnalyticsEditorBridgeHandlers,
} from '../../../src/extensions/analytics/renderer/analyticsEditorBridge.service';
import { summarizePageResults } from '../../../src/extensions/analytics/shared/pageBridge';

// What a window answers the AI agent about an Analytics page: the editor of
// the page when it is open there, `open: false` at once when it is not.

const editorOf = (
  content: string,
  overrides: Partial<AnalyticsEditorBridgeHandlers> = {},
): jest.Mocked<AnalyticsEditorBridgeHandlers> =>
  ({
    getContent: jest.fn(() => content),
    setContent: jest.fn(),
    runQueries: jest.fn(async () => undefined),
    getResults: jest.fn(() => ({
      statuses: { a: 'success' },
      errors: { a: null },
      durations: { a: 3 },
      results: { a: { rowCount: 1, columns: ['n'], rowsPreview: [{ n: 1 }] } },
    })),
    ...overrides,
  }) as never;

const ask = (
  pageId: string,
  op: 'read' | 'write' | 'run' | 'results',
  args?: { markdownContent?: string },
) => answerAnalyticsPageRequest({ connectionId: 'c1', pageId, op, args });

describe('the Analytics pages that are open in a window', () => {
  it('answers at once that a page is not open', async () => {
    await expect(ask('p1', 'read')).resolves.toEqual({ open: false });
    await expect(ask('p1', 'write')).resolves.toEqual({ open: false });
    await expect(ask('p1', 'run')).resolves.toEqual({ open: false });
    await expect(ask('p1', 'results')).resolves.toEqual({ open: false });
  });

  it('answers for the page of a mounted editor with that editor, until it unmounts', async () => {
    const editor = editorOf('# Live');
    const unregister = registerAnalyticsEditorBridge(
      { connectionId: 'c1', pageId: 'p1' },
      editor,
    );

    await expect(ask('p1', 'read')).resolves.toEqual({
      open: true,
      data: { markdownContent: '# Live' },
    });
    await expect(
      ask('p1', 'write', { markdownContent: '# New' }),
    ).resolves.toEqual({ open: true, data: { applied: true } });
    expect(editor.setContent).toHaveBeenCalledWith('# New');
    await expect(ask('p1', 'run')).resolves.toEqual({ open: true, data: {} });
    expect(editor.runQueries).toHaveBeenCalledTimes(1);
    await expect(ask('p1', 'results')).resolves.toEqual({
      open: true,
      data: editor.getResults(),
    });

    // Another page is not open, nor is the same page id of another connection
    await expect(ask('p2', 'read')).resolves.toEqual({ open: false });
    await expect(
      answerAnalyticsPageRequest({
        connectionId: 'c2',
        pageId: 'p1',
        op: 'read',
      }),
    ).resolves.toEqual({ open: false });

    unregister();
    await expect(ask('p1', 'read')).resolves.toEqual({ open: false });
  });

  it('waits for the queries of the page before it answers a run', async () => {
    let finish: () => void = () => undefined;
    const editor = editorOf('', {
      runQueries: jest.fn(
        () =>
          new Promise<void>((resolve) => {
            finish = resolve;
          }),
      ),
    });
    const unregister = registerAnalyticsEditorBridge(
      { connectionId: 'c1', pageId: 'p1' },
      editor,
    );
    const answered = jest.fn();

    const answer = ask('p1', 'run').then(answered);
    await Promise.resolve();
    expect(answered).not.toHaveBeenCalled();
    finish();
    await answer;
    expect(answered).toHaveBeenCalledWith({ open: true, data: {} });

    unregister();
  });

  it('fails the request with the error of the editor', async () => {
    const unregister = registerAnalyticsEditorBridge(
      { connectionId: 'c1', pageId: 'example:sales' },
      editorOf('', {
        setContent: () => {
          throw new Error('"Sales" is a read-only example.');
        },
      }),
    );

    await expect(
      ask('example:sales', 'write', { markdownContent: '# New' }),
    ).rejects.toThrow('"Sales" is a read-only example.');

    unregister();
  });

  it('keeps the editor that registered last when an older one unmounts after it', async () => {
    const older = editorOf('# Older');
    const newer = editorOf('# Newer');
    const unregisterOlder = registerAnalyticsEditorBridge(
      { connectionId: 'c1', pageId: 'p1' },
      older,
    );
    const unregisterNewer = registerAnalyticsEditorBridge(
      { connectionId: 'c1', pageId: 'p1' },
      newer,
    );

    unregisterOlder();

    await expect(ask('p1', 'read')).resolves.toEqual({
      open: true,
      data: { markdownContent: '# Newer' },
    });
    unregisterNewer();
  });
});

describe('what the agent is shown of the results of a page', () => {
  it('is a count, the columns and the first five rows of each query', () => {
    const rows = Array.from({ length: 7 }, (_, n) => ({
      n,
      label: `row ${n}`,
    }));

    expect(
      summarizePageResults({
        results: { numbers: rows, empty: [], broken: undefined as never },
        statuses: { numbers: 'success', empty: 'success', broken: 'error' },
        errors: { numbers: null, empty: null, broken: 'no such table' },
        durations: { numbers: 9, empty: 1, broken: undefined },
      }),
    ).toEqual({
      statuses: { numbers: 'success', empty: 'success', broken: 'error' },
      errors: { numbers: null, empty: null, broken: 'no such table' },
      durations: { numbers: 9, empty: 1, broken: undefined },
      results: {
        numbers: {
          rowCount: 7,
          columns: ['n', 'label'],
          rowsPreview: rows.slice(0, 5),
        },
        empty: { rowCount: 0, columns: [], rowsPreview: [] },
        broken: { rowCount: 0, columns: [], rowsPreview: [] },
      },
    });
  });
});

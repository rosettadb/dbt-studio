import {
  answerSqlEditorRequest,
  registerQueryResultBridge,
  registerSqlEditorBridge,
} from '../../../src/extensions/sql/renderer/editorBridge.service';
import { QueryResultStore } from '../../../src/extensions/sql/renderer/queryResultStore';
import { appendStatement } from '../../../src/extensions/sql/shared/editorBridge';

const editorOf = (initial: string) => {
  const editor = {
    content: initial,
    ran: [] as Array<string | undefined>,
    getContent: () => editor.content,
    setContent: (next: string) => {
      editor.content = next;
    },
    runQuery: (query?: string) => {
      editor.ran.push(query);
    },
  };
  return editor;
};

describe('the SQL editors of a window, as the agents reach them', () => {
  afterEach(() => QueryResultStore.clearAll());

  it('says at once that no editor is open for a connection', async () => {
    await expect(
      answerSqlEditorRequest({ op: 'read', connectionId: 'c1' }),
    ).resolves.toEqual({ open: false });
    await expect(
      answerSqlEditorRequest({
        op: 'run',
        connectionId: 'c1',
        args: { sql: 'select 1' },
      }),
    ).resolves.toEqual({ open: false });
  });

  it('reads and replaces the text of the editor of the connection, not of another one', async () => {
    const first = editorOf('select 1');
    const second = editorOf('select 2');
    const closeFirst = registerSqlEditorBridge('c1', first);
    const closeSecond = registerSqlEditorBridge('c2', second);

    await expect(
      answerSqlEditorRequest({ op: 'read', connectionId: 'c2' }),
    ).resolves.toEqual({ open: true, data: { content: 'select 2' } });

    await expect(
      answerSqlEditorRequest({
        op: 'write',
        connectionId: 'c1',
        args: { content: 'select 10' },
      }),
    ).resolves.toEqual({ open: true, data: { applied: true } });
    expect(first.content).toBe('select 10');
    expect(second.content).toBe('select 2');

    closeFirst();
    await expect(
      answerSqlEditorRequest({ op: 'read', connectionId: 'c1' }),
    ).resolves.toEqual({ open: false });
    closeSecond();
  });

  it('keeps the newer editor when an older one of the same connection unmounts late', async () => {
    const older = editorOf('old');
    const newer = editorOf('new');
    const closeOlder = registerSqlEditorBridge('c1', older);
    const closeNewer = registerSqlEditorBridge('c1', newer);
    closeOlder();

    await expect(
      answerSqlEditorRequest({ op: 'read', connectionId: 'c1' }),
    ).resolves.toEqual({ open: true, data: { content: 'new' } });
    closeNewer();
  });

  it('appends a statement the agent runs, once, and keeps what the user wrote', async () => {
    const editor = editorOf('select * from users;');
    const close = registerSqlEditorBridge('c1', editor);

    await expect(
      answerSqlEditorRequest({
        op: 'show',
        connectionId: 'c1',
        args: { sql: 'select count(*) from orders;' },
      }),
    ).resolves.toEqual({ open: true, data: { applied: true } });
    expect(editor.content).toBe(
      'select * from users;\n\nselect count(*) from orders',
    );

    // Shown again: it is already there.
    await expect(
      answerSqlEditorRequest({
        op: 'show',
        connectionId: 'c1',
        args: { sql: 'select count(*) from orders' },
      }),
    ).resolves.toEqual({ open: true, data: { applied: false } });
    expect(editor.content).toBe(
      'select * from users;\n\nselect count(*) from orders',
    );
    close();
  });

  it('runs a statement in the editor, like pressing Run', async () => {
    const editor = editorOf('');
    const close = registerSqlEditorBridge('c1', editor);

    await expect(
      answerSqlEditorRequest({
        op: 'run',
        connectionId: 'c1',
        args: { sql: 'select 1' },
      }),
    ).resolves.toEqual({ open: true, data: {} });
    expect(editor.ran).toEqual(['select 1']);
    close();

    // An editor that cannot run leaves the statement to the tool.
    const closeReadOnly = registerSqlEditorBridge('c1', {
      getContent: () => '',
      setContent: () => undefined,
    });
    await expect(
      answerSqlEditorRequest({
        op: 'run',
        connectionId: 'c1',
        args: { sql: 'select 1' },
      }),
    ).resolves.toEqual({ open: false });
    closeReadOnly();
  });

  it('gives the result pane only while the SQL Editor screen is open', async () => {
    QueryResultStore.set('tab-1', {
      status: 'success',
      columns: ['id'],
      rows: [{ id: 1 }, { id: 2 }, { id: 3 }],
      totalRowCount: 3,
      tabId: 'tab-1',
    });

    await expect(
      answerSqlEditorRequest({ op: 'results', args: {} }),
    ).resolves.toEqual({ open: false });

    const close = registerQueryResultBridge();
    await expect(
      answerSqlEditorRequest({ op: 'results', args: { maxRows: 2 } }),
    ).resolves.toMatchObject({
      open: true,
      data: {
        status: 'success',
        rows: [{ id: 1 }, { id: 2 }],
        truncated: true,
        totalRowCount: 3,
      },
    });
    // A tab nothing ran in yet.
    await expect(
      answerSqlEditorRequest({ op: 'results', args: { tabId: 'tab-9' } }),
    ).resolves.toEqual({
      open: true,
      data: {
        status: 'pending',
        columns: [],
        rows: [],
        totalRowCount: 0,
        tabId: 'tab-9',
      },
    });

    close();
    // Closing twice does not count twice.
    close();
    const closeAgain = registerQueryResultBridge();
    await expect(
      answerSqlEditorRequest({ op: 'results', args: {} }),
    ).resolves.toMatchObject({ open: true });
    closeAgain();
    await expect(
      answerSqlEditorRequest({ op: 'results', args: {} }),
    ).resolves.toEqual({ open: false });
  });
});

describe('appendStatement', () => {
  it('is the statement itself in an empty editor', () => {
    expect(appendStatement('', ' select 1; ')).toBe('select 1');
  });

  it('adds the statement after what is there', () => {
    expect(appendStatement('select 1;\n', 'select 2')).toBe(
      'select 1;\n\nselect 2',
    );
  });

  it('leaves the text alone when the statement is in it', () => {
    expect(appendStatement('select 1;\nselect 2;', 'select 2;')).toBe(
      'select 1;\nselect 2;',
    );
  });
});

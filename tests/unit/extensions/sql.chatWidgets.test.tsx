import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import {
  sqlCodeBlockRenderer,
  sqlToolCallWidget,
} from '../../../src/extensions/sql/renderer/sqlChatWidgets';
import {
  ChatPreviewProvider,
  type ChatPreviewHost,
} from '../../../src/renderer/components/chat/chatPreviewPanel';
import type {
  ChatCodeBlockProps,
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
jest.mock('rehype-highlight', () => () => undefined);

// The result pane of the SQL Editor: here it says what it was given.
const mockQueryResult = jest.fn();
jest.mock('../../../src/extensions/sql/renderer/queryResult', () => ({
  QueryResult: (props: {
    results: { data?: Array<Record<string, unknown>>; originalSql?: string };
  }) => {
    mockQueryResult(props);
    const { results } = props;
    return (
      <div data-testid="full-result" data-sql={results.originalSql}>
        {JSON.stringify(results.data)}
      </div>
    );
  },
}));
// The editor of the working copy, as a plain text field.
jest.mock('@monaco-editor/react', () => ({
  __esModule: true,
  default: ({
    value,
    onChange,
  }: {
    value: string;
    onChange: (value: string) => void;
  }) => (
    <textarea
      aria-label="Statement"
      value={value}
      onChange={(event) => onChange(event.target.value)}
    />
  ),
}));

const mockExecute = jest.fn();
jest.mock('../../../src/renderer/services', () => ({
  connectorsServices: {
    executeQueryForConnection: (...args: unknown[]) => mockExecute(...args),
    cancelQuery: jest.fn(async () => undefined),
  },
}));
// The connections and DuckLake instances the user has.
jest.mock('../../../src/extensionApi/studio/controllers', () => ({
  useGetConnections: () => ({
    data: [{ id: 'c1', connection: { name: 'Warehouse', type: 'postgres' } }],
  }),
  useDuckLakeInstances: () => ({ data: [{ id: 'lake1', name: 'Lake' }] }),
}));
const mockSetIsAiWorkspace = jest.fn();
jest.mock('../../../src/renderer/hooks/useAppContext', () => ({
  __esModule: true,
  default: () => ({ setIsAiWorkspace: mockSetIsAiWorkspace }),
}));

// The cards the SQL Editor adds to the full-window chat: a query with Run
// and the way to its tab in the SQL Editor.

let location: ReturnType<typeof useLocation> | undefined;
const LocationProbe = () => {
  location = useLocation();
  return null;
};

const inChat = (card: React.ReactElement) =>
  render(
    <MemoryRouter initialEntries={['/app']}>
      <LocationProbe />
      {card}
    </MemoryRouter>,
  );

const chat = {
  scope: 'studio',
  toolMode: 'agent' as const,
  isStreaming: false,
};

const renderCall = (call: ChatToolCall) => {
  const props: ChatToolWidgetProps = { ...chat, conversationId: 7, call };
  // eslint-disable-next-line react/jsx-props-no-spreading
  return inChat(<sqlToolCallWidget.Component {...props} />);
};

const renderBlock = (lastConnectionId?: string) => {
  const props: ChatCodeBlockProps = {
    ...chat,
    lastConnectionId,
    code: 'select 1',
    language: 'sql',
  };
  // eslint-disable-next-line react/jsx-props-no-spreading
  return inChat(<sqlCodeBlockRenderer.Component {...props} />);
};

const open = () =>
  fireEvent.click(screen.getByRole('button', { name: 'Open in SQL Editor' }));

beforeEach(() => {
  location = undefined;
  mockExecute.mockReset();
  mockQueryResult.mockClear();
  mockSetIsAiWorkspace.mockReset();
});

describe('the card of a query of the assistant', () => {
  it('names the connection, and opens its tab in the SQL Editor with the statement', () => {
    renderCall({
      id: 'call-1',
      toolName: 'studio_sql_query',
      args: { connectionId: 'c1', sql: 'select id from users' },
      result: { ok: true, data: { rows: [] } },
      status: 'done',
    });

    expect(screen.getByText('Warehouse')).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Run' })).toBeTruthy();

    open();

    expect(location?.pathname).toBe('/app/sql');
    expect(location?.state).toEqual({
      open: { connectionId: 'c1', sql: 'select id from users' },
    });
    // From the AI workspace to the IDE
    expect(mockSetIsAiWorkspace).toHaveBeenCalledWith(false);
  });

  it('opens a DuckLake query in the SQL Editor, where it runs: there is no Run on the card', () => {
    renderCall({
      id: 'call-2',
      toolName: 'studio_ducklake_query',
      args: { instanceId: 'lake1', sql: 'select 1' },
      result: { ok: true, data: { rows: [] } },
      status: 'done',
    });

    expect(screen.getByText('Lake')).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull();

    open();

    expect(location?.state).toEqual({
      open: { connectionId: 'ducklake-lake1', sql: 'select 1' },
    });
  });

  it('is left out for a call without a statement', () => {
    const { container } = renderCall({
      id: 'call-3',
      toolName: 'studio_sql_query',
      args: { connectionId: 'c1' },
      status: 'error',
    });

    expect(container.textContent).toBe('');
  });
});

describe('SQL in a code block of an answer', () => {
  it('runs on, and opens with, the connection the conversation last worked on', async () => {
    mockExecute.mockResolvedValue({
      success: true,
      data: [{ n: 1 }],
      fields: [{ name: 'n', type: 'int' }],
      rowCount: 1,
      duration: 3,
    });
    renderBlock('c1');

    expect(screen.getByText('Warehouse')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    // The rows as the SQL Editor shows them, under the card
    expect((await screen.findByTestId('full-result')).textContent).toBe(
      '[{"n":1}]',
    );
    expect(screen.getByText('Your run')).toBeTruthy();
    expect(mockQueryResult).toHaveBeenLastCalledWith(
      expect.objectContaining({
        compact: true,
        exportContext: {
          connectionType: 'postgres',
          connectionId: 'c1',
          originalSql: 'select 1',
        },
      }),
    );
    expect(mockExecute).toHaveBeenCalledTimes(1);
    expect(mockExecute).toHaveBeenCalledWith(
      expect.objectContaining({ connectionId: 'c1', query: 'select 1' }),
    );

    open();

    expect(location?.state).toEqual({
      open: { connectionId: 'c1', sql: 'select 1' },
    });
  });

  it('is the statement only when the conversation used no connection', () => {
    renderBlock();

    expect(screen.getByText(/select 1/u)).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Open in SQL Editor' }),
    ).toBeNull();
  });

  it('is the statement only when that connection is gone', () => {
    renderBlock('deleted');

    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull();
    expect(
      screen.queryByRole('button', { name: 'Open in SQL Editor' }),
    ).toBeNull();
  });
});

describe('a query in the side panel', () => {
  const ASSISTANT_SQL = 'select id from users';
  const call: ChatToolCall = {
    id: 'call-9',
    toolName: 'studio_sql_query',
    args: { connectionId: 'c1', sql: ASSISTANT_SQL },
    result: {
      ok: true,
      output: [
        'Query Results (40 rows total, showing first 1):',
        'Columns: id',
        'Row 1: {"id":7}',
      ].join('\n'),
    },
    status: 'done',
  };

  let target: HTMLElement;
  let host: ChatPreviewHost;
  beforeEach(() => {
    target = document.createElement('div');
    document.body.appendChild(target);
    host = {
      available: true,
      target,
      ownerKey: 'call-9',
      setTarget: jest.fn(),
      show: jest.fn(),
      hide: jest.fn(),
    };
  });
  afterEach(() => target.remove());

  const renderPinned = (value: ChatPreviewHost = host) => {
    const props: ChatToolWidgetProps = { ...chat, conversationId: 7, call };
    return inChat(
      <ChatPreviewProvider value={value}>
        {/* eslint-disable-next-line react/jsx-props-no-spreading */}
        <sqlToolCallWidget.Component {...props} />
      </ChatPreviewProvider>,
    );
  };

  it('is offered on the card, and asks the chat window for the panel', () => {
    renderPinned({ ...host, target: null, ownerKey: null });

    fireEvent.click(
      screen.getByRole('button', { name: 'Open in the side panel' }),
    );

    expect(host.show).toHaveBeenCalledWith('call-9');
  });

  it('starts from what the assistant did: its statement, and the rows it got', () => {
    const { container } = renderPinned();
    const panel = within(target);

    expect(
      (panel.getByLabelText('Statement') as HTMLTextAreaElement).value,
    ).toBe(ASSISTANT_SQL);
    expect(
      panel.getByText(
        'These are the rows the assistant got. Run the statement for the full result.',
      ),
    ).toBeTruthy();
    expect(panel.getByText('7')).toBeTruthy();
    expect(panel.getByText('First 1 of 40 rows')).toBeTruthy();
    // Nothing ran by itself
    expect(mockExecute).not.toHaveBeenCalled();
    // The card keeps the rows of the assistant too
    expect(within(container).getByText('7')).toBeTruthy();
  });

  it('runs the statement the user changed, and leaves the card as the assistant wrote it', async () => {
    mockExecute.mockResolvedValue({
      success: true,
      data: [{ id: 1 }, { id: 2 }],
      fields: [{ name: 'id', type: 'int' }],
      rowCount: 2,
      duration: 4,
    });
    const { container } = renderPinned();
    const panel = within(target);

    fireEvent.change(panel.getByLabelText('Statement'), {
      target: { value: 'select id from users limit 2' },
    });
    fireEvent.click(panel.getByRole('button', { name: 'Run' }));

    const result = await panel.findByTestId('full-result');
    expect(result.textContent).toBe('[{"id":1},{"id":2}]');
    expect(result.getAttribute('data-sql')).toBe(
      'select id from users limit 2',
    );
    expect(mockExecute).toHaveBeenCalledTimes(1);
    expect(mockExecute).toHaveBeenCalledWith(
      expect.objectContaining({
        connectionId: 'c1',
        query: 'select id from users limit 2',
      }),
    );
    // The record of the conversation: the statement and the rows of the
    // assistant, and no result of the user's in it while the panel has it
    expect(within(container).getByText(/select id from users/u)).toBeTruthy();
    expect(within(container).queryByText(/limit 2/u)).toBeNull();
    expect(within(container).getByText('7')).toBeTruthy();
    expect(within(container).queryByTestId('full-result')).toBeNull();
  });

  it('goes back to the statement of the assistant', () => {
    renderPinned();
    const panel = within(target);
    const statement = () =>
      (panel.getByLabelText('Statement') as HTMLTextAreaElement).value;

    expect(
      panel.queryByRole('button', {
        name: "Reset to the assistant's statement",
      }),
    ).toBeNull();

    fireEvent.change(panel.getByLabelText('Statement'), {
      target: { value: 'select 2' },
    });
    fireEvent.click(
      panel.getByRole('button', { name: "Reset to the assistant's statement" }),
    );

    expect(statement()).toBe(ASSISTANT_SQL);
  });

  it('asks before it runs a changed statement that changes data', () => {
    renderPinned();
    const panel = within(target);

    fireEvent.change(panel.getByLabelText('Statement'), {
      target: { value: 'delete from users' },
    });
    fireEvent.click(panel.getByRole('button', { name: 'Run' }));

    expect(
      within(screen.getByRole('dialog')).getByText(/delete from users/u),
    ).toBeTruthy();
    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('opens the statement as the user changed it in the SQL Editor', () => {
    renderPinned();
    const panel = within(target);

    fireEvent.change(panel.getByLabelText('Statement'), {
      target: { value: 'select 2' },
    });
    fireEvent.click(panel.getByRole('button', { name: 'Open in SQL Editor' }));

    expect(location?.state).toEqual({
      open: { connectionId: 'c1', sql: 'select 2' },
    });
  });

  it('shows why a statement failed, and keeps the statement to work on', async () => {
    mockExecute.mockResolvedValue({
      success: false,
      error: 'relation "userz" does not exist',
    });
    renderPinned();
    const panel = within(target);

    fireEvent.click(panel.getByRole('button', { name: 'Run' }));

    expect((await panel.findByRole('alert')).textContent).toBe(
      'relation "userz" does not exist',
    );
    expect(panel.getByLabelText('Statement')).toBeTruthy();
  });
});

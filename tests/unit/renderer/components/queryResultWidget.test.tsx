import React from 'react';
import { act, render, screen } from '@testing-library/react';
import {
  ChatContextProvider,
  chatToolWidgets,
  type ChatContext,
} from '../../../../src/renderer/components/chat/contributions';
import { ToolCallRow } from '../../../../src/renderer/components/chat/ToolCallRow';
import { parseQueryResultText } from '../../../../src/renderer/components/chat/queryResultWidget';

jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);

const RESULT_TEXT = [
  'Query Results (120 rows total, showing first 2):',
  'Columns: id, name',
  '---',
  'Row 1: {"id":1,"name":"Ada"}',
  'Row 2: {"id":2,"name":null}',
  '',
  '[Truncated — 118 more rows not shown. Use maxRows param (max 50) to see more.]',
  '',
  'Duration: 12ms',
].join('\n');

const chatOf = (scope: string): ChatContext => ({
  scope,
  toolMode: 'agent',
  isStreaming: false,
});

const queryCall = (overrides: Record<string, unknown> = {}) => ({
  id: 'call-1',
  toolName: 'studio_sql_query',
  status: 'done' as const,
  args: { sql: 'select id, name from users' },
  result: { ok: true, output: RESULT_TEXT },
  ...overrides,
});

describe('parseQueryResultText', () => {
  it('reads the rows of a result text back into a table', () => {
    expect(parseQueryResultText(RESULT_TEXT)).toEqual({
      columns: ['id', 'name'],
      rows: [
        { id: 1, name: 'Ada' },
        { id: 2, name: null },
      ],
      totalRowCount: 120,
    });
  });

  it('keeps a row the tool cut short as its text', () => {
    const table = parseQueryResultText(
      [
        'Query Results (1 rows total, showing first 1):',
        'Columns: id, body',
        '---',
        'Row 1: {"id":1,"body":"a very long te...',
      ].join('\n'),
    );

    expect(table?.columns).toEqual(['id', 'body']);
    expect(table?.rows).toEqual(['{"id":1,"body":"a very long te...']);
  });

  it('is null for what is not a result with rows', () => {
    expect(
      parseQueryResultText('Query returned 0 rows.\nColumns: id'),
    ).toBeNull();
    expect(
      parseQueryResultText('Command executed successfully (INSERT)'),
    ).toBeNull();
    expect(parseQueryResultText(undefined)).toBeNull();
  });
});

describe('the widgets of tool calls', () => {
  it('shows the rows of a query under the call in the full-window chat', () => {
    render(
      <ChatContextProvider value={chatOf('studio')}>
        <ToolCallRow toolCall={queryCall()} />
      </ChatContextProvider>,
    );

    expect(screen.getByRole('table', { name: 'Query result' })).toBeTruthy();
    expect(screen.getByText('Ada')).toBeTruthy();
    expect(screen.getByText('NULL')).toBeTruthy();
    expect(screen.getByText('First 2 of 120 rows')).toBeTruthy();
  });

  it('leaves them to the result pane next to a screen', () => {
    render(
      <ChatContextProvider value={chatOf('sql')}>
        <ToolCallRow toolCall={queryCall()} />
      </ChatContextProvider>,
    );

    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows no widget for a call that failed or is still running', () => {
    const { rerender } = render(
      <ChatContextProvider value={chatOf('studio')}>
        <ToolCallRow
          toolCall={queryCall({ status: 'error', error: 'syntax error' })}
        />
      </ChatContextProvider>,
    );
    expect(screen.queryByRole('table')).toBeNull();

    rerender(
      <ChatContextProvider value={chatOf('studio')}>
        <ToolCallRow toolCall={queryCall({ status: 'running' })} />
      </ChatContextProvider>,
    );
    expect(screen.queryByRole('table')).toBeNull();
  });

  it('shows the widget an extension registered, with the call and the chat', () => {
    const registration = chatToolWidgets.add({
      id: 'acme.lookup',
      tools: ['acme_lookup'],
      Component: ({ call, scope }) => (
        <span>
          {String(call.args.term)} in {scope}
        </span>
      ),
    });

    try {
      render(
        <ChatContextProvider value={chatOf('project')}>
          <ToolCallRow
            toolCall={{
              id: 'call-2',
              toolName: 'acme_lookup',
              status: 'done',
              args: { term: 'orders' },
              result: { ok: true },
            }}
          />
        </ChatContextProvider>,
      );

      expect(screen.getByText('orders in project')).toBeTruthy();
    } finally {
      act(() => registration.dispose());
    }
  });

  it('keeps the call when its widget throws', () => {
    const errorSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    const registration = chatToolWidgets.add({
      id: 'acme.broken',
      tools: ['acme_broken'],
      Component: () => {
        throw new Error('widget failed');
      },
    });

    try {
      render(
        <ChatContextProvider value={chatOf('project')}>
          <ToolCallRow
            toolCall={{
              id: 'call-3',
              toolName: 'acme_broken',
              status: 'done',
              args: {},
              result: { ok: true },
            }}
          />
        </ChatContextProvider>,
      );

      expect(screen.getByText('Used acme_broken')).toBeTruthy();
    } finally {
      act(() => registration.dispose());
      errorSpy.mockRestore();
    }
  });
});

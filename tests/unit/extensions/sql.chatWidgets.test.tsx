import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, useLocation } from 'react-router-dom';
import {
  sqlCodeBlockRenderer,
  sqlToolCallWidget,
} from '../../../src/extensions/sql/renderer/sqlChatWidgets';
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
    data: [{ id: 'c1', connection: { name: 'Warehouse' } }],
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

    expect(await screen.findByText('Ran in 3ms.')).toBeTruthy();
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

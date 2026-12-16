import React from 'react';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ChatSqlCard } from '../../../../src/renderer/components/chat/ChatSqlCard';
import {
  ChatPreviewProvider,
  type ChatPreviewHost,
} from '../../../../src/renderer/components/chat/chatPreviewPanel';
import { tableOfQueryResponse } from '../../../../src/renderer/components/chat/queryResultWidget';

jest.mock('react-markdown', () => ({
  __esModule: true,
  default: ({ children }: { children: React.ReactNode }) => (
    <span>{children}</span>
  ),
}));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);

const mockExecute = jest.fn();
const mockCancel = jest.fn<Promise<void>, unknown[]>(async () => undefined);
jest.mock('../../../../src/renderer/services', () => ({
  connectorsServices: {
    executeQueryForConnection: (...args: unknown[]) => mockExecute(...args),
    cancelQuery: (...args: unknown[]) => mockCancel(...args),
  },
}));

// The card of a SQL statement in the conversation: the statement, Run on
// its connection, and the rows under it or in the side panel.

const ROWS = {
  success: true,
  data: [
    { id: 1, name: 'Ada' },
    { id: 2, name: null },
  ],
  fields: [
    { name: 'id', type: 'int' },
    { name: 'name', type: 'text' },
  ],
  rowCount: 2,
  duration: 5,
};

beforeEach(() => {
  mockExecute.mockReset();
  mockCancel.mockClear();
});

describe('tableOfQueryResponse', () => {
  it('reads the rows of an answer into a table', () => {
    expect(tableOfQueryResponse(ROWS)).toEqual({
      columns: ['id', 'name'],
      rows: ROWS.data,
      totalRowCount: 2,
    });
  });

  it('is null for an answer without rows', () => {
    expect(tableOfQueryResponse({ data: [], rowCount: 3 })).toBeNull();
    expect(tableOfQueryResponse({})).toBeNull();
  });
});

describe('ChatSqlCard', () => {
  it('has no Run without a connection, and shows the rows it was given', () => {
    render(
      <ChatSqlCard
        cardKey="call-1"
        sql="select id, name from users"
        initialTable={{
          columns: ['id'],
          rows: [{ id: 7 }],
          totalRowCount: 1,
        }}
      />,
    );

    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Copy' })).toBeTruthy();
    expect(screen.getByText('7')).toBeTruthy();
  });

  it('runs the statement on its connection and shows the rows', async () => {
    mockExecute.mockResolvedValue(ROWS);
    render(
      <ChatSqlCard
        cardKey="call-1"
        sql="select id, name from users"
        connectionId="c1"
        subtitle="Sales"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    expect(await screen.findByText('Ada')).toBeTruthy();
    expect(screen.getByText('NULL')).toBeTruthy();
    expect(screen.getByText('Ran in 5ms.')).toBeTruthy();
    expect(mockExecute).toHaveBeenCalledTimes(1);
    expect(mockExecute).toHaveBeenCalledWith({
      connectionId: 'c1',
      query: 'select id, name from users',
      queryId: expect.any(String),
    });
  });

  it('asks before it runs a statement that changes data', async () => {
    mockExecute.mockResolvedValue({
      success: true,
      isCommand: true,
      commandType: 'DELETE',
      rowCount: 3,
      duration: 4,
    });
    render(
      <ChatSqlCard
        cardKey="call-1"
        sql="delete from users"
        connectionId="c1"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    const dialog = screen.getByRole('dialog');
    expect(
      within(dialog).getByText('Run a statement that changes data?'),
    ).toBeTruthy();
    expect(mockExecute).not.toHaveBeenCalled();

    fireEvent.click(within(dialog).getByRole('button', { name: 'Run' }));

    expect(
      await screen.findByText('DELETE ran, 3 row(s) affected in 4ms.'),
    ).toBeTruthy();
    expect(mockExecute).toHaveBeenCalledTimes(1);
  });

  it('runs nothing when the user says no', () => {
    render(
      <ChatSqlCard cardKey="call-1" sql="drop table users" connectionId="c1" />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', {
        name: 'Cancel',
      }),
    );

    expect(mockExecute).not.toHaveBeenCalled();
  });

  it('shows why a statement failed', async () => {
    mockExecute.mockResolvedValue({
      success: false,
      error: 'relation "userz" does not exist',
    });
    render(
      <ChatSqlCard
        cardKey="call-1"
        sql="select * from userz"
        connectionId="c1"
      />,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Run' }));

    expect((await screen.findByRole('alert')).textContent).toBe(
      'relation "userz" does not exist',
    );
  });

  it('moves its rows into the side panel of the full-window chat', () => {
    const target = document.createElement('div');
    document.body.appendChild(target);
    const host: ChatPreviewHost = {
      available: true,
      target: null,
      ownerKey: null,
      setTarget: jest.fn(),
      show: jest.fn(),
      hide: jest.fn(),
    };
    const card = (
      <ChatSqlCard
        cardKey="call-1"
        sql="select id from users"
        initialTable={{ columns: ['id'], rows: [{ id: 7 }], totalRowCount: 1 }}
      />
    );
    const { rerender, container } = render(
      <ChatPreviewProvider value={host}>{card}</ChatPreviewProvider>,
    );

    // Under the statement until the user moves it
    expect(within(container).getByText('7')).toBeTruthy();
    fireEvent.click(
      screen.getByRole('button', { name: 'Show the result in the side panel' }),
    );
    expect(host.show).toHaveBeenCalledWith('call-1');

    // The chat window opened the panel for this card
    rerender(
      <ChatPreviewProvider value={{ ...host, target, ownerKey: 'call-1' }}>
        {card}
      </ChatPreviewProvider>,
    );

    expect(within(target).getByText('7')).toBeTruthy();
    expect(within(container).queryByText('7')).toBeNull();
    expect(
      within(container).getByText('The result is in the side panel.'),
    ).toBeTruthy();
    target.remove();
  });

  it('offers no side panel next to a screen', () => {
    render(
      <ChatSqlCard
        cardKey="call-1"
        sql="select id from users"
        initialTable={{ columns: ['id'], rows: [{ id: 7 }], totalRowCount: 1 }}
      />,
    );

    expect(
      screen.queryByRole('button', {
        name: 'Show the result in the side panel',
      }),
    ).toBeNull();
  });
});

import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { TerminalConfirmBanner } from '../../../../src/renderer/components/chat/TerminalConfirmBanner';
import { ChatLookProvider } from '../../../../src/renderer/components/chat/chatLook';

// What the assistant asks before it runs a command, changes data or
// installs a package, while Autopilot is off.

const request = {
  requestId: 'r1',
  conversationId: 5,
  toolName: 'studio_sql_query',
  command: 'DELETE FROM orders WHERE id = 7',
  cwd: 'connection:warehouse',
};

const names = () =>
  screen.getAllByRole('button').map((button) => button.textContent);

describe('TerminalConfirmBanner', () => {
  it('shows what is about to run and where', () => {
    render(
      <TerminalConfirmBanner
        request={request}
        onAllow={jest.fn()}
        onDeny={jest.fn()}
      />,
    );

    expect(
      screen.getByText('DELETE FROM orders WHERE id = 7'),
    ).toBeInTheDocument();
    expect(screen.getByText('cwd: connection:warehouse')).toBeInTheDocument();
  });

  it('offers Deny, Allow once and Allow for this chat', () => {
    const onAllow = jest.fn();
    const onDeny = jest.fn();
    const onAllowForChat = jest.fn();
    render(
      <TerminalConfirmBanner
        request={{ ...request, allowScope: 'studio_sql_query:warehouse' }}
        onAllow={onAllow}
        onDeny={onDeny}
        onAllowForChat={onAllowForChat}
      />,
    );

    expect(names()).toEqual(['Deny', 'Allow once', 'Allow for this chat']);

    fireEvent.click(screen.getByRole('button', { name: 'Allow once' }));
    expect(onAllow).toHaveBeenCalledTimes(1);
    expect(onAllowForChat).not.toHaveBeenCalled();

    fireEvent.click(
      screen.getByRole('button', { name: 'Allow for this chat' }),
    );
    expect(onAllowForChat).toHaveBeenCalledTimes(1);
    expect(onAllow).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByRole('button', { name: 'Deny' }));
    expect(onDeny).toHaveBeenCalledTimes(1);
  });

  it('offers only Deny and Allow for a request that cannot be allowed for the chat', () => {
    const { rerender } = render(
      <TerminalConfirmBanner
        request={request}
        onAllow={jest.fn()}
        onDeny={jest.fn()}
        onAllowForChat={jest.fn()}
      />,
    );
    expect(names()).toEqual(['Deny', 'Allow']);

    // Or where nothing takes the answer for the chat
    rerender(
      <TerminalConfirmBanner
        request={{ ...request, allowScope: 'studio_sql_query:warehouse' }}
        onAllow={jest.fn()}
        onDeny={jest.fn()}
      />,
    );
    expect(names()).toEqual(['Deny', 'Allow']);
  });

  it('offers the same in the look of the AI workspace', () => {
    const onAllowForChat = jest.fn();
    render(
      <ChatLookProvider value="workspace">
        <TerminalConfirmBanner
          request={{ ...request, allowScope: 'notebook-python' }}
          onAllow={jest.fn()}
          onDeny={jest.fn()}
          onAllowForChat={onAllowForChat}
        />
      </ChatLookProvider>,
    );

    expect(names()).toEqual(['Deny', 'Allow once', 'Allow for this chat']);
    fireEvent.click(
      screen.getByRole('button', { name: 'Allow for this chat' }),
    );
    expect(onAllowForChat).toHaveBeenCalledTimes(1);
  });
});

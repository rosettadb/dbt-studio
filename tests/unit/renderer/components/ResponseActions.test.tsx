import React from 'react';
import { render, screen } from '@testing-library/react';
import { ResponseActions } from '../../../../src/renderer/components/chat/ResponseActions';
import {
  ChatContextProvider,
  chatMessageActions,
} from '../../../../src/renderer/components/chat/contributions';
import type { ChatMessageActionProps } from '../../../../src/renderer/components/chat/contributions';

// ESM-only packages below Studio's own chat registrations; not under test.
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);
jest.mock('../../../../src/renderer/components/chat/FeedbackButtons', () => ({
  FeedbackButtons: () => null,
}));

const Action: React.FC<ChatMessageActionProps> = ({
  scope,
  messageId,
  content,
}) => (
  <span>
    {scope} #{messageId}: {content}
  </span>
);

const chat = { scope: 'sql', toolMode: 'agent' as const, isStreaming: false };

describe('ResponseActions', () => {
  it('shows registered actions under an assistant message only, once it is complete', () => {
    const registrations = [
      chatMessageActions.add({ id: 'test.read', Component: Action }),
      chatMessageActions.add({
        id: 'test.notebooks-only',
        when: (context) => context.scope === 'notebooks',
        Component: () => <span>Only in notebooks</span>,
      }),
    ];
    const message = (role: string, isStreaming = false) => (
      <ChatContextProvider value={chat}>
        <ResponseActions
          content="select 1"
          role={role}
          messageId={12}
          isStreaming={isStreaming}
        />
      </ChatContextProvider>
    );

    const { rerender, unmount } = render(message('assistant'));
    expect(screen.getByText('sql #12: select 1')).toBeTruthy();
    expect(screen.queryByText('Only in notebooks')).toBeNull();

    rerender(message('user'));
    expect(screen.queryByText('sql #12: select 1')).toBeNull();

    rerender(message('assistant', true));
    expect(screen.queryByText('sql #12: select 1')).toBeNull();

    unmount();
    registrations.forEach((registration) => registration.dispose());
  });
});

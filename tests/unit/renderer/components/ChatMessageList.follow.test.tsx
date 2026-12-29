import React from 'react';
import { fireEvent, render, screen } from '@testing-library/react';
import { ChatMessageList } from '../../../../src/renderer/components/chat/ChatMessageList';

// The chat follows new words while the reader is at its end, and stays put
// once they scroll up to read: with the wheel, the keys, the scrollbar or a
// finger on a touch screen.

const mockMessageDrawn = jest.fn();
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-raw', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);
jest.mock('rehype-sanitize', () => () => undefined);
jest.mock('../../../../src/renderer/controllers/chat.controller', () => ({
  useGetChatMessagesWithContext: () => ({
    data: [
      {
        id: 1,
        role: 'user',
        content: 'Show me the orders',
        createdAt: '2026-12-01 10:00:00',
      },
      {
        id: 2,
        role: 'assistant',
        content: 'Here they are.',
        createdAt: '2026-12-01 10:00:05',
      },
    ],
    isLoading: false,
  }),
}));
jest.mock('../../../../src/renderer/controllers/aiSettings.controller', () => ({
  useGetAISettings: () => ({ data: { chat: { autoScrollToLatest: true } } }),
}));
jest.mock('../../../../src/renderer/services/agentEvents.service', () => ({
  subscribeToContextCompacted: () => () => undefined,
}));
jest.mock('../../../../src/renderer/components/chat/MessageRenderer', () => ({
  MessageRenderer: ({ content }: { content: string }) => {
    mockMessageDrawn();
    return <p>{content}</p>;
  },
}));

const scrollTo = (element: HTMLElement, top: number) => {
  Object.defineProperty(element, 'scrollHeight', {
    configurable: true,
    value: 1000,
  });
  Object.defineProperty(element, 'clientHeight', {
    configurable: true,
    value: 400,
  });
  element.scrollTop = top;
  fireEvent.scroll(element);
};

const jumpButton = () =>
  screen.queryByRole('button', { name: 'Jump to the latest message' });

beforeAll(() => {
  Element.prototype.scrollIntoView = jest.fn();
  // jsdom has none; the list watches its size to stay at the end.
  (global as any).ResizeObserver = jest.fn(() => ({
    observe: jest.fn(),
    unobserve: jest.fn(),
    disconnect: jest.fn(),
  }));
});

describe('drawing the chat', () => {
  // Opening a side panel draws the chat window several times.
  it('leaves the messages alone when only the chat around them changes', () => {
    const { rerender } = render(<ChatMessageList sessionId={5} />);
    mockMessageDrawn.mockClear();

    rerender(<ChatMessageList sessionId={5} />);
    expect(mockMessageDrawn).not.toHaveBeenCalled();

    rerender(<ChatMessageList sessionId={6} />);
    expect(mockMessageDrawn).toHaveBeenCalled();
  });
});

describe('following the chat', () => {
  const renderList = () => {
    const view = render(<ChatMessageList sessionId={5} />);
    // The list is the outer box, the one that scrolls.
    return view.container.firstElementChild as HTMLElement;
  };

  it('stops following when a finger scrolls the chat up', () => {
    const list = renderList();
    scrollTo(list, 600);
    expect(jumpButton()).toBeNull();

    fireEvent.touchMove(list);
    scrollTo(list, 300);

    expect(jumpButton()).not.toBeNull();
  });

  it('keeps following when the chat moves up without the reader', () => {
    const list = renderList();
    scrollTo(list, 600);

    scrollTo(list, 300);

    expect(jumpButton()).toBeNull();
  });
});

import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { toast } from 'react-toastify';
import { ChatInputBox } from '../../../../src/renderer/components/chat/ChatInputBox';
import {
  ChatContextProvider,
  chatInputActions,
} from '../../../../src/renderer/components/chat/contributions';
import type { ChatInputActionProps } from '../../../../src/renderer/components/chat/contributions';
import { selectChatImages } from '../../../../src/renderer/services/agent.service';
import {
  MAX_CHAT_IMAGES_PER_MESSAGE,
  type ChatImageAttachment,
} from '../../../../src/types/chatAttachments';

// The provider messages are sent with; none unless a test picks one.
let mockActiveProvider: { id: number } | null = null;

jest.mock('react-toastify', () => ({ toast: { error: jest.fn() } }));
// ESM-only packages below Studio's own chat registrations; not under test.
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);
jest.mock('../../../../src/renderer/services/agent.service', () => ({
  selectChatImages: jest.fn(),
  previewChatImage: jest.fn().mockResolvedValue({ dataUrl: '' }),
  releaseChatImages: jest.fn().mockResolvedValue(undefined),
}));
jest.mock('../../../../src/renderer/controllers/aiSettings.controller', () => ({
  useGetAISettings: () => ({ data: {} }),
}));
jest.mock(
  '../../../../src/renderer/controllers/aiProviders.controller',
  () => ({
    useGetAIProviders: () => ({ data: [] }),
    useGetActiveAIProvider: () => ({ data: mockActiveProvider }),
    useSetActiveAIProvider: () => ({ mutate: jest.fn(), isLoading: false }),
  }),
);
// The slash commands and attachable files have their own test.
jest.mock('../../../../src/renderer/controllers/aiChat.controller', () => ({
  useAiCommands: () => ({ data: [] }),
  useAttachmentKinds: () => ({ data: [] }),
}));
jest.mock('../../../../src/renderer/hooks', () => ({
  useAppContext: () => ({ pendingMessage: null, setPendingMessage: jest.fn() }),
}));
jest.mock('../../../../src/renderer/hooks/useContextManager', () => ({
  useContextManager: () => ({
    additionalFiles: [],
    clearAdditionalFiles: jest.fn(),
  }),
}));
jest.mock('../../../../src/renderer/hooks/useToolMode', () => ({
  useToolMode: () => ({
    isCodeMode: false,
    currentMode: 'chat',
    setToolMode: jest.fn(),
  }),
}));
jest.mock('../../../../src/renderer/hooks/useAutoRenameSession', () => ({
  useAutoRenameSession: () => ({ autoRename: jest.fn() }),
}));
// The editor has its own tests. Here it shows what it is given: its text
// (as the HTML it gets) and how often it was asked to take the focus.
jest.mock('../../../../src/renderer/components/chat/TipTapEditor', () => ({
  TipTapEditor: ({
    value,
    focusRequest,
  }: {
    value: string;
    focusRequest?: number;
  }) => (
    <output aria-label="Editor" data-focus-requests={focusRequest}>
      {value}
    </output>
  ),
}));
jest.mock('../../../../src/renderer/components/chat/FilePickerModal', () => ({
  FilePickerModal: () => null,
}));
jest.mock('../../../../src/renderer/components/chat/ContextTabs', () => ({
  ContextTabs: () => null,
}));
jest.mock('../../../../src/renderer/components/chat/ImageLightbox', () => ({
  ImageLightbox: () => null,
}));
// The mode picker has its own tests (ChatModePicker.test.tsx).
jest.mock('../../../../src/renderer/components/chat/ChatModePicker', () => ({
  ChatModePicker: () => null,
}));

const image: ChatImageAttachment = {
  id: 'image-1',
  conversationId: 1,
  messageId: null,
  name: 'existing.png',
  mediaType: 'image/png',
  byteSize: 100,
  width: 1,
  height: 1,
  createdAt: null,
};

const upload = async () => {
  fireEvent.click(screen.getByRole('button', { name: 'Add context...' }));
  const uploadItem = await screen.findByRole('menuitem', {
    name: 'Upload image',
  });
  await act(async () => {
    fireEvent.click(uploadItem);
  });
};

describe('ChatInputBox image selection', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(selectChatImages).mockReset();
  });

  it.each([
    'Attach at most 3 more images.',
    'Images must be no larger than 5 MiB.',
    'Image dimensions exceed the 20 megapixel limit.',
    'Only PNG, JPEG, and WebP images are supported.',
  ])('shows a rejection and allows retry: %s', async (message) => {
    jest
      .mocked(selectChatImages)
      .mockResolvedValueOnce([image])
      .mockRejectedValueOnce(new Error(message))
      .mockResolvedValueOnce([{ ...image, id: 'image-2', name: 'retry.png' }]);
    render(<ChatInputBox sessionId={1} scope="sql" isStreaming={false} />);

    await upload();
    await screen.findByRole('button', { name: 'Remove existing.png' });
    await upload();
    await waitFor(() => expect(toast.error).toHaveBeenCalledWith(message));
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(1);

    await upload();
    await screen.findByRole('button', { name: 'Remove retry.png' });
    expect(selectChatImages).toHaveBeenLastCalledWith(1, 3);
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(2);
  });

  it('reports the limit when the composer is full without opening the picker', async () => {
    jest.mocked(selectChatImages).mockResolvedValueOnce(
      Array.from({ length: MAX_CHAT_IMAGES_PER_MESSAGE }, (_, index) => ({
        ...image,
        id: `image-${index}`,
        name: `image-${index}.png`,
      })),
    );
    render(<ChatInputBox sessionId={1} scope="sql" isStreaming={false} />);

    await upload();
    await screen.findByRole('button', { name: 'Remove image-3.png' });
    await upload();

    expect(toast.error).toHaveBeenCalledWith(
      'Attach at most 4 images per message.',
    );
    expect(selectChatImages).toHaveBeenCalledTimes(1);
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(4);
  });

  it('keeps cancellation quiet and permits another selection', async () => {
    jest
      .mocked(selectChatImages)
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([image]);
    render(<ChatInputBox sessionId={1} scope="sql" isStreaming={false} />);

    await upload();
    await waitFor(() => expect(selectChatImages).toHaveBeenCalledTimes(1));
    await upload();
    await screen.findByRole('button', { name: 'Remove existing.png' });
    expect(toast.error).not.toHaveBeenCalled();
  });
});

describe('ChatInputBox actions next to the Send button', () => {
  const received: ChatInputActionProps[] = [];
  const Action: React.FC<ChatInputActionProps> = (props) => {
    received.push(props);
    const { send, disabled } = props;
    return (
      <button type="button" disabled={disabled} onClick={() => send('hello')}>
        Say hello
      </button>
    );
  };
  const chat = {
    scope: 'sql',
    conversationId: 1,
    connectionId: 'c1',
    toolMode: 'chat' as const,
    isStreaming: false,
  };

  beforeEach(() => {
    received.length = 0;
    mockActiveProvider = null;
  });

  it('shows a registered action with the context of its chat, and sends what it asks', async () => {
    mockActiveProvider = { id: 7 };
    const onStartStream = jest.fn().mockResolvedValue(true);
    const registration = chatInputActions.add({
      id: 'test.hello',
      Component: Action,
    });
    const { unmount } = render(
      <ChatContextProvider value={chat}>
        <ChatInputBox
          sessionId={1}
          scope="sql"
          isStreaming={false}
          onStartStream={onStartStream}
        />
      </ChatContextProvider>,
    );

    expect(received[0]).toMatchObject({
      scope: 'sql',
      conversationId: 1,
      connectionId: 'c1',
      toolMode: 'chat',
      text: '',
      disabled: false,
    });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Say hello' }));
    });
    await waitFor(() =>
      expect(onStartStream).toHaveBeenCalledWith(
        'hello',
        undefined,
        'chat',
        [],
        [],
      ),
    );

    unmount();
    registration.dispose();
  });

  it('tells the action whether its chat is hidden', () => {
    const registration = chatInputActions.add({
      id: 'test.hello',
      Component: Action,
    });
    const { rerender, unmount } = render(
      <ChatContextProvider value={chat}>
        <ChatInputBox sessionId={1} scope="sql" isStreaming={false} />
      </ChatContextProvider>,
    );
    expect(received[received.length - 1]).toMatchObject({ isHidden: false });

    rerender(
      <ChatContextProvider value={chat}>
        <ChatInputBox sessionId={1} scope="sql" isStreaming={false} isHidden />
      </ChatContextProvider>,
    );

    expect(received[received.length - 1]).toMatchObject({ isHidden: true });
    unmount();
    registration.dispose();
  });

  it('disables the action with the input and hides it where it does not apply', () => {
    const registrations = [
      chatInputActions.add({ id: 'test.hello', Component: Action }),
      chatInputActions.add({
        id: 'test.notebooks-only',
        when: (context) => context.scope === 'notebooks',
        Component: () => <span>Only in notebooks</span>,
      }),
    ];
    const { unmount } = render(
      <ChatContextProvider value={chat}>
        <ChatInputBox
          sessionId={1}
          scope="sql"
          isStreaming={false}
          disabledReason="Select a connection to start AI Agent"
        />
      </ChatContextProvider>,
    );

    expect(screen.getByRole('button', { name: 'Say hello' })).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.queryByText('Only in notebooks')).toBeNull();

    unmount();
    registrations.forEach((registration) => registration.dispose());
  });

  // Dictation: the focus is on the microphone, not in the input.
  describe('an action that works while the input does not have the focus', () => {
    const Dictation: React.FC<ChatInputActionProps> = ({
      text,
      setText,
      send,
    }) => (
      <>
        <button type="button" onClick={() => setText('show me the orders')}>
          Put words in the input
        </button>
        <button type="button" onClick={() => send('show me the orders')}>
          Send words
        </button>
        <output aria-label="Text the action sees">{text}</output>
      </>
    );
    const editor = () => screen.getByLabelText('Editor');

    it('puts its words into the input and gives the input the focus', async () => {
      mockActiveProvider = { id: 7 };
      const registration = chatInputActions.add({
        id: 'test.dictation',
        Component: Dictation,
      });
      const { unmount } = render(
        <ChatContextProvider value={chat}>
          <ChatInputBox sessionId={1} scope="sql" isStreaming={false} />
        </ChatContextProvider>,
      );
      expect(editor()).toHaveTextContent('');
      expect(editor()).toHaveAttribute('data-focus-requests', '0');

      fireEvent.click(
        screen.getByRole('button', { name: 'Put words in the input' }),
      );

      expect(editor()).toHaveTextContent('show me the orders');
      // The words can be typed on, or sent with Enter, without a click
      expect(editor()).toHaveAttribute('data-focus-requests', '1');
      // And the action sees them as the text of the input
      expect(screen.getByLabelText('Text the action sees')).toHaveTextContent(
        'show me the orders',
      );

      unmount();
      registration.dispose();
    });

    it('keeps what it could not send in the input, so the words are not lost', async () => {
      // No AI provider: the chat cannot take a message
      mockActiveProvider = null;
      const onStartStream = jest.fn().mockResolvedValue(true);
      const registration = chatInputActions.add({
        id: 'test.dictation',
        Component: Dictation,
      });
      const { unmount } = render(
        <ChatContextProvider value={chat}>
          <ChatInputBox
            sessionId={1}
            scope="sql"
            isStreaming={false}
            onStartStream={onStartStream}
          />
        </ChatContextProvider>,
      );

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Send words' }));
      });

      await waitFor(() =>
        expect(editor()).toHaveTextContent('show me the orders'),
      );
      expect(editor()).toHaveAttribute('data-focus-requests', '1');
      expect(onStartStream).not.toHaveBeenCalled();

      unmount();
      registration.dispose();
    });

    it('leaves the input empty after what it sent', async () => {
      mockActiveProvider = { id: 7 };
      const onStartStream = jest.fn().mockResolvedValue(true);
      const registration = chatInputActions.add({
        id: 'test.dictation',
        Component: Dictation,
      });
      const { unmount } = render(
        <ChatContextProvider value={chat}>
          <ChatInputBox
            sessionId={1}
            scope="sql"
            isStreaming={false}
            onStartStream={onStartStream}
          />
        </ChatContextProvider>,
      );

      await act(async () => {
        fireEvent.click(screen.getByRole('button', { name: 'Send words' }));
      });

      await waitFor(() =>
        expect(onStartStream).toHaveBeenCalledWith(
          'show me the orders',
          undefined,
          'chat',
          [],
          [],
        ),
      );
      expect(editor()).toHaveTextContent('');
      expect(editor()).toHaveAttribute('data-focus-requests', '0');

      unmount();
      registration.dispose();
    });
  });

  it('shows nothing more once the action is removed', () => {
    chatInputActions.add({ id: 'test.hello', Component: Action }).dispose();
    render(<ChatInputBox sessionId={1} scope="sql" isStreaming={false} />);

    expect(screen.queryByRole('button', { name: 'Say hello' })).toBeNull();
  });
});

describe('ChatInputBox in a narrow side panel', () => {
  it('shortens the model name before the context ring and Send leave the row', () => {
    mockActiveProvider = null;
    render(
      <ChatInputBox
        sessionId={1}
        scope="sql"
        isStreaming={false}
        onStartStream={jest.fn()}
      />,
    );

    const name = screen.getByText('No AI Provider');
    // The name is cut with "…" inside its chip, and the chip may get
    // narrower than the name: what comes after it keeps its room.
    expect(name).toHaveStyle({
      overflow: 'hidden',
      textOverflow: 'ellipsis',
      whiteSpace: 'nowrap',
    });
    expect(getComputedStyle(name.parentElement!).minWidth).toMatch(/^0(px)?$/);
    expect(screen.getByRole('button', { name: 'Send message' })).toBeTruthy();
  });
});

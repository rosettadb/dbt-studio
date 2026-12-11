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
  chatCommands,
} from '../../../../src/renderer/components/chat/contributions';
import type { ChatCommandContext } from '../../../../src/renderer/components/chat/contributions';
import {
  resolveAiCommandPrompt,
  selectAttachments,
} from '../../../../src/renderer/services/aiChat.service';
import {
  matchSlashCommands,
  parseSlashCommand,
  slashQueryOfHtml,
} from '../../../../src/renderer/components/chat/slashCommands';
import {
  MAX_CHAT_ATTACHMENTS_PER_MESSAGE,
  type ChatTextAttachment,
} from '../../../../src/types/chatAttachments';

// What the main process has for the chat; a test fills these in.
let mockMainCommands: Array<{
  name: string;
  description: string;
  argumentHint?: string;
  source: string;
}> = [];
let mockAttachmentKinds: Array<{
  id: string;
  label: string;
  extensions: string[];
}> = [];
let mockActiveProvider: { id: number } | null = { id: 7 };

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
jest.mock('../../../../src/renderer/services/aiChat.service', () => ({
  resolveAiCommandPrompt: jest.fn(),
  selectAttachments: jest.fn(),
  ipcErrorMessage: (error: unknown, fallback: string) =>
    error instanceof Error ? error.message : fallback,
}));
jest.mock('../../../../src/renderer/controllers/aiChat.controller', () => ({
  useAiCommands: (_scope: string, enabled: boolean) => ({
    data: enabled ? mockMainCommands : undefined,
  }),
  useAttachmentKinds: () => ({ data: mockAttachmentKinds }),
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
// A plain text box in place of the editor: it hands every key to
// `onKeyDown` first, as the editor does, and sends on Enter.
jest.mock('../../../../src/renderer/components/chat/TipTapEditor', () => {
  const ReactInMock = jest.requireActual('react');
  return {
    TipTapEditor: ({ value, onChange, onSubmit, onKeyDown, disabled }: any) => {
      const holder = document.createElement('div');
      holder.innerHTML = value || '';
      return ReactInMock.createElement('textarea', {
        'aria-label': 'Message',
        disabled,
        value: holder.textContent || '',
        onChange: (event: any) =>
          onChange(event.target.value ? `<p>${event.target.value}</p>` : ''),
        onKeyDown: (event: any) => {
          if (onKeyDown?.(event.nativeEvent)) return;
          if (event.key === 'Enter' && !event.shiftKey) onSubmit?.();
        },
      });
    },
  };
});
jest.mock('../../../../src/renderer/components/chat/FilePickerModal', () => ({
  FilePickerModal: () => null,
}));
jest.mock('../../../../src/renderer/components/chat/ContextTabs', () => ({
  ContextTabs: () => null,
}));
jest.mock('../../../../src/renderer/components/chat/ImageLightbox', () => ({
  ImageLightbox: () => null,
}));
// The Autopilot switch has its own tests (AutopilotToggle.test.tsx).
jest.mock('../../../../src/renderer/components/chat/AutopilotToggle', () => ({
  AutopilotToggle: () => null,
}));

const chat = {
  scope: 'sql',
  conversationId: 1,
  connectionId: 'c1',
  toolMode: 'chat' as const,
  isStreaming: false,
};

const renderInput = (onStartStream = jest.fn().mockResolvedValue(true)) => {
  render(
    <ChatContextProvider value={chat}>
      <ChatInputBox
        sessionId={1}
        scope="sql"
        isStreaming={false}
        onStartStream={onStartStream}
      />
    </ChatContextProvider>,
  );
  return onStartStream;
};

const input = () => screen.getByLabelText('Message') as HTMLTextAreaElement;
const type = (text: string) =>
  fireEvent.change(input(), { target: { value: text } });
const press = async (key: string) => {
  await act(async () => {
    fireEvent.keyDown(input(), { key });
  });
};
const listed = () =>
  screen.queryAllByRole('menuitem').map((item) => item.textContent);

describe('slash commands: what is typed', () => {
  it('knows that a command name is being typed', () => {
    expect(slashQueryOfHtml('<p>/</p>')).toBe('');
    expect(slashQueryOfHtml('<p>/Exp</p>')).toBe('exp');
    // The name is done: its arguments are typed now.
    expect(slashQueryOfHtml('<p>/explain </p>')).toBeNull();
    expect(slashQueryOfHtml('<p>/explain this</p>')).toBeNull();
    expect(slashQueryOfHtml('<p>see /explain</p>')).toBeNull();
    expect(slashQueryOfHtml('<p>/explain</p><p>more</p>')).toBeNull();
    expect(slashQueryOfHtml('<p>/explain<br>more</p>')).toBeNull();
    expect(slashQueryOfHtml('<p>plain</p>')).toBeNull();
    expect(slashQueryOfHtml('')).toBeNull();
  });

  it('takes a typed command apart', () => {
    expect(parseSlashCommand('/Explain  this query ')).toEqual({
      name: 'explain',
      args: 'this query',
    });
    expect(parseSlashCommand('/new')).toEqual({ name: 'new', args: '' });
    expect(parseSlashCommand('/docs:summarize page=home')).toEqual({
      name: 'docs:summarize',
      args: 'page=home',
    });
    expect(parseSlashCommand('explain /this')).toBeNull();
    expect(parseSlashCommand('/')).toBeNull();
  });

  it('matches by the start of the name first, then anywhere in it, once per name', () => {
    const commands = [
      { name: 'code-review', description: '' },
      { name: 'review', description: 'the first' },
      { name: 'review', description: 'the second' },
      { name: 'explain', description: '' },
    ];

    expect(matchSlashCommands(commands, 're')).toEqual([
      { name: 'review', description: 'the first' },
      { name: 'code-review', description: '' },
    ]);
    expect(matchSlashCommands(commands, '').map((c) => c.name)).toEqual([
      'code-review',
      'review',
      'explain',
    ]);
    expect(matchSlashCommands(commands, 'zzz')).toEqual([]);
  });
});

describe('ChatInputBox slash commands', () => {
  const ran: ChatCommandContext[] = [];
  let registration: { dispose: () => void };

  beforeEach(() => {
    jest.clearAllMocks();
    ran.length = 0;
    mockActiveProvider = { id: 7 };
    mockAttachmentKinds = [];
    mockMainCommands = [
      {
        name: 'explain',
        description: 'Explains the query',
        argumentHint: '<what>',
        source: 'extension',
      },
      { name: 'code-review', description: 'Reviews code', source: 'skill' },
    ];
    registration = chatCommands.add({
      id: 'test.clear',
      name: 'clear-editor',
      description: 'Empties the editor',
      when: (context) => context.scope === 'sql',
      run: (context) => {
        ran.push(context);
      },
    });
  });

  afterEach(() => {
    act(() => registration.dispose());
  });

  it('lists the commands of the window and of the main process while a name is typed', () => {
    renderInput();
    expect(listed()).toEqual([]);

    type('/');
    expect(listed()).toEqual([
      '/clear-editorEmpties the editor',
      '/explain<what>Explains the query',
      '/code-reviewReviews code',
    ]);

    type('/e');
    expect(listed()).toEqual([
      '/explain<what>Explains the query',
      '/clear-editorEmpties the editor',
      '/code-reviewReviews code',
    ]);

    type('/explain ');
    expect(listed()).toEqual([]);
    type('no command');
    expect(listed()).toEqual([]);
  });

  it('leaves out a command of the window that is not for this chat', () => {
    act(() => registration.dispose());
    registration = chatCommands.add({
      id: 'test.clear',
      name: 'clear-editor',
      description: 'Empties the editor',
      when: (context) => context.scope === 'notebooks',
      run: jest.fn(),
    });
    renderInput();

    type('/clear');

    expect(listed()).toEqual([]);
  });

  it('moves the mark with the arrows and completes the marked command on Tab', async () => {
    renderInput();
    type('/');

    await press('ArrowDown');
    await press('ArrowDown');
    await press('ArrowDown');
    await press('ArrowUp');
    expect(
      screen.getByRole('menuitem', { name: /code-review/ }).className,
    ).toContain('Mui-selected');

    await press('Tab');

    expect(input().value).toBe('/code-review ');
    expect(listed()).toEqual([]);
  });

  it('closes on Escape until the text changes', async () => {
    renderInput();
    type('/ex');
    expect(listed()).toHaveLength(1);

    await press('Escape');
    expect(listed()).toEqual([]);
    expect(input().value).toBe('/ex');

    type('/exp');
    expect(listed()).toHaveLength(1);
  });

  it('completes a clicked command', () => {
    renderInput();
    type('/');

    fireEvent.click(screen.getByRole('menuitem', { name: /explain/ }));

    expect(input().value).toBe('/explain ');
  });

  it('runs a command of the window in the window, with what was typed after it', async () => {
    const onStartStream = renderInput();
    type('/clear-editor  now please ');

    await press('Enter');

    expect(ran).toHaveLength(1);
    expect(ran[0]).toMatchObject({ ...chat, args: 'now please' });
    expect(input().value).toBe('');
    expect(resolveAiCommandPrompt).not.toHaveBeenCalled();
    expect(onStartStream).not.toHaveBeenCalled();

    // The command can put text into the input, and send a message.
    act(() => ran[0].setText('typed by the command'));
    expect(input().value).toBe('typed by the command');
    await act(async () => ran[0].send('sent by the command'));
    expect(onStartStream).toHaveBeenCalledWith(
      'sent by the command',
      undefined,
      'chat',
      [],
      [],
    );
  });

  it('runs the marked command on Enter while the menu is open', async () => {
    renderInput();
    type('/clear');

    await press('Enter');

    expect(ran).toHaveLength(1);
    expect(ran[0].args).toBe('');
    expect(input().value).toBe('');
  });

  it('reports a command of the window that fails', async () => {
    act(() => registration.dispose());
    registration = chatCommands.add({
      id: 'test.clear',
      name: 'clear-editor',
      description: 'x',
      run: () => {
        throw new Error('The editor is busy');
      },
    });
    const onStartStream = renderInput();
    type('/clear-editor now');

    await press('Enter');

    expect(toast.error).toHaveBeenCalledWith('The editor is busy');
    expect(onStartStream).not.toHaveBeenCalled();
  });

  it('sends the prompt a command of the main process makes', async () => {
    jest
      .mocked(resolveAiCommandPrompt)
      .mockResolvedValue('Explain the join step by step.');
    const onStartStream = renderInput();
    type('/explain the join');

    await press('Enter');

    expect(resolveAiCommandPrompt).toHaveBeenCalledWith('explain', 'the join', {
      scope: 'sql',
      conversationId: 1,
      projectPath: undefined,
      connectionId: 'c1',
      notebookId: undefined,
      pageId: undefined,
    });
    await waitFor(() =>
      expect(onStartStream).toHaveBeenCalledWith(
        'Explain the join step by step.',
        undefined,
        'chat',
        [],
        [],
      ),
    );
    expect(input().value).toBe('');
  });

  it('sends what was typed when the chat has no such command', async () => {
    jest.mocked(resolveAiCommandPrompt).mockResolvedValue(null);
    const onStartStream = renderInput();
    type('/Users/me/query.sql is slow');

    await press('Enter');

    await waitFor(() =>
      expect(onStartStream).toHaveBeenCalledWith(
        '/Users/me/query.sql is slow',
        undefined,
        'chat',
        [],
        [],
      ),
    );
    expect(toast.error).not.toHaveBeenCalled();
  });

  it('reports a command that fails and keeps what was typed', async () => {
    jest
      .mocked(resolveAiCommandPrompt)
      .mockRejectedValue(
        new Error('The command "/explain" has nothing to send'),
      );
    const onStartStream = renderInput();
    type('/explain x');

    await press('Enter');

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'The command "/explain" has nothing to send',
      ),
    );
    expect(onStartStream).not.toHaveBeenCalled();
    expect(input().value).toBe('/explain x');
  });

  it('does not ask the main process without a provider to send with', async () => {
    mockActiveProvider = null;
    const onStartStream = renderInput();
    type('/explain x');

    await press('Enter');

    expect(resolveAiCommandPrompt).not.toHaveBeenCalled();
    expect(onStartStream).not.toHaveBeenCalled();
  });
});

describe('ChatInputBox files attached as text', () => {
  const attachment = (name: string): ChatTextAttachment => ({
    type: 'attachment',
    name,
    description: '3 pages',
    content: `The text of ${name}`,
    metadata: { path: `/docs/${name}`, handlerId: 'acme.pdf', byteSize: 10 },
  });

  const attach = async () => {
    fireEvent.click(screen.getByRole('button', { name: 'Add context...' }));
    const item = await screen.findByRole('menuitem', { name: 'Attach file' });
    await act(async () => {
      fireEvent.click(item);
    });
  };

  beforeEach(() => {
    jest.clearAllMocks();
    mockActiveProvider = { id: 7 };
    mockMainCommands = [];
    mockAttachmentKinds = [
      { id: 'acme.pdf', label: 'PDF documents', extensions: ['pdf'] },
    ];
  });

  it('offers "Attach file" only when an extension reads some kind of file', async () => {
    mockAttachmentKinds = [];
    renderInput();

    fireEvent.click(screen.getByRole('button', { name: 'Add context...' }));

    await screen.findByRole('menuitem', { name: 'Upload image' });
    expect(screen.queryByRole('menuitem', { name: 'Attach file' })).toBeNull();
  });

  it('sends the picked files as context items of the message, once', async () => {
    jest
      .mocked(selectAttachments)
      .mockResolvedValueOnce([attachment('a.pdf'), attachment('b.pdf')]);
    const onStartStream = renderInput();

    await attach();
    await screen.findByRole('button', { name: 'Remove a.pdf' });
    expect(selectAttachments).toHaveBeenCalledWith(
      'sql',
      1,
      MAX_CHAT_ATTACHMENTS_PER_MESSAGE,
    );
    fireEvent.click(screen.getByRole('button', { name: 'Remove a.pdf' }));
    type('Summarize it');
    await press('Enter');

    await waitFor(() =>
      expect(onStartStream).toHaveBeenCalledWith(
        'Summarize it',
        [attachment('b.pdf')],
        'chat',
        [],
        [],
      ),
    );
    // The composer is empty again.
    expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
  });

  it('can be sent without a text, with the Send button', async () => {
    jest.mocked(selectAttachments).mockResolvedValueOnce([attachment('a.pdf')]);
    const onStartStream = renderInput();
    expect(screen.getByRole('button', { name: 'Send message' })).toBeDisabled();

    await attach();
    await screen.findByRole('button', { name: 'Remove a.pdf' });
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Send message' }));
    });

    expect(onStartStream).toHaveBeenCalledWith(
      '',
      [attachment('a.pdf')],
      'chat',
      [],
      [],
    );
  });

  it('keeps one copy of a file picked twice, and asks for no more than fit', async () => {
    jest
      .mocked(selectAttachments)
      .mockResolvedValueOnce([attachment('a.pdf')])
      .mockResolvedValueOnce([attachment('a.pdf'), attachment('b.pdf')]);
    renderInput();

    await attach();
    await screen.findByRole('button', { name: 'Remove a.pdf' });
    await attach();
    await screen.findByRole('button', { name: 'Remove b.pdf' });

    expect(selectAttachments).toHaveBeenLastCalledWith(
      'sql',
      1,
      MAX_CHAT_ATTACHMENTS_PER_MESSAGE - 1,
    );
    expect(screen.getAllByRole('button', { name: /^Remove / })).toHaveLength(2);
  });

  it('shows why a file could not be attached', async () => {
    jest
      .mocked(selectAttachments)
      .mockRejectedValueOnce(
        new Error('scan.pdf: no text was found in the file.'),
      );
    renderInput();

    await attach();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'scan.pdf: no text was found in the file.',
      ),
    );
    expect(screen.queryByRole('button', { name: /^Remove / })).toBeNull();
  });
});

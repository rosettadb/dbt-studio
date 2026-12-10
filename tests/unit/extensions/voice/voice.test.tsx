import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { toast } from 'react-toastify';
import { ExtensionHostRenderer } from '../../../../src/extensionHost/renderer/ExtensionHost.renderer';
import { parseExtensionManifest } from '../../../../src/extensionHost/shared/manifest.shared';
import {
  chatCommands,
  chatHeaderActions,
  chatInputActions,
  chatMessageActions,
} from '../../../../src/renderer/components/chat/contributions/registry';
import { voiceManifest } from '../../../../src/extensions/voice/manifest.shared';
import { voiceRenderer } from '../../../../src/extensions/voice/renderer';
import {
  DictateButton,
  ReadAloudButton,
  VoiceModeButton,
} from '../../../../src/extensions/voice/renderer/VoiceButtons';
import {
  bindVoice,
  getVoiceState,
  refreshCapabilities,
  setVoiceMode,
} from '../../../../src/extensions/voice/renderer/voice';
import {
  MAX_SPOKEN_CHARS,
  speechTextOf,
} from '../../../../src/extensions/voice/renderer/speechText';
import * as aiSpeechService from '../../../../src/renderer/services/aiSpeech.service';

jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-raw', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);
jest.mock('rehype-sanitize', () => () => undefined);
jest.mock('react-toastify', () => ({
  toast: { info: jest.fn(), error: jest.fn(), success: jest.fn() },
}));
jest.mock('../../../../src/renderer/services/aiSpeech.service', () => ({
  getSpeechCapabilities: jest.fn(),
  transcribeSpeech: jest.fn(),
  synthesizeSpeech: jest.fn(),
  requestMicrophoneAccess: jest.fn(),
}));

// What the window has for recording and speaking; jsdom has neither.
class FakeRecorder {
  static last: FakeRecorder | undefined;

  state: 'inactive' | 'recording' = 'inactive';

  mimeType = 'audio/webm';

  ondataavailable: ((event: { data: Blob }) => void) | null = null;

  onstop: (() => void) | null = null;

  constructor(public stream: { getTracks: () => Array<{ stop: jest.Mock }> }) {
    FakeRecorder.last = this;
  }

  start() {
    this.state = 'recording';
  }

  stop() {
    this.state = 'inactive';
    this.ondataavailable?.({ data: new Blob(['sound']) });
    this.onstop?.();
  }
}

const track = { stop: jest.fn() };
const spoken: Array<{ text: string; onend?: () => void }> = [];
const speechSynthesisMock = {
  speak: jest.fn((utterance: { text: string; onend?: () => void }) => {
    spoken.push(utterance);
  }),
  cancel: jest.fn(),
};

const speech = aiSpeechService as jest.Mocked<typeof aiSpeechService>;

const fakeApi = () =>
  ({
    ai: {
      speech: {
        capabilities: speech.getSpeechCapabilities,
        transcribe: speech.transcribeSpeech,
        synthesize: speech.synthesizeSpeech,
        requestMicrophone: speech.requestMicrophoneAccess,
      },
    },
  }) as any;

const chat = {
  scope: 'studio',
  toolMode: 'agent' as const,
  isStreaming: false,
  conversationId: 5,
};

const inputProps = (overrides: Record<string, unknown> = {}) => ({
  ...chat,
  text: '',
  setText: jest.fn(),
  send: jest.fn(),
  disabled: false,
  ...overrides,
});

const nextTask = () =>
  act(async () => {
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
  });

describe('speechTextOf', () => {
  it('leaves out code, tables and Markdown marks', () => {
    expect(
      speechTextOf(
        [
          '## Result',
          'The **top** customer is `Ada` ([details](https://x.test)).',
          '```sql',
          'select * from orders',
          '```',
          '| id | name |',
          '| -- | ---- |',
          '- one',
          '1. two',
        ].join('\n'),
      ),
    ).toBe(
      'Result\nThe top customer is Ada (details).\n(code omitted)\none\ntwo',
    );
  });

  it('ends a long answer at a sentence within the limit', () => {
    const text = speechTextOf(`${'A sentence. '.repeat(600)}`);
    expect(text.length).toBeLessThanOrEqual(MAX_SPOKEN_CHARS);
    expect(text.endsWith('.')).toBe(true);
  });
});

describe('Voice extension', () => {
  let unbind: () => void;

  beforeAll(() => {
    (global as any).MediaRecorder = FakeRecorder;
    (global as any).SpeechSynthesisUtterance = class {
      onend?: () => void;

      onerror?: () => void;

      constructor(public text: string) {}
    };
    Object.defineProperty(window, 'speechSynthesis', {
      configurable: true,
      value: speechSynthesisMock,
    });
    Object.defineProperty(navigator, 'mediaDevices', {
      configurable: true,
      value: {
        getUserMedia: jest.fn(async () => ({ getTracks: () => [track] })),
      },
    });
  });

  beforeEach(async () => {
    jest.clearAllMocks();
    spoken.length = 0;
    speech.getSpeechCapabilities.mockResolvedValue({
      transcribe: true,
      synthesize: false,
    });
    speech.requestMicrophoneAccess.mockResolvedValue(true);
    speech.transcribeSpeech.mockResolvedValue('show me the orders');
    await act(async () => {
      unbind = bindVoice(fakeApi());
      await refreshCapabilities();
    });
  });

  afterEach(() => act(() => unbind()));

  it('has a valid manifest and adds its pieces to the chat only while it is on', async () => {
    const parsed = parseExtensionManifest(voiceManifest);
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    const description = (state: 'active' | 'disabled') => ({
      id: 'rosetta.voice',
      manifest: parsed.manifest,
      source: 'builtin' as const,
      enabled: state === 'active',
      state,
    });
    const present = () => ({
      input: chatInputActions
        .list()
        .some((item) => item.id === 'voice.dictate'),
      message: chatMessageActions
        .list()
        .some((item) => item.id === 'voice.read-aloud'),
      header: chatHeaderActions.list().some((item) => item.id === 'voice.mode'),
      command: chatCommands.list().some((item) => item.name === 'voice'),
    });
    const host = new ExtensionHostRenderer();
    host.registerBuiltin(voiceManifest, voiceRenderer);

    await act(async () => {
      await host.apply([description('active')]);
    });
    expect(present()).toEqual({
      input: true,
      message: true,
      header: true,
      command: true,
    });

    await act(async () => {
      await host.apply([description('disabled')]);
    });
    expect(present()).toEqual({
      input: false,
      message: false,
      header: false,
      command: false,
    });
  });

  it('shows no microphone when no provider can transcribe', async () => {
    speech.getSpeechCapabilities.mockResolvedValue({
      transcribe: false,
      synthesize: false,
    });
    await act(async () => {
      await refreshCapabilities();
    });

    render(<DictateButton {...inputProps()} />);
    await nextTask();

    expect(screen.queryByRole('button')).toBeNull();
  });

  it('dictates into the message input: one click starts, the next ends', async () => {
    const props = inputProps({ text: 'Please' });
    render(<DictateButton {...props} />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    });
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Stop dictating' }),
      ).toBeTruthy(),
    );
    expect(speech.requestMicrophoneAccess).toHaveBeenCalled();
    expect(getVoiceState().phase).toBe('recording');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Stop dictating' }));
    });
    await waitFor(() =>
      expect(props.setText).toHaveBeenCalledWith('Please show me the orders'),
    );

    expect(props.send).not.toHaveBeenCalled();
    expect(speech.transcribeSpeech.mock.calls[0][0]).toBeInstanceOf(Blob);
    // The microphone is closed again.
    expect(track.stop).toHaveBeenCalled();
    expect(getVoiceState().phase).toBe('idle');
  });

  it('says so when the microphone is not allowed', async () => {
    speech.requestMicrophoneAccess.mockResolvedValue(false);
    render(<DictateButton {...inputProps()} />);

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Dictate' }));
    });

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining('not allowed to use the microphone'),
      ),
    );
    expect(getVoiceState().phase).toBe('idle');
  });

  it('in voice mode sends what was said and reads the answer aloud, once', async () => {
    const props = inputProps();
    const { rerender } = render(
      <>
        <VoiceModeButton {...chat} />
        <DictateButton {...props} />
        <ReadAloudButton {...chat} messageId={10} content="An old answer." />
      </>,
    );

    fireEvent.click(screen.getByRole('button', { name: 'Voice mode' }));
    expect(getVoiceState().voiceMode).toBe(true);

    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Talk (sent when you stop)' }),
      );
    });
    await waitFor(() =>
      expect(
        screen.getByRole('button', { name: 'Stop and send' }),
      ).toBeTruthy(),
    );
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Stop and send' }));
    });
    await waitFor(() =>
      expect(props.send).toHaveBeenCalledWith('show me the orders'),
    );
    expect(props.setText).not.toHaveBeenCalled();

    // The answer arrives: two assistant messages of the same turn.
    rerender(
      <>
        <VoiceModeButton {...chat} />
        <DictateButton {...props} />
        <ReadAloudButton {...chat} messageId={10} content="An old answer." />
        <ReadAloudButton {...chat} messageId={12} content="Looking it up." />
        <ReadAloudButton
          {...chat}
          messageId={13}
          content="There are **42** orders."
        />
      </>,
    );
    await nextTask();

    expect(spoken.map((utterance) => utterance.text)).toEqual([
      'There are 42 orders.',
    ]);
    expect(getVoiceState().speakingMessageId).toBe(13);

    // The voice finishes; nothing is read a second time.
    await act(async () => {
      spoken[0].onend?.();
      await Promise.resolve();
    });
    await nextTask();
    expect(getVoiceState().phase).toBe('idle');
    expect(speechSynthesisMock.speak).toHaveBeenCalledTimes(1);
  });

  it('reads a message aloud on request and stops on the next click', async () => {
    render(
      <ReadAloudButton {...chat} messageId={7} content="Hello *there*." />,
    );

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }));
    });
    expect(spoken[0].text).toBe('Hello there.');

    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Stop reading' }));
    });
    expect(speechSynthesisMock.cancel).toHaveBeenCalled();
    await waitFor(() =>
      expect(screen.getByRole('button', { name: 'Read aloud' })).toBeTruthy(),
    );
  });

  it('turning voice mode off stops what is being read', async () => {
    render(<ReadAloudButton {...chat} messageId={7} content="Hello." />);
    act(() => setVoiceMode(true));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }));
    });

    act(() => setVoiceMode(false));
    await nextTask();

    expect(speechSynthesisMock.cancel).toHaveBeenCalled();
    expect(getVoiceState().voiceMode).toBe(false);
  });
});

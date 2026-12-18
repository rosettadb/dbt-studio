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
  VoiceConversationButton,
} from '../../../../src/extensions/voice/renderer/VoiceButtons';
import {
  bindVoice,
  MAX_RECORDING_MS,
  getVoiceState,
  isVoiceModeOnFor,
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

// Noticing that the speaker stopped talking (or never started) has its own
// tests (silence.test.ts). Here the test says when that happens.
type Verdict = 'silence' | 'no-speech';
let mockStoppedTalking: ((verdict: Verdict) => void) | undefined;
const mockStopSilenceWatch = jest.fn();
const mockWatchForSilence = jest.fn(
  (
    _stream: unknown,
    onVerdict: (verdict: Verdict) => void,
  ): (() => void) | undefined => {
    mockStoppedTalking = onVerdict;
    return mockStopSilenceWatch;
  },
);
jest.mock('../../../../src/extensions/voice/renderer/silence', () => ({
  watchForSilence: (stream: unknown, onVerdict: (verdict: Verdict) => void) =>
    mockWatchForSilence(stream, onVerdict),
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
    mockStoppedTalking = undefined;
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

  const description = (manifest: any, state: 'active' | 'disabled') => ({
    id: 'rosetta.voice',
    manifest,
    source: 'builtin' as const,
    enabled: state === 'active',
    state,
  });

  const activateExtension = async () => {
    const parsed = parseExtensionManifest(voiceManifest);
    if (!parsed.ok) throw new Error(parsed.errors.join('; '));
    const host = new ExtensionHostRenderer();
    host.registerBuiltin(voiceManifest, voiceRenderer);
    await act(async () => {
      await host.apply([description(parsed.manifest, 'active')]);
    });
    return {
      host,
      switchOff: () =>
        act(async () => {
          await host.apply([description(parsed.manifest, 'disabled')]);
        }),
    };
  };

  it('has a valid manifest and adds its pieces to the chat only while it is on', async () => {
    const present = () => ({
      microphone: chatInputActions
        .list()
        .some((item) => item.id === 'voice.dictate'),
      conversation: chatInputActions
        .list()
        .some(
          (item) =>
            item.id === 'voice.conversation' && item.placement === 'send',
        ),
      message: chatMessageActions
        .list()
        .some((item) => item.id === 'voice.read-aloud'),
      command: chatCommands.list().some((item) => item.name === 'voice'),
    });

    const { switchOff } = await activateExtension();
    expect(present()).toEqual({
      microphone: true,
      conversation: true,
      message: true,
      command: true,
    });
    // Voice mode is in the place of Send now, not in the header
    expect(
      chatHeaderActions.list().some((item) => item.id.startsWith('voice.')),
    ).toBe(false);

    await switchOff();
    expect(present()).toEqual({
      microphone: false,
      conversation: false,
      message: false,
      command: false,
    });
  });

  describe('/voice', () => {
    const runVoice = (args: string) =>
      chatCommands
        .list()
        .find((item) => item.name === 'voice')!
        .run({ args, conversationId: 5 } as any);

    it('switches voice mode on and off for the chat', async () => {
      const { switchOff } = await activateExtension();

      await act(async () => {
        await runVoice('on');
      });
      expect(isVoiceModeOnFor(5)).toBe(true);
      expect(isVoiceModeOnFor(6)).toBe(false);

      await act(async () => {
        await runVoice('');
      });
      expect(isVoiceModeOnFor(5)).toBe(false);
      await switchOff();
    });

    it('switches it off only for the chat it is on for', () => {
      act(() => setVoiceMode(true, 5));

      act(() => setVoiceMode(false, 6));
      expect(isVoiceModeOnFor(5)).toBe(true);

      act(() => setVoiceMode(false, 5));
      expect(getVoiceState().voiceMode).toBe(false);
    });

    it('says what is missing when no provider can transcribe', async () => {
      speech.getSpeechCapabilities.mockResolvedValue({
        transcribe: false,
        synthesize: false,
      });
      const { switchOff } = await activateExtension();

      await expect(runVoice('on')).rejects.toThrow(
        /Voice mode needs an AI provider/,
      );
      expect(getVoiceState().voiceMode).toBe(false);
      await switchOff();
    });
  });

  describe('the microphone next to Send: hold to talk', () => {
    const microphone = () => screen.getByRole('button');

    /** Holds Space down on the microphone until it records. */
    const holdDown = async () => {
      await act(async () => {
        fireEvent.keyDown(microphone(), { key: ' ' });
      });
      await waitFor(() => expect(getVoiceState().phase).toBe('recording'));
    };

    /** Long enough to count as talking, not as a tap. */
    const talk = () =>
      act(async () => {
        await new Promise((resolve) => {
          setTimeout(resolve, 320);
        });
      });

    const letGo = () =>
      act(async () => {
        fireEvent.keyUp(microphone(), { key: ' ' });
      });

    it('is not there when no provider can transcribe', async () => {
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

    it('says how it works', () => {
      render(<DictateButton {...inputProps()} />);

      expect(microphone()).toHaveAccessibleName('Hold to talk, let go to send');
    });

    it('records while held and sends what was said, with what was typed, when let go', async () => {
      const props = inputProps({ text: 'Please' });
      render(<DictateButton {...props} />);

      await holdDown();
      expect(speech.requestMicrophoneAccess).toHaveBeenCalled();
      expect(microphone()).toHaveAccessibleName('Let go to send');
      // Letting go ends it, not a pause in the speech
      expect(mockWatchForSilence).not.toHaveBeenCalled();

      await talk();
      await letGo();

      await waitFor(() =>
        expect(props.send).toHaveBeenCalledWith('Please show me the orders'),
      );
      expect(track.stop).toHaveBeenCalled();
      expect(getVoiceState().phase).toBe('idle');
    });

    it('works with Enter as well', async () => {
      const props = inputProps();
      render(<DictateButton {...props} />);

      await act(async () => {
        fireEvent.keyDown(microphone(), { key: 'Enter' });
      });
      await waitFor(() => expect(getVoiceState().phase).toBe('recording'));
      await talk();
      await act(async () => {
        fireEvent.keyUp(microphone(), { key: 'Enter' });
      });

      await waitFor(() =>
        expect(props.send).toHaveBeenCalledWith('show me the orders'),
      );
    });

    it('takes a short tap for no talking: nothing is transcribed or sent', async () => {
      const props = inputProps();
      render(<DictateButton {...props} />);

      await holdDown();
      await letGo();
      await nextTask();

      expect(speech.transcribeSpeech).not.toHaveBeenCalled();
      expect(props.send).not.toHaveBeenCalled();
      expect(getVoiceState().phase).toBe('idle');
    });

    it('keeps the words in the input when another conversation is shown by the time they are transcribed', async () => {
      let giveWords: (words: string) => void = () => undefined;
      speech.transcribeSpeech.mockImplementation(
        () =>
          new Promise<string>((resolve) => {
            giveWords = resolve;
          }),
      );
      const props = inputProps();
      const { rerender } = render(<DictateButton {...props} />);

      await holdDown();
      await talk();
      await letGo();
      await waitFor(() => expect(speech.transcribeSpeech).toHaveBeenCalled());
      rerender(<DictateButton {...props} conversationId={6} />);
      await act(async () => {
        giveWords('show me the orders');
      });

      await waitFor(() =>
        expect(props.setText).toHaveBeenCalledWith('show me the orders'),
      );
      expect(props.send).not.toHaveBeenCalled();
    });

    it('closes the microphone when held too long, and still sends what was said on the release', async () => {
      const timers = jest.spyOn(global, 'setTimeout');
      const props = inputProps();
      render(<DictateButton {...props} />);
      await holdDown();
      const limit = timers.mock.calls.find(
        ([, delay]) => delay === MAX_RECORDING_MS,
      );
      timers.mockRestore();
      expect(limit).toBeDefined();
      track.stop.mockClear();

      act(() => (limit![0] as () => void)());

      expect(track.stop).toHaveBeenCalled();
      expect(FakeRecorder.last?.state).toBe('inactive');
      await talk();
      await letGo();
      await waitFor(() =>
        expect(props.send).toHaveBeenCalledWith('show me the orders'),
      );
    });

    it('drops the recording when another conversation is shown while it is held', async () => {
      const props = inputProps();
      const { rerender } = render(<DictateButton {...props} />);

      await holdDown();
      await talk();
      rerender(<DictateButton {...props} conversationId={6} />);
      await letGo();
      await nextTask();

      expect(getVoiceState().phase).toBe('idle');
      expect(track.stop).toHaveBeenCalled();
      expect(speech.transcribeSpeech).not.toHaveBeenCalled();
      expect(props.send).not.toHaveBeenCalled();
      expect(props.setText).not.toHaveBeenCalled();
    });

    it('lets the microphone go when the recorder cannot start, and works on the next try', async () => {
      const start = jest
        .spyOn(FakeRecorder.prototype, 'start')
        .mockImplementationOnce(() => {
          throw new Error('The recorder is busy');
        });
      const props = inputProps();
      render(<DictateButton {...props} />);

      await act(async () => {
        fireEvent.keyDown(microphone(), { key: ' ' });
      });
      await nextTask();

      expect(track.stop).toHaveBeenCalled();
      expect(getVoiceState().phase).toBe('idle');
      expect(toast.error).toHaveBeenCalledWith('The recorder is busy');

      await act(async () => {
        fireEvent.keyUp(microphone(), { key: ' ' });
      });
      await holdDown();
      expect(getVoiceState().phase).toBe('recording');
      start.mockRestore();
    });

    it('says so when nothing was heard', async () => {
      speech.transcribeSpeech.mockResolvedValue('');
      const props = inputProps();
      render(<DictateButton {...props} />);

      await holdDown();
      await talk();
      await letGo();

      await waitFor(() =>
        expect(toast.info).toHaveBeenCalledWith('Nothing was heard.'),
      );
      expect(props.send).not.toHaveBeenCalled();
    });

    it('says so when the microphone is not allowed', async () => {
      speech.requestMicrophoneAccess.mockResolvedValue(false);
      render(<DictateButton {...inputProps()} />);

      await act(async () => {
        fireEvent.keyDown(microphone(), { key: ' ' });
      });

      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          expect.stringMatching(/not allowed to use the microphone/),
        ),
      );
      expect(getVoiceState().phase).toBe('idle');
    });

    it('drops the recording when the window loses the focus', async () => {
      const props = inputProps();
      render(<DictateButton {...props} />);

      await holdDown();
      await act(async () => {
        fireEvent.blur(microphone());
      });

      expect(getVoiceState().phase).toBe('idle');
      expect(speech.transcribeSpeech).not.toHaveBeenCalled();
    });

    it('closes the microphone when the chat goes away while it is held', async () => {
      const { unmount } = render(<DictateButton {...inputProps()} />);

      await holdDown();
      unmount();

      expect(getVoiceState().phase).toBe('idle');
      expect(track.stop).toHaveBeenCalled();
    });
  });

  describe('the voice conversation, in the place of Send', () => {
    const sendProps = (overrides: Record<string, unknown> = {}) => ({
      ...inputProps(),
      isEmpty: true,
      sendButton: <button type="button">Send</button>,
      size: 32,
      ...overrides,
    });

    const start = async () => {
      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'Start a voice conversation' }),
        );
      });
      await waitFor(() => expect(getVoiceState().phase).toBe('recording'));
    };

    it('leaves Send there when there is something to send, the chat is busy, or nothing can transcribe', async () => {
      const { rerender } = render(
        <VoiceConversationButton {...sendProps({ isEmpty: false })} />,
      );
      expect(screen.getByRole('button', { name: 'Send' })).toBeVisible();

      rerender(<VoiceConversationButton {...sendProps({ disabled: true })} />);
      expect(screen.getByRole('button', { name: 'Send' })).toBeVisible();

      speech.getSpeechCapabilities.mockResolvedValue({
        transcribe: false,
        synthesize: false,
      });
      await act(async () => {
        await refreshCapabilities();
      });
      rerender(<VoiceConversationButton {...sendProps()} />);
      expect(screen.getByRole('button', { name: 'Send' })).toBeVisible();
    });

    it('listens once started, says so, and sends what was said when the speaker stops talking', async () => {
      const props = sendProps();
      render(<VoiceConversationButton {...props} />);

      await start();
      expect(isVoiceModeOnFor(5)).toBe(true);
      expect(mockWatchForSilence).toHaveBeenCalledTimes(1);
      expect(screen.getByRole('status')).toHaveTextContent('Listening…');
      expect(
        screen.getByRole('button', { name: 'End the voice conversation' }),
      ).toBeVisible();

      await act(async () => {
        mockStoppedTalking?.('silence');
      });

      await waitFor(() =>
        expect(props.send).toHaveBeenCalledWith('show me the orders'),
      );
    });

    it('reads the answer aloud, then listens again without a click', async () => {
      const props = sendProps();
      const { rerender } = render(<VoiceConversationButton {...props} />);
      await start();
      await act(async () => {
        mockStoppedTalking?.('silence');
      });
      await waitFor(() => expect(props.send).toHaveBeenCalled());

      // The assistant answers, then is done
      rerender(<VoiceConversationButton {...props} disabled />);
      rerender(<VoiceConversationButton {...props} />);
      render(
        <ReadAloudButton
          {...chat}
          messageId={10}
          content="There are **3** orders."
        />,
      );
      await nextTask();
      await waitFor(() => expect(spoken).toHaveLength(1));
      expect(spoken[0].text).toBe('There are 3 orders.');

      await act(async () => {
        spoken[0].onend?.();
      });

      await waitFor(() => expect(getVoiceState().phase).toBe('recording'));
      expect(speech.requestMicrophoneAccess).toHaveBeenCalledTimes(2);
    });

    it('ends when nothing at all was said', async () => {
      const props = sendProps();
      render(<VoiceConversationButton {...props} />);
      await start();

      await act(async () => {
        mockStoppedTalking?.('no-speech');
      });

      expect(getVoiceState().voiceMode).toBe(false);
      expect(toast.info).toHaveBeenCalledWith(
        'Nothing was heard. The voice conversation has ended.',
      );
      expect(props.send).not.toHaveBeenCalled();
    });

    it('ends with its ✕, and closes the microphone', async () => {
      render(<VoiceConversationButton {...sendProps()} />);
      await start();

      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'End the voice conversation' }),
        );
      });

      expect(getVoiceState().voiceMode).toBe(false);
      expect(getVoiceState().phase).toBe('idle');
      expect(
        screen.getByRole('button', { name: 'Start a voice conversation' }),
      ).toBeVisible();
    });

    it('can still be ended while something is typed or answered, next to Send', async () => {
      act(() => setVoiceMode(true, 5));
      render(<VoiceConversationButton {...sendProps({ isEmpty: false })} />);

      expect(screen.getByRole('button', { name: 'Send' })).toBeVisible();
      await act(async () => {
        fireEvent.click(
          screen.getByRole('button', { name: 'End the voice conversation' }),
        );
      });

      expect(getVoiceState().voiceMode).toBe(false);
      expect(
        screen.queryByRole('button', { name: 'End the voice conversation' }),
      ).toBeNull();
    });

    it('shows Send alone while typing when voice mode is off', () => {
      render(<VoiceConversationButton {...sendProps({ isEmpty: false })} />);

      expect(screen.getByRole('button', { name: 'Send' })).toBeVisible();
      expect(
        screen.queryByRole('button', { name: 'End the voice conversation' }),
      ).toBeNull();
    });

    it('ends, and closes the microphone, when the chat is hidden', async () => {
      const props = sendProps();
      const { rerender } = render(<VoiceConversationButton {...props} />);
      await start();

      rerender(<VoiceConversationButton {...props} isHidden />);

      expect(getVoiceState().voiceMode).toBe(false);
      expect(getVoiceState().phase).toBe('idle');
      expect(track.stop).toHaveBeenCalled();
    });

    it('keeps the words in the input when the conversation was ended before they were transcribed', async () => {
      let giveWords: (words: string) => void = () => undefined;
      speech.transcribeSpeech.mockImplementation(
        () =>
          new Promise<string>((resolve) => {
            giveWords = resolve;
          }),
      );
      const props = sendProps();
      render(<VoiceConversationButton {...props} />);
      await start();
      await act(async () => {
        mockStoppedTalking?.('silence');
      });
      await waitFor(() => expect(speech.transcribeSpeech).toHaveBeenCalled());

      act(() => setVoiceMode(false, 5));
      await act(async () => {
        giveWords('show me the orders');
      });

      await waitFor(() =>
        expect(props.setText).toHaveBeenCalledWith('show me the orders'),
      );
      expect(props.send).not.toHaveBeenCalled();
    });

    it('does not end a new voice conversation for a failure of the one before', async () => {
      let failTranscription: (error: Error) => void = () => undefined;
      speech.transcribeSpeech.mockImplementationOnce(
        () =>
          new Promise<string>((_resolve, reject) => {
            failTranscription = reject;
          }),
      );
      const props = sendProps();
      render(<VoiceConversationButton {...props} />);
      await start();
      await act(async () => {
        mockStoppedTalking?.('silence');
      });
      await waitFor(() => expect(speech.transcribeSpeech).toHaveBeenCalled());

      // Ended, and started again with /voice (its button waits for the
      // words), while the first words are transcribed
      act(() => setVoiceMode(false, 5));
      act(() => setVoiceMode(true, 5));
      await act(async () => {
        failTranscription(new Error('The provider is down'));
      });
      await nextTask();

      expect(isVoiceModeOnFor(5)).toBe(true);
      expect(toast.error).not.toHaveBeenCalled();
    });

    it('ends when the chat goes away', async () => {
      const { unmount } = render(<VoiceConversationButton {...sendProps()} />);
      await start();

      unmount();

      expect(getVoiceState().voiceMode).toBe(false);
      expect(getVoiceState().phase).toBe('idle');
    });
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

  it('does not read an answer of a voice conversation that has ended, also when one starts again', async () => {
    const props = {
      ...inputProps(),
      isEmpty: true,
      sendButton: <button type="button">Send</button>,
      size: 32,
    };
    render(<VoiceConversationButton {...props} />);
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Start a voice conversation' }),
      );
    });
    await waitFor(() => expect(getVoiceState().phase).toBe('recording'));
    await act(async () => {
      mockStoppedTalking?.('silence');
    });
    await waitFor(() => expect(props.send).toHaveBeenCalled());

    // The answer is on screen, and voice mode goes off and on before it
    // is read
    act(() => {
      render(<ReadAloudButton {...chat} messageId={10} content="Old." />);
      setVoiceMode(false, 5);
      setVoiceMode(true, 5);
    });
    await nextTask();

    expect(spoken).toHaveLength(0);
  });

  it('turning voice mode off stops what is being read', async () => {
    render(<ReadAloudButton {...chat} messageId={7} content="Hello." />);
    act(() => setVoiceMode(true, 5));
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: 'Read aloud' }));
    });

    act(() => setVoiceMode(false));
    await nextTask();

    expect(speechSynthesisMock.cancel).toHaveBeenCalled();
    expect(getVoiceState().voiceMode).toBe(false);
  });
});

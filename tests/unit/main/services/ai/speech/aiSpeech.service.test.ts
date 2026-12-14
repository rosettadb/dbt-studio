import { app, systemPreferences } from 'electron';
import MainDatabaseService from '../../../../../../src/main/services/mainDatabase.service';
import { registerAiProvider } from '../../../../../../src/main/services/ai/providers/aiProviders';
import {
  getSpeechCapabilities,
  requestMicrophoneAccess,
  synthesizeSpeech,
  transcribeSpeech,
} from '../../../../../../src/main/services/ai/speech/aiSpeech.service';

jest.mock('electron', () => ({
  app: { isPackaged: true },
  systemPreferences: {
    askForMediaAccess: jest.fn(),
    getMediaAccessStatus: jest.fn(),
  },
}));
jest.mock('../../../../../../src/main/services/mainDatabase.service', () => ({
  __esModule: true,
  default: { getActiveProvider: jest.fn(), getProviders: jest.fn() },
}));
jest.mock('../../../../../../src/main/services/secureStorage.service', () => ({
  __esModule: true,
  default: {
    getAIProviderCredential: jest.fn(async (id: number) => `key-of-${id}`),
  },
}));

const base = {
  createModel: jest.fn(),
  defaultModel: jest.fn(),
  listModels: jest.fn(),
  prepareTest: jest.fn(),
} as any;

const row = (id: number, type: string) => ({ id, type, config: '{}' });
const audio = (bytes: number) => ({
  data: new Uint8Array(bytes),
  mimeType: 'audio/webm',
});

const setProviders = (active: unknown, saved: unknown[]) => {
  (MainDatabaseService.getActiveProvider as jest.Mock).mockResolvedValue(
    active,
  );
  (MainDatabaseService.getProviders as jest.Mock).mockResolvedValue(saved);
};

describe('speech by the AI providers', () => {
  const transcribe = jest.fn();
  const synthesize = jest.fn();
  let removers: Array<() => void> = [];

  beforeEach(() => {
    jest.clearAllMocks();
    transcribe.mockResolvedValue('  show me the orders  ');
    synthesize.mockResolvedValue({
      data: new Uint8Array([1, 2]),
      mimeType: 'audio/mpeg',
    });
    removers = [
      registerAiProvider({ ...base, type: 'test-mute' }),
      registerAiProvider({
        ...base,
        type: 'test-listener',
        speech: { transcribe },
      }),
      registerAiProvider({
        ...base,
        type: 'test-talker',
        speech: { transcribe, synthesize },
      }),
    ];
  });

  afterEach(() => removers.forEach((remove) => remove()));

  it('can do nothing without a provider that has speech', async () => {
    setProviders(row(1, 'test-mute'), [row(1, 'test-mute')]);

    await expect(getSpeechCapabilities()).resolves.toEqual({
      transcribe: false,
      synthesize: false,
    });
    await expect(transcribeSpeech(audio(10))).rejects.toThrow(
      /can turn speech into text/u,
    );
    await expect(synthesizeSpeech({ text: 'Hello' })).rejects.toThrow(
      /can speak text/u,
    );
  });

  it('says what the saved providers can do, each capability on its own', async () => {
    setProviders(row(1, 'test-mute'), [
      row(1, 'test-mute'),
      row(2, 'test-listener'),
    ]);

    await expect(getSpeechCapabilities()).resolves.toEqual({
      transcribe: true,
      synthesize: false,
    });
  });

  it('uses the active provider when it can, with its own key', async () => {
    setProviders(row(3, 'test-talker'), [
      row(2, 'test-listener'),
      row(3, 'test-talker'),
    ]);

    await expect(
      transcribeSpeech({ ...audio(10), language: 'en' }),
    ).resolves.toBe('show me the orders');

    const [context, input] = transcribe.mock.calls[0];
    expect(context.providerId).toBe(3);
    await expect(context.getApiKey()).resolves.toBe('key-of-3');
    expect(input).toMatchObject({ mimeType: 'audio/webm', language: 'en' });
  });

  it('falls back to the first saved provider that can', async () => {
    setProviders(row(1, 'test-mute'), [
      row(1, 'test-mute'),
      row(2, 'test-listener'),
      row(3, 'test-talker'),
    ]);

    await transcribeSpeech(audio(10));
    expect(transcribe.mock.calls[0][0].providerId).toBe(2);

    await expect(synthesizeSpeech({ text: ' Hello ' })).resolves.toEqual({
      data: new Uint8Array([1, 2]),
      mimeType: 'audio/mpeg',
    });
    expect(synthesize.mock.calls[0][0].providerId).toBe(3);
    expect(synthesize.mock.calls[0][1]).toEqual({ text: 'Hello' });
  });

  it('refuses an empty or oversized recording and an empty or oversized text', async () => {
    setProviders(row(3, 'test-talker'), [row(3, 'test-talker')]);

    await expect(transcribeSpeech(audio(0))).rejects.toThrow(
      'The recording is empty.',
    );
    await expect(transcribeSpeech(audio(25 * 1024 * 1024 + 1))).rejects.toThrow(
      /too long to transcribe/u,
    );
    await expect(synthesizeSpeech({ text: '   ' })).rejects.toThrow(
      'There is nothing to speak.',
    );
    await expect(synthesizeSpeech({ text: 'a'.repeat(4001) })).rejects.toThrow(
      /too long to speak/u,
    );
    expect(transcribe).not.toHaveBeenCalled();
    expect(synthesize).not.toHaveBeenCalled();
  });
});

describe('microphone access', () => {
  const platform = process.platform;
  const setPlatform = (value: string) =>
    Object.defineProperty(process, 'platform', { value });

  const setPackaged = (value: boolean) =>
    Object.defineProperty(app, 'isPackaged', { value, configurable: true });

  beforeEach(() => {
    (systemPreferences.askForMediaAccess as jest.Mock).mockReset();
    (systemPreferences.getMediaAccessStatus as jest.Mock).mockReset();
  });
  afterEach(() => {
    setPlatform(platform);
    setPackaged(true);
  });

  it('asks macOS, which shows its dialog the first time', async () => {
    setPlatform('darwin');
    (systemPreferences.getMediaAccessStatus as jest.Mock).mockReturnValue(
      'not-determined',
    );
    (systemPreferences.askForMediaAccess as jest.Mock).mockResolvedValue(false);

    await expect(requestMicrophoneAccess()).resolves.toBe(false);
    expect(systemPreferences.askForMediaAccess).toHaveBeenCalledWith(
      'microphone',
    );
  });

  it('does not put the question for a Studio that is not packaged: macOS would end it', async () => {
    setPlatform('darwin');
    setPackaged(false);
    (systemPreferences.getMediaAccessStatus as jest.Mock).mockReturnValue(
      'not-determined',
    );

    await expect(requestMicrophoneAccess()).resolves.toBe(false);
    expect(systemPreferences.askForMediaAccess).not.toHaveBeenCalled();
  });

  it('uses the answer macOS already has for a Studio that is not packaged', async () => {
    setPlatform('darwin');
    setPackaged(false);
    (systemPreferences.getMediaAccessStatus as jest.Mock).mockReturnValue(
      'granted',
    );
    (systemPreferences.askForMediaAccess as jest.Mock).mockResolvedValue(true);

    await expect(requestMicrophoneAccess()).resolves.toBe(true);
    expect(systemPreferences.askForMediaAccess).toHaveBeenCalledWith(
      'microphone',
    );
  });

  it('reads the privacy setting on Windows', async () => {
    setPlatform('win32');
    (systemPreferences.getMediaAccessStatus as jest.Mock).mockReturnValue(
      'denied',
    );
    await expect(requestMicrophoneAccess()).resolves.toBe(false);

    (systemPreferences.getMediaAccessStatus as jest.Mock).mockReturnValue(
      'granted',
    );
    await expect(requestMicrophoneAccess()).resolves.toBe(true);
  });

  it('leaves it to the window elsewhere', async () => {
    setPlatform('linux');
    await expect(requestMicrophoneAccess()).resolves.toBe(true);
  });
});

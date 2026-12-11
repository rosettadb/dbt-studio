import { openAiSpeech } from '../../../../src/extensions/ai-providers/main/providers/openaiSpeech';

const contextWith = (apiKey: string | null) => ({
  config: {},
  getApiKey: jest.fn(async () => apiKey),
});

describe('OpenAI speech', () => {
  const fetchMock = jest.fn();
  const realFetch = global.fetch;

  beforeEach(() => {
    fetchMock.mockReset();
    global.fetch = fetchMock as unknown as typeof fetch;
  });

  afterAll(() => {
    global.fetch = realFetch;
  });

  it('sends a recording to the transcription API as a file named by its format', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      json: async () => ({ text: 'show me the orders' }),
    });

    const words = await openAiSpeech.transcribe!(contextWith('sk-test'), {
      data: new Uint8Array([1, 2, 3]),
      mimeType: 'audio/webm;codecs=opus',
      language: 'en',
    });

    expect(words).toBe('show me the orders');
    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/audio/transcriptions');
    expect(request.method).toBe('POST');
    expect(request.headers).toEqual({ Authorization: 'Bearer sk-test' });
    const form = request.body as FormData;
    expect(form.get('model')).toBe('whisper-1');
    expect(form.get('language')).toBe('en');
    expect((form.get('file') as File).name).toBe('speech.webm');
  });

  it('returns the audio of a text', async () => {
    fetchMock.mockResolvedValue({
      ok: true,
      arrayBuffer: async () => new Uint8Array([9, 8, 7]).buffer,
    });

    const audio = await openAiSpeech.synthesize!(contextWith('sk-test'), {
      text: 'There are 42 orders.',
    });

    expect(audio).toEqual({
      data: new Uint8Array([9, 8, 7]),
      mimeType: 'audio/mpeg',
    });
    const [url, request] = fetchMock.mock.calls[0];
    expect(url).toBe('https://api.openai.com/v1/audio/speech');
    expect(JSON.parse(request.body)).toEqual({
      model: 'tts-1',
      voice: 'alloy',
      input: 'There are 42 orders.',
    });
  });

  it('asks for a key before it calls, and passes on what OpenAI says went wrong', async () => {
    await expect(
      openAiSpeech.transcribe!(contextWith(null), {
        data: new Uint8Array([1]),
        mimeType: 'audio/webm',
      }),
    ).rejects.toThrow(/No API key configured for openai/u);
    expect(fetchMock).not.toHaveBeenCalled();

    fetchMock.mockResolvedValue({
      ok: false,
      status: 429,
      statusText: 'Too Many Requests',
      json: async () => ({ error: { message: 'Rate limit reached' } }),
    });
    await expect(
      openAiSpeech.synthesize!(contextWith('sk-test'), { text: 'Hello' }),
    ).rejects.toThrow('OpenAI could not speak the text: Rate limit reached');
  });
});

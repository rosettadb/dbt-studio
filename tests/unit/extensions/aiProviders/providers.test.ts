import { createOpenAI } from '@ai-sdk/openai';
import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOllama } from 'ai-sdk-ollama';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type {
  AiProviderContext,
  AiProviderDefinition,
} from '../../../../src/extensionApi/main';
import { builtinAiProviders } from '../../../../src/extensions/ai-providers/main';
import ChatGptAuthService from '../../../../src/extensions/ai-providers/main/chatgpt/chatgptAuth.service';
import { createChatGptModel } from '../../../../src/extensions/ai-providers/main/chatgpt/chatgptModel';

// What each SDK was asked to build: `<sdk>:<api>:<model id>`.
jest.mock('@ai-sdk/openai', () => ({
  createOpenAI: jest.fn(() =>
    Object.assign((id: string) => `openai:responses:${id}`, {
      chat: (id: string) => `openai:chat:${id}`,
    }),
  ),
}));
jest.mock('@ai-sdk/anthropic', () => ({
  createAnthropic: jest.fn(() => (id: string) => `anthropic:${id}`),
}));
jest.mock('@ai-sdk/google', () => ({
  createGoogleGenerativeAI: jest.fn(() => (id: string) => `google:${id}`),
}));
jest.mock('ai-sdk-ollama', () => ({
  createOllama: jest.fn(() => (id: string) => `ollama:${id}`),
}));
jest.mock('@ai-sdk/openai-compatible', () => ({
  createOpenAICompatible: jest.fn(() => (id: string) => `compatible:${id}`),
}));
jest.mock(
  '../../../../src/extensions/ai-providers/main/chatgpt/chatgptModel',
  () => ({ createChatGptModel: jest.fn((_source, id) => `chatgpt:${id}`) }),
);
jest.mock(
  '../../../../src/extensions/ai-providers/main/chatgpt/chatgptAuth.service',
  () => ({
    __esModule: true,
    default: {
      getValidCredential: jest.fn(async () => 'a valid credential'),
      getPendingCredential: jest.fn(async () => 'a pending credential'),
      adoptPendingLogin: jest.fn(async () => undefined),
    },
  }),
);

const providerOf = (type: string): AiProviderDefinition => {
  const found = builtinAiProviders.find((provider) => provider.type === type);
  if (!found) throw new Error(`No provider ${type}`);
  return found;
};

/** The context of a saved provider (id 7), or of one in the dialog. */
const contextOf = (
  config: Record<string, any> = {},
  apiKey: string | null = null,
  saved = true,
) => {
  const getApiKey = jest.fn(async () => apiKey);
  const context: AiProviderContext = {
    ...(saved ? { providerId: 7 } : {}),
    config,
    getApiKey,
  };
  return { context, getApiKey };
};
const run = (
  type: string,
  modelId: string,
  config: Record<string, any> = {},
  apiKey: string | null = null,
) =>
  providerOf(type).createModel({
    ...contextOf(config, apiKey).context,
    providerId: 7,
    modelId,
  });
const prepareTest = (
  type: string,
  config: Record<string, any> = {},
  apiKey: string | null = null,
  credentials: Record<string, any> = {},
) =>
  providerOf(type).prepareTest({
    ...contextOf(config, apiKey, false).context,
    credentials,
  });

const fetchMock = jest.fn();
const answer = (body: unknown, ok = true) => ({
  ok,
  status: ok ? 200 : 500,
  statusText: 'Nope',
  json: async () => body,
});
const requestedUrls = () => fetchMock.mock.calls.map(([url]) => url);
const headersOf = (call = 0) => fetchMock.mock.calls[call]?.[1]?.headers;

beforeEach(() => {
  jest.clearAllMocks();
  global.fetch = fetchMock as any;
  fetchMock.mockReset();
  fetchMock.mockRejectedValue(new Error('offline'));
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => jest.restoreAllMocks());

describe('the providers Studio ships with', () => {
  it('are these seven', () => {
    expect(builtinAiProviders.map((provider) => provider.type)).toEqual([
      'openai',
      'openai-codex',
      'anthropic',
      'gemini',
      'ollama',
      'lmstudio',
      'openai-compatible',
    ]);
  });

  it('need an API key only where they cannot work without one', () => {
    const requires = (type: string, config: Record<string, any> = {}) =>
      providerOf(type).requiresApiKey?.(config) ?? false;

    expect(requires('openai')).toBe(true);
    expect(requires('anthropic')).toBe(true);
    expect(requires('gemini')).toBe(true);
    expect(requires('openai-codex')).toBe(false);
    expect(requires('lmstudio')).toBe(false);
    expect(requires('openai-compatible')).toBe(false);
    // Ollama: only its hosted cloud.
    expect(requires('ollama')).toBe(false);
    expect(requires('ollama', { baseUrl: 'http://10.0.0.5:11434' })).toBe(
      false,
    );
    expect(requires('ollama', { baseUrl: 'https://ollama.com/api' })).toBe(
      true,
    );
  });

  it('have the default models of one-shot completions they always had', () => {
    expect(
      Object.fromEntries(
        builtinAiProviders.map((provider) => [
          provider.type,
          provider.completionModel,
        ]),
      ),
    ).toEqual({
      openai: 'gpt-4.1',
      'openai-codex': 'gpt-5.5',
      anthropic: 'claude-4.1-sonnet-20250815',
      gemini: 'gemini-2.5-flash',
      ollama: 'llama2',
      // Studio's own `gpt-4o`
      lmstudio: undefined,
      'openai-compatible': undefined,
    });
  });

  it('only Ollama removes its stored key when an update sends an empty one', () => {
    expect(
      builtinAiProviders
        .filter((provider) => provider.clearsEmptyApiKey)
        .map((provider) => provider.type),
    ).toEqual(['ollama']);
  });
});

describe('OpenAI', () => {
  const openai = providerOf('openai');

  it('runs on the Chat Completions API with the stored key', async () => {
    await expect(run('openai', 'gpt-4o', {}, 'sk-1')).resolves.toBe(
      'openai:chat:gpt-4o',
    );
    expect(createOpenAI).toHaveBeenCalledWith({ apiKey: 'sk-1' });
  });

  it('cannot run without a key', async () => {
    await expect(run('openai', 'gpt-4o')).rejects.toThrow(
      'No API key configured for openai. Please add credentials in Settings.',
    );
  });

  it('defaults to the newest chat model of the account, and to gpt-4o when the API cannot be read', async () => {
    fetchMock.mockResolvedValue(
      answer({
        data: [
          { id: 'gpt-4o' },
          { id: 'whisper-1' },
          { id: 'o3-mini' },
          { id: 'gpt-5.5' },
        ],
      }),
    );
    await expect(
      openai.defaultModel(contextOf({}, 'sk-1').context),
    ).resolves.toBe('o3-mini');
    expect(requestedUrls()).toEqual(['https://api.openai.com/v1/models']);
    expect(headersOf()).toEqual({ Authorization: 'Bearer sk-1' });

    fetchMock.mockResolvedValue(answer({}, false));
    await expect(
      openai.defaultModel(contextOf({}, 'sk-1').context),
    ).resolves.toBe('gpt-4o');
    // Without a key the API is not even asked.
    fetchMock.mockClear();
    await expect(openai.defaultModel(contextOf().context)).resolves.toBe(
      'gpt-4o',
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('lists the chat models, three known ones when the API fails, none without a key', async () => {
    fetchMock.mockResolvedValue(
      answer({ data: [{ id: 'gpt-4o' }, { id: 'dall-e-3' }, { id: 'gpt-5' }] }),
    );
    await expect(
      openai.listModels(contextOf({}, 'sk-1').context),
    ).resolves.toEqual([
      { id: 'gpt-5', name: 'gpt-5', supportsStreaming: true },
      { id: 'gpt-4o', name: 'gpt-4o', supportsStreaming: true },
    ]);

    fetchMock.mockRejectedValue(new Error('offline'));
    expect(
      (await openai.listModels(contextOf({}, 'sk-1').context)).map(
        (model) => model.id,
      ),
    ).toEqual(['gpt-4.1', 'gpt-4o', 'gpt-4o-mini']);
    await expect(openai.listModels(contextOf().context)).resolves.toEqual([]);
  });

  it('tests a key from the dialog with the first model found', async () => {
    await expect(prepareTest('openai')).resolves.toEqual({
      error: 'No API key provided for openai provider',
    });

    fetchMock.mockResolvedValue(answer({ data: [{ id: 'gpt-5' }] }));
    await expect(prepareTest('openai', {}, 'typed')).resolves.toEqual({
      // As it always was: not through `.chat()` here.
      model: 'openai:responses:gpt-5',
      models: [{ id: 'gpt-5', name: 'gpt-5', supportsStreaming: true }],
    });
    expect(createOpenAI).toHaveBeenCalledWith({ apiKey: 'typed' });

    fetchMock.mockRejectedValue(new Error('offline'));
    expect(await prepareTest('openai', {}, 'typed')).toMatchObject({
      model: 'openai:responses:gpt-4o',
    });
  });

  it('reads the context windows its API reports', async () => {
    fetchMock.mockResolvedValue(
      answer({
        data: [{ id: 'gpt-5', context_window: 400000 }, { id: 'gpt-4o' }],
      }),
    );
    await expect(
      openai.fetchContextWindows?.(contextOf({}, 'sk-1').context),
    ).resolves.toEqual({ 'gpt-5': 400000 });
    await expect(
      openai.fetchContextWindows?.(contextOf().context),
    ).resolves.toEqual({});
  });
});

describe('Anthropic', () => {
  const anthropic = providerOf('anthropic');

  it('runs with the stored key and cannot run without one', async () => {
    await expect(run('anthropic', 'claude-x', {}, 'sk-ant')).resolves.toBe(
      'anthropic:claude-x',
    );
    expect(createAnthropic).toHaveBeenCalledWith({ apiKey: 'sk-ant' });
    await expect(run('anthropic', 'claude-x')).rejects.toThrow(
      'No API key configured for anthropic. Please add credentials in Settings.',
    );
  });

  it('has no models API: a fixed default, a fixed list, and no keystore read for them', async () => {
    const { context, getApiKey } = contextOf({}, 'sk-ant');

    await expect(anthropic.defaultModel(context)).toBe('claude-sonnet-4-6');
    expect(
      (await anthropic.listModels(context)).map((model) => model.id),
    ).toEqual([
      'claude-sonnet-4-6',
      'claude-4.1-sonnet-20250815',
      'claude-3-5-sonnet-20241022',
    ]);
    expect(getApiKey).not.toHaveBeenCalled();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('tests a key from the dialog with its latest model', async () => {
    await expect(prepareTest('anthropic')).resolves.toEqual({
      error: 'No API key provided for anthropic provider',
    });
    expect(await prepareTest('anthropic', {}, 'typed')).toMatchObject({
      model: 'anthropic:claude-sonnet-4-6',
    });
  });
});

describe('Gemini', () => {
  const gemini = providerOf('gemini');
  const listed = {
    models: [
      {
        name: 'models/gemini-2.0-flash',
        displayName: 'Gemini 2.0 Flash',
        inputTokenLimit: 1000000,
        supportedGenerationMethods: ['generateContent'],
      },
      {
        name: 'models/gemini-2.5-pro',
        supportedGenerationMethods: ['generateContent'],
      },
      { name: 'models/embedding-001', supportedGenerationMethods: ['embed'] },
    ],
  };

  it('runs with the stored key and cannot run without one', async () => {
    await expect(run('gemini', 'gemini-x', {}, 'AI-1')).resolves.toBe(
      'google:gemini-x',
    );
    expect(createGoogleGenerativeAI).toHaveBeenCalledWith({ apiKey: 'AI-1' });
    await expect(run('gemini', 'gemini-x')).rejects.toThrow(
      'No API key configured for gemini. Please add credentials in Settings.',
    );
  });

  it('defaults to the newest model its API lists, else gemini-2.5-flash', async () => {
    fetchMock.mockResolvedValue(answer(listed));
    await expect(
      gemini.defaultModel(contextOf({}, 'AI-1').context),
    ).resolves.toBe('gemini-2.5-pro');
    expect(requestedUrls()).toEqual([
      'https://generativelanguage.googleapis.com/v1beta/models?key=AI-1',
    ]);

    fetchMock.mockRejectedValue(new Error('offline'));
    await expect(
      gemini.defaultModel(contextOf({}, 'AI-1').context),
    ).resolves.toBe('gemini-2.5-flash');
  });

  it('lists the models that generate content and reads their context windows', async () => {
    fetchMock.mockResolvedValue(answer(listed));

    await expect(
      gemini.listModels(contextOf({}, 'AI-1').context),
    ).resolves.toEqual([
      {
        id: 'gemini-2.5-pro',
        name: 'gemini-2.5-pro',
        description: undefined,
        supportsStreaming: true,
      },
      {
        id: 'gemini-2.0-flash',
        name: 'Gemini 2.0 Flash',
        description: undefined,
        supportsStreaming: true,
      },
    ]);
    await expect(
      gemini.fetchContextWindows?.(contextOf({}, 'AI-1').context),
    ).resolves.toEqual({ 'gemini-2.0-flash': 1000000 });
    await expect(prepareTest('gemini')).resolves.toEqual({
      error: 'No API key provided for gemini provider',
    });
  });
});

describe('Ollama', () => {
  const ollama = providerOf('ollama');
  const remote = { baseUrl: 'http://10.0.0.5:11434' };
  const hosted = { baseUrl: 'https://ollama.com/api' };

  it('runs a local server without reading the keystore', async () => {
    const { context, getApiKey } = contextOf({}, 'ignored');

    await expect(
      ollama.createModel({ ...context, providerId: 7, modelId: 'llama3.2' }),
    ).resolves.toBe('ollama:llama3.2');
    expect(createOllama).toHaveBeenCalledWith({
      baseURL: 'http://localhost:11434',
    });
    expect(getApiKey).not.toHaveBeenCalled();
  });

  it('sends the stored key as a bearer token to a remote server', async () => {
    await run('ollama', 'llama3.2', remote, 'token');
    expect(createOllama).toHaveBeenCalledWith({
      baseURL: 'http://10.0.0.5:11434',
      headers: { Authorization: 'Bearer token' },
    });

    // A remote server of one's own may need none.
    await run('ollama', 'llama3.2', remote);
    expect(createOllama).toHaveBeenLastCalledWith({
      baseURL: 'http://10.0.0.5:11434',
    });
  });

  it('cannot use ollama.com without a key', async () => {
    await expect(run('ollama', 'llama3.2', hosted)).rejects.toThrow(
      'No API key configured for hosted Ollama. Please add credentials in Settings.',
    );
    await expect(prepareTest('ollama', hosted)).resolves.toEqual({
      error: 'No API key provided for hosted Ollama provider',
    });
    await expect(ollama.listModels(contextOf(hosted).context)).resolves.toEqual(
      [],
    );
  });

  it('defaults to the first installed model, else llama3.2', async () => {
    fetchMock.mockResolvedValue(
      answer({ models: [{ name: 'mistral:7b', size: 4 * 1024 ** 3 }] }),
    );
    await expect(ollama.defaultModel(contextOf().context)).resolves.toBe(
      'mistral:7b',
    );
    expect(requestedUrls()).toEqual(['http://localhost:11434/api/tags']);
    await expect(ollama.listModels(contextOf().context)).resolves.toEqual([
      {
        id: 'mistral:7b',
        name: 'mistral:7b',
        description: 'Size: 4.0GB',
        supportsStreaming: true,
      },
    ]);

    fetchMock.mockRejectedValue(new Error('offline'));
    await expect(ollama.defaultModel(contextOf().context)).resolves.toBe(
      'llama3.2',
    );
    expect(
      (await ollama.listModels(contextOf().context)).map((model) => model.id),
    ).toEqual(['llama3.2', 'llama2', 'mistral']);
  });

  it('counts as connected when the server lists its models', async () => {
    fetchMock.mockResolvedValue(answer({ models: [] }));
    await expect(
      ollama.probe?.(contextOf(remote, 'token').context),
    ).resolves.toBe(true);
    expect(headersOf()).toEqual({ Authorization: 'Bearer token' });

    fetchMock.mockRejectedValue(new Error('offline'));
    await expect(ollama.probe?.(contextOf().context)).resolves.toBe(false);
  });
});

describe('LM Studio and OpenAI-compatible servers', () => {
  const lmStudio = providerOf('lmstudio');
  const compatible = providerOf('openai-compatible');
  const server = { baseUrl: ' https://llm.example.com/v1/ ' };

  it('LM Studio runs on its local server when no Base URL is set; the key is optional', async () => {
    await expect(run('lmstudio', 'qwen')).resolves.toBe('compatible:qwen');
    expect(createOpenAICompatible).toHaveBeenCalledWith({
      name: 'lmstudio',
      baseURL: 'http://localhost:1234/v1',
      includeUsage: true,
    });

    await run('lmstudio', 'qwen', { ...server, includeUsage: false }, 'key');
    expect(createOpenAICompatible).toHaveBeenLastCalledWith({
      name: 'lmstudio',
      baseURL: 'https://llm.example.com/v1/',
      apiKey: 'key',
      includeUsage: false,
    });
  });

  it('an OpenAI-compatible server needs its Base URL', async () => {
    await expect(run('openai-compatible', 'm')).rejects.toThrow(
      'No base URL configured for openai-compatible provider. Please set a Base URL in Settings.',
    );
    await expect(run('openai-compatible', 'm', server, 'key')).resolves.toBe(
      'compatible:m',
    );
    expect(createOpenAICompatible).toHaveBeenLastCalledWith({
      name: 'openai-compatible',
      baseURL: 'https://llm.example.com/v1/',
      apiKey: 'key',
      includeUsage: true,
    });
  });

  it('default to the first model the server lists; only LM Studio has a model to fall back on', async () => {
    fetchMock.mockResolvedValue(answer({ data: [{ id: 'served-1' }] }));
    await expect(
      compatible.defaultModel(contextOf(server, 'key').context),
    ).resolves.toBe('served-1');
    expect(requestedUrls()).toEqual(['https://llm.example.com/v1/models']);
    expect(headersOf()).toEqual({ Authorization: 'Bearer key' });

    fetchMock.mockRejectedValue(new Error('offline'));
    await expect(lmStudio.defaultModel(contextOf().context)).resolves.toBe(
      'llama-3.2-1b',
    );
    await expect(
      compatible.defaultModel(contextOf(server).context),
    ).rejects.toThrow(
      'Failed to discover models for openai-compatible. Please specify a model explicitly.',
    );
    // No Base URL: nothing to ask.
    await expect(compatible.defaultModel(contextOf().context)).rejects.toThrow(
      'Failed to discover models for openai-compatible. Please specify a model explicitly.',
    );
  });

  it('list the models of a saved provider without its key, as they always did', async () => {
    fetchMock.mockResolvedValue(
      answer({ models: [{ name: 'by-name' }, { id: 'by-id', name: 'Named' }] }),
    );
    const { context, getApiKey } = contextOf(server, 'key');

    await expect(compatible.listModels(context)).resolves.toEqual([
      { id: 'by-name', name: 'by-name', supportsStreaming: true },
      { id: 'by-id', name: 'Named', supportsStreaming: true },
    ]);
    expect(headersOf()).toEqual({});
    expect(getApiKey).not.toHaveBeenCalled();

    // No Base URL and no server of its own: nothing to list.
    await expect(compatible.listModels(contextOf().context)).resolves.toEqual(
      [],
    );
    fetchMock.mockRejectedValue(new Error('offline'));
    await expect(lmStudio.listModels(contextOf().context)).resolves.toEqual([]);
    expect(requestedUrls().at(-1)).toBe('http://localhost:1234/v1/models');
  });

  it('test from the dialog with the key typed there, and say what is missing', async () => {
    await expect(prepareTest('openai-compatible')).resolves.toEqual({
      error:
        'No Base URL configured. Please provide a Base URL for this provider.',
    });
    // The server lists nothing and no model was named.
    await expect(prepareTest('openai-compatible', server)).resolves.toEqual({
      error:
        'No model ID available. Please configure a model or ensure the server exposes a /v1/models endpoint.',
    });
    // LM Studio has a model to try anyway.
    expect(await prepareTest('lmstudio')).toMatchObject({
      model: 'compatible:llama-3.2-1b',
      models: [],
    });

    fetchMock.mockResolvedValue(answer({ data: [{ id: 'served-1' }] }));
    await expect(
      prepareTest('openai-compatible', server, 'typed'),
    ).resolves.toEqual({
      model: 'compatible:served-1',
      models: [{ id: 'served-1', name: 'served-1', supportsStreaming: true }],
    });
    expect(fetchMock.mock.calls.at(-1)?.[1]?.headers).toEqual({
      Authorization: 'Bearer typed',
    });
    expect(createOpenAICompatible).toHaveBeenLastCalledWith({
      name: 'openai-compatible',
      baseURL: 'https://llm.example.com/v1/',
      apiKey: 'typed',
    });
  });

  it('count as connected when the server lists its models: a saved one is asked without its key', async () => {
    fetchMock.mockResolvedValue(answer({ data: [] }));

    await expect(
      compatible.probe?.(contextOf(server, 'key').context),
    ).resolves.toBe(true);
    expect(headersOf(0)).toEqual({});

    await expect(
      compatible.probe?.(contextOf(server, 'typed', false).context),
    ).resolves.toBe(true);
    expect(headersOf(1)).toEqual({ Authorization: 'Bearer typed' });

    await expect(compatible.probe?.(contextOf().context)).resolves.toBe(false);
    fetchMock.mockResolvedValue(answer({}, false));
    await expect(lmStudio.probe?.(contextOf().context)).resolves.toBe(false);
  });
});

describe('ChatGPT sign-in', () => {
  const chatGpt = providerOf('openai-codex');
  const auth = ChatGptAuthService as jest.Mocked<typeof ChatGptAuthService>;

  it("runs with the provider's own sign-in, refreshed on demand, and no key", async () => {
    const { context, getApiKey } = contextOf();

    expect(
      await chatGpt.createModel({
        ...context,
        providerId: 7,
        modelId: 'gpt-5.4',
      }),
    ).toBe('chatgpt:gpt-5.4');
    expect(getApiKey).not.toHaveBeenCalled();

    const [credentialSource] = (createChatGptModel as jest.Mock).mock.calls[0];
    await expect(credentialSource({ forceRefresh: true })).resolves.toBe(
      'a valid credential',
    );
    expect(auth.getValidCredential).toHaveBeenCalledWith(7, {
      forceRefresh: true,
    });
  });

  it('has a fixed default and a fixed list of models', async () => {
    expect(chatGpt.defaultModel(contextOf().context)).toBe('gpt-5.5');
    const models = await chatGpt.listModels(contextOf().context);
    expect(models.map((model) => model.id)).toContain('gpt-5.5');
    expect(models[0]).toMatchObject({
      supportsStreaming: true,
      contextWindow: 272000,
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('tests with the sign-in of the dialog, which is not saved yet', async () => {
    await expect(prepareTest('openai-codex')).resolves.toEqual({
      error: 'Sign in with ChatGPT first.',
    });

    expect(
      await prepareTest('openai-codex', {}, null, { pendingLoginId: 'L1' }),
    ).toMatchObject({ model: 'chatgpt:gpt-5.5' });
    const [credentialSource] = (createChatGptModel as jest.Mock).mock.calls[0];
    await credentialSource();
    expect(auth.getPendingCredential).toHaveBeenCalledWith('L1');
  });

  it('saves a new provider only after a sign-in, and moves the sign-in to it once it exists', async () => {
    await expect(
      chatGpt.prepareSave?.({ config: { model: 'gpt-5.4' } }),
    ).rejects.toThrow('Sign in with ChatGPT before creating the provider.');

    const prepared = await chatGpt.prepareSave?.({
      config: {
        model: 'gpt-5.4',
        accountEmail: 'a@b.c',
        pendingLoginId: 'L1',
        apiKey: 'never kept',
      },
    });
    expect(prepared?.config).toEqual({
      model: 'gpt-5.4',
      accountEmail: 'a@b.c',
      authKind: 'oauth',
    });
    expect(auth.adoptPendingLogin).not.toHaveBeenCalled();
    await prepared?.afterCreate?.(9);
    expect(auth.adoptPendingLogin).toHaveBeenCalledWith('L1', 9);
  });

  it('signs an existing provider in again on update, and leaves it alone without a new sign-in', async () => {
    const again = await chatGpt.prepareSave?.({
      providerId: 7,
      config: { signedOut: true, pendingLoginId: 'L2' },
    });
    expect(auth.adoptPendingLogin).toHaveBeenCalledWith('L2', 7);
    expect(again).toEqual({ config: { signedOut: false, authKind: 'oauth' } });

    auth.adoptPendingLogin.mockClear();
    await expect(
      chatGpt.prepareSave?.({ providerId: 7, config: { model: 'gpt-5.4' } }),
    ).resolves.toEqual({ config: { model: 'gpt-5.4', authKind: 'oauth' } });
    expect(auth.adoptPendingLogin).not.toHaveBeenCalled();
  });

  it('applies its caps only to the model it built', () => {
    expect(chatGpt.contextWindowOf?.('gpt-5.4', 'chatgpt')).toBe(272000);
    expect(chatGpt.contextWindowOf?.('unknown-model', 'chatgpt')).toBe(272000);
    expect(
      chatGpt.contextWindowOf?.('gpt-5.4', 'openai.responses'),
    ).toBeUndefined();
    expect(chatGpt.contextWindowOf?.('gpt-5.4', undefined)).toBeUndefined();
  });
});

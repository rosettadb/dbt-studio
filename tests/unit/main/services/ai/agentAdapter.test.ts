import { getVercelModel } from '../../../../../src/main/services/ai/agentAdapter';
import {
  registerAiProvider,
  type AiProviderDefinition,
} from '../../../../../src/main/services/ai/providers/aiProviders';
import MainDatabaseService from '../../../../../src/main/services/mainDatabase.service';
import SecureStorageService from '../../../../../src/main/services/secureStorage.service';

jest.mock('../../../../../src/main/services/mainDatabase.service', () => ({
  __esModule: true,
  default: { getActiveProvider: jest.fn(), getProvider: jest.fn() },
}));
jest.mock('../../../../../src/main/services/secureStorage.service', () => ({
  __esModule: true,
  default: { getAIProviderCredential: jest.fn() },
}));
// The devtools wrapping has its own test below; elsewhere the model a
// provider built must come back as it is.
jest.mock('@ai-sdk/devtools', () => ({
  devToolsMiddleware: jest.fn(() => 'devtools middleware'),
}));
jest.mock('ai', () => ({
  wrapLanguageModel: jest.fn(({ model, middleware }) => ({
    wrapped: model,
    ...(middleware === 'devtools middleware' ? {} : { with: middleware }),
  })),
  defaultSettingsMiddleware: jest.fn(({ settings }) => ({ settings })),
}));

const getActiveProvider = MainDatabaseService.getActiveProvider as jest.Mock;
const getProvider = MainDatabaseService.getProvider as jest.Mock;
const getCredential = SecureStorageService.getAIProviderCredential as jest.Mock;

const createModel = jest.fn();
const defaultModel = jest.fn();
const acme: AiProviderDefinition = {
  type: 'acme',
  createModel,
  defaultModel,
  listModels: async () => [],
  prepareTest: async () => ({ error: 'not under test' }),
};

describe('getVercelModel', () => {
  let unregister: () => void;
  const nodeEnv = process.env.NODE_ENV;

  beforeEach(() => {
    jest.clearAllMocks();
    process.env.NODE_ENV = 'production';
    unregister = registerAiProvider(acme);
    createModel.mockImplementation(async ({ modelId }) => `model ${modelId}`);
    defaultModel.mockResolvedValue('acme-default');
    getCredential.mockResolvedValue('the-key');
  });
  afterEach(() => {
    unregister();
    process.env.NODE_ENV = nodeEnv;
  });

  it('asks for a provider when none is active', async () => {
    getActiveProvider.mockResolvedValue(null);

    await expect(getVercelModel()).rejects.toThrow(
      'No active AI provider configured. Please configure a provider in Settings.',
    );
  });

  it('says so when the type of the active provider has no extension behind it', async () => {
    getActiveProvider.mockResolvedValue({ id: 4, type: 'gone', config: '{}' });

    await expect(getVercelModel()).rejects.toThrow(
      'The AI provider gone is not available: its extension is switched off.',
    );
    expect(createModel).not.toHaveBeenCalled();
  });

  it('builds the model with the provider of the active row: requested model first', async () => {
    getActiveProvider.mockResolvedValue({
      id: 4,
      type: 'acme',
      config: JSON.stringify({ model: 'configured', baseUrl: 'http://x' }),
    });

    await expect(getVercelModel('requested')).resolves.toBe('model requested');

    expect(defaultModel).not.toHaveBeenCalled();
    expect(createModel).toHaveBeenCalledWith(
      expect.objectContaining({
        providerId: 4,
        modelId: 'requested',
        config: { model: 'configured', baseUrl: 'http://x' },
      }),
    );
  });

  it('uses the configured model, and the default of the provider when there is none', async () => {
    getActiveProvider.mockResolvedValue({
      id: 4,
      type: 'acme',
      config: { model: 'configured' },
    });
    await expect(getVercelModel()).resolves.toBe('model configured');
    expect(defaultModel).not.toHaveBeenCalled();

    getActiveProvider.mockResolvedValue({ id: 4, type: 'acme', config: '{}' });
    await expect(getVercelModel()).resolves.toBe('model acme-default');
    expect(defaultModel).toHaveBeenCalledWith(
      expect.objectContaining({ providerId: 4, config: {} }),
    );
  });

  it('reads the keystore only when the provider asks for its key, and once', async () => {
    getActiveProvider.mockResolvedValue({ id: 4, type: 'acme', config: '{}' });

    await getVercelModel('m');
    expect(getCredential).not.toHaveBeenCalled();

    defaultModel.mockImplementation(async ({ getApiKey }) => {
      await getApiKey();
      return 'acme-default';
    });
    createModel.mockImplementation(
      async ({ getApiKey, modelId }) => `${modelId} with ${await getApiKey()}`,
    );
    await expect(getVercelModel()).resolves.toBe('acme-default with the-key');
    expect(getCredential).toHaveBeenCalledTimes(1);
    expect(getCredential).toHaveBeenCalledWith(4, 'acme');
  });

  it("passes on what the provider says is missing, in the provider's words", async () => {
    getActiveProvider.mockResolvedValue({ id: 4, type: 'acme', config: '{}' });
    createModel.mockRejectedValue(new Error('No API key configured for acme.'));

    await expect(getVercelModel('m')).rejects.toThrow(
      'No API key configured for acme.',
    );
  });

  it('wraps the model with the devtools outside production, as it always did', async () => {
    process.env.NODE_ENV = 'development';
    getActiveProvider.mockResolvedValue({ id: 4, type: 'acme', config: '{}' });

    await expect(getVercelModel('m')).resolves.toEqual({ wrapped: 'model m' });
  });

  describe('what a conversation picked for itself', () => {
    it('uses the saved provider that was picked, not the active one', async () => {
      getActiveProvider.mockResolvedValue({
        id: 4,
        type: 'acme',
        config: JSON.stringify({ model: 'of-the-active-one' }),
      });
      getProvider.mockResolvedValue({
        id: 9,
        type: 'acme',
        config: JSON.stringify({ model: 'of-the-picked-one' }),
      });

      await expect(getVercelModel(undefined, { providerId: 9 })).resolves.toBe(
        'model of-the-picked-one',
      );

      expect(getProvider).toHaveBeenCalledWith(9);
      expect(getActiveProvider).not.toHaveBeenCalled();
      expect(createModel).toHaveBeenCalledWith(
        expect.objectContaining({ providerId: 9 }),
      );

      // With a model of that provider that was picked as well
      await expect(getVercelModel('picked', { providerId: 9 })).resolves.toBe(
        'model picked',
      );
    });

    it('says so when the picked provider was deleted, and does not run on another one', async () => {
      getActiveProvider.mockResolvedValue({ id: 4, type: 'acme', config: '{}' });
      getProvider.mockResolvedValue(null);

      await expect(getVercelModel('m', { providerId: 9 })).rejects.toThrow(
        'The AI provider chosen for this conversation no longer exists. Pick another model.',
      );

      expect(getActiveProvider).not.toHaveBeenCalled();
      expect(createModel).not.toHaveBeenCalled();
    });

    it('uses the active provider when none was picked', async () => {
      getActiveProvider.mockResolvedValue({ id: 4, type: 'acme', config: '{}' });

      await expect(getVercelModel('m', {})).resolves.toBe('model m');
      await expect(
        getVercelModel('m', { providerId: undefined, effort: undefined }),
      ).resolves.toBe('model m');

      expect(getProvider).not.toHaveBeenCalled();
    });
  });

  describe('the effort a conversation picked', () => {
    const levelsOf = jest.fn();
    const providerOptions = jest.fn();
    let unregisterThinker: () => void;

    beforeEach(() => {
      levelsOf.mockImplementation((modelId: string) =>
        modelId === 'thinker' ? ['low', 'high'] : [],
      );
      providerOptions.mockImplementation((modelId: string, level: string) => ({
        acme: { effortOf: modelId, level },
      }));
      unregisterThinker = registerAiProvider({
        ...acme,
        type: 'acme-thinking',
        effort: { levelsOf, providerOptions },
      });
      getActiveProvider.mockResolvedValue({
        id: 5,
        type: 'acme-thinking',
        config: JSON.stringify({ model: 'thinker' }),
      });
    });
    afterEach(() => unregisterThinker());

    it('rides on every call of the run, in the words of the provider', async () => {
      await expect(getVercelModel(undefined, { effort: 'high' })).resolves.toEqual(
        {
          wrapped: 'model thinker',
          with: {
            settings: {
              providerOptions: { acme: { effortOf: 'thinker', level: 'high' } },
            },
          },
        },
      );

      expect(levelsOf).toHaveBeenCalledWith('thinker');
      expect(providerOptions).toHaveBeenCalledWith('thinker', 'high');
    });

    it('is left out for a level the model of the run does not have', async () => {
      // A level this model has not
      await expect(getVercelModel(undefined, { effort: 'max' })).resolves.toBe(
        'model thinker',
      );
      // A model that cannot be told how hard to think
      await expect(getVercelModel('plain', { effort: 'high' })).resolves.toBe(
        'model plain',
      );

      expect(providerOptions).not.toHaveBeenCalled();
    });

    it('is left out for a provider that has no effort at all', async () => {
      getActiveProvider.mockResolvedValue({ id: 4, type: 'acme', config: '{}' });

      await expect(getVercelModel('m', { effort: 'high' })).resolves.toBe(
        'model m',
      );
    });

    it('changes nothing when none was picked', async () => {
      await expect(getVercelModel()).resolves.toBe('model thinker');

      expect(levelsOf).not.toHaveBeenCalled();
      expect(providerOptions).not.toHaveBeenCalled();
    });

    it('goes with the provider that was picked for the conversation', async () => {
      getProvider.mockResolvedValue({
        id: 9,
        type: 'acme-thinking',
        config: JSON.stringify({ model: 'plain' }),
      });

      await expect(
        getVercelModel('thinker', { providerId: 9, effort: 'low' }),
      ).resolves.toEqual({
        wrapped: 'model thinker',
        with: {
          settings: {
            providerOptions: { acme: { effortOf: 'thinker', level: 'low' } },
          },
        },
      });
    });

    it('is inside the devtools wrapping outside production', async () => {
      process.env.NODE_ENV = 'development';

      await expect(getVercelModel(undefined, { effort: 'low' })).resolves.toEqual(
        {
          wrapped: {
            wrapped: 'model thinker',
            with: {
              settings: {
                providerOptions: { acme: { effortOf: 'thinker', level: 'low' } },
              },
            },
          },
        },
      );
    });
  });
});

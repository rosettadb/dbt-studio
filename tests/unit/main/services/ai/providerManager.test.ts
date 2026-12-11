import { generateText } from 'ai';
import AIProviderManager from '../../../../../src/main/services/ai/providerManager.service';
import {
  registerAiProvider,
  type AiProviderDefinition,
} from '../../../../../src/main/services/ai/providers/aiProviders';
import { getVercelModel } from '../../../../../src/main/services/ai/agentAdapter';
import { getContextWindow } from '../../../../../src/main/services/ai/tokenEstimator';
import MainDatabaseService from '../../../../../src/main/services/mainDatabase.service';
import SecureStorageService from '../../../../../src/main/services/secureStorage.service';

jest.mock('ai', () => ({ generateText: jest.fn() }));
jest.mock('../../../../../src/main/services/ai/agentAdapter', () => ({
  getVercelModel: jest.fn(),
}));
jest.mock('../../../../../src/main/services/mainDatabase.service', () => ({
  __esModule: true,
  default: {
    saveProvider: jest.fn(),
    updateProvider: jest.fn(),
    deleteProvider: jest.fn(),
    getProvider: jest.fn(),
    getActiveProvider: jest.fn(),
    setActiveProvider: jest.fn(),
  },
}));
jest.mock('../../../../../src/main/services/secureStorage.service', () => ({
  __esModule: true,
  default: {
    getAIProviderCredential: jest.fn(),
    setAIProviderCredential: jest.fn(),
    deleteAIProviderCredential: jest.fn(),
  },
}));

const db = MainDatabaseService as jest.Mocked<typeof MainDatabaseService>;
const keystore = SecureStorageService as unknown as {
  getAIProviderCredential: jest.Mock;
  setAIProviderCredential: jest.Mock;
  deleteAIProviderCredential: jest.Mock;
};
const generate = generateText as jest.Mock;

/** A provider that keeps an API key, like OpenAI. */
const keyed = (
  extra: Partial<AiProviderDefinition> = {},
): AiProviderDefinition => ({
  type: 'acme',
  requiresApiKey: () => true,
  createModel: () => {
    throw new Error('not under test');
  },
  defaultModel: () => 'acme-1',
  listModels: jest.fn(async () => [
    { id: 'acme-1', name: 'Acme 1', supportsStreaming: true },
  ]),
  prepareTest: jest.fn(async () => ({
    model: 'the test model' as any,
    models: [{ id: 'acme-1', name: 'Acme 1', supportsStreaming: true }],
  })),
  ...extra,
});

const row = (extra: Record<string, unknown> = {}) =>
  ({
    id: 7,
    name: 'Mine',
    type: 'acme',
    config: '{}',
    isActive: false,
    ...extra,
  }) as any;

describe('AIProviderManager', () => {
  let unregister: Array<() => void>;
  const use = (definition: AiProviderDefinition) => {
    unregister.push(registerAiProvider(definition));
    return definition;
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.spyOn(console, 'error').mockImplementation(() => undefined);
    jest.spyOn(console, 'warn').mockImplementation(() => undefined);
    unregister = [];
    db.saveProvider.mockImplementation(async (data: any) => ({
      ...data,
      id: 7,
    }));
    db.getProvider.mockResolvedValue(row());
    db.getActiveProvider.mockResolvedValue(null as any);
    generate.mockResolvedValue({ text: 'test successful' });
  });
  afterEach(() => {
    unregister.forEach((remove) => remove());
    jest.restoreAllMocks();
  });

  describe('saving', () => {
    it('keeps the API key out of the saved row and puts it in the keystore', async () => {
      use(keyed());

      await AIProviderManager.createProvider({
        name: 'Mine',
        type: 'acme',
        config: JSON.stringify({ apiKey: 'sk-1', baseUrl: 'http://x' }),
      } as any);

      expect(db.saveProvider).toHaveBeenCalledWith(
        expect.objectContaining({
          config: JSON.stringify({ baseUrl: 'http://x' }),
        }),
      );
      expect(keystore.setAIProviderCredential).toHaveBeenCalledWith(
        7,
        'acme',
        'sk-1',
      );
    });

    it('refuses to save a provider whose type has no extension behind it', async () => {
      await expect(
        AIProviderManager.createProvider({
          name: 'Mine',
          type: 'gone',
          config: '{}',
        } as any),
      ).rejects.toThrow(
        'The AI provider gone is not available: its extension is switched off.',
      );
      expect(db.saveProvider).not.toHaveBeenCalled();
    });

    it('lets a provider with its own credential say what is saved, and store it once the row exists', async () => {
      const afterCreate = jest.fn(async () => undefined);
      const prepareSave = jest.fn(async ({ config }: any) => ({
        config: { model: config.model, authKind: 'oauth' },
        afterCreate,
      }));
      use(keyed({ prepareSave }));

      await AIProviderManager.createProvider({
        name: 'Mine',
        type: 'acme',
        config: JSON.stringify({ model: 'm', pendingLoginId: 'L1' }),
      } as any);

      expect(prepareSave).toHaveBeenCalledWith({
        config: { model: 'm', pendingLoginId: 'L1' },
      });
      expect(db.saveProvider).toHaveBeenCalledWith(
        expect.objectContaining({
          config: JSON.stringify({ model: 'm', authKind: 'oauth' }),
        }),
      );
      expect(afterCreate).toHaveBeenCalledWith(7);
      // No API key handling for such a provider.
      expect(keystore.setAIProviderCredential).not.toHaveBeenCalled();
    });

    it('removes the new row again when the credential could not be stored', async () => {
      use(
        keyed({
          prepareSave: async ({ config }) => ({
            config,
            afterCreate: async () => {
              throw new Error('The sign-in expired.');
            },
          }),
        }),
      );

      await expect(
        AIProviderManager.createProvider({
          name: 'Mine',
          type: 'acme',
          config: '{}',
        } as any),
      ).rejects.toThrow('The sign-in expired.');
      expect(db.deleteProvider).toHaveBeenCalledWith(7);
    });

    it('tells a provider with its own credential which row an update is for', async () => {
      const prepareSave = jest.fn(async ({ config }: any) => ({
        config: { ...config, signedOut: false },
      }));
      use(keyed({ prepareSave }));

      await AIProviderManager.updateProvider(7, {
        type: 'acme',
        config: JSON.stringify({ model: 'm' }),
      });

      expect(prepareSave).toHaveBeenCalledWith({
        config: { model: 'm' },
        providerId: 7,
      });
      expect(db.updateProvider).toHaveBeenCalledWith(
        7,
        expect.objectContaining({
          config: JSON.stringify({ model: 'm', signedOut: false }),
        }),
      );
    });

    it('stores a new API key on update, and removes an emptied one only where the provider says so', async () => {
      use(keyed());
      use(keyed({ type: 'local', clearsEmptyApiKey: true }));

      await AIProviderManager.updateProvider(7, {
        type: 'acme',
        config: JSON.stringify({ apiKey: ' sk-2 ', model: 'm' }),
      });
      expect(keystore.setAIProviderCredential).toHaveBeenCalledWith(
        7,
        'acme',
        'sk-2',
      );
      expect(db.updateProvider).toHaveBeenLastCalledWith(
        7,
        expect.objectContaining({ config: JSON.stringify({ model: 'm' }) }),
      );

      await AIProviderManager.updateProvider(7, {
        type: 'acme',
        config: JSON.stringify({ apiKey: '', model: 'm' }),
      });
      expect(keystore.deleteAIProviderCredential).not.toHaveBeenCalled();

      await AIProviderManager.updateProvider(7, {
        type: 'local',
        config: JSON.stringify({ apiKey: '', model: 'm' }),
      });
      expect(keystore.deleteAIProviderCredential).toHaveBeenCalledWith(
        7,
        'local',
      );
    });

    it('still renames and deletes a provider whose type is not available', async () => {
      db.getProvider.mockResolvedValue(row({ type: 'gone' }));

      await AIProviderManager.updateProvider(7, { name: 'Renamed' });
      expect(db.updateProvider).toHaveBeenCalledWith(7, { name: 'Renamed' });

      await AIProviderManager.deleteProvider(7);
      expect(keystore.deleteAIProviderCredential).toHaveBeenCalledWith(
        7,
        'gone',
      );
      expect(db.deleteProvider).toHaveBeenCalledWith(7);
    });
  });

  describe('Test Connection of a provider that is not saved yet', () => {
    const test = (credentials: Record<string, any> = { apiKey: 'typed' }) =>
      AIProviderManager.testTemporaryProvider(
        {
          name: 'Test Provider',
          type: 'acme',
          config: JSON.stringify({ baseUrl: 'http://x' }),
        } as any,
        credentials,
      );

    it('sends its prompt to the model the provider prepared, with the key typed into the dialog', async () => {
      const definition = use(keyed());

      const result = await test({ apiKey: 'typed', pendingLoginId: 'L1' });

      expect(result).toMatchObject({
        success: true,
        message: 'Provider test successful',
        modelsAvailable: 1,
        models: [{ id: 'acme-1' }],
      });
      const [context] = (definition.prepareTest as jest.Mock).mock.calls[0];
      expect(context.config).toEqual({ baseUrl: 'http://x' });
      expect(context.providerId).toBeUndefined();
      expect(context.credentials).toEqual({
        apiKey: 'typed',
        pendingLoginId: 'L1',
      });
      await expect(context.getApiKey()).resolves.toBe('typed');
      expect(generate).toHaveBeenCalledWith({
        model: 'the test model',
        prompt: 'Say "test successful" if you can read this.',
      });
      // Nothing is read from the keystore or the database.
      expect(keystore.getAIProviderCredential).not.toHaveBeenCalled();
      expect(db.getProvider).not.toHaveBeenCalled();
    });

    it("fails with the provider's words when it cannot be tried", async () => {
      use(
        keyed({
          prepareTest: async () => ({
            error: 'No API key provided for acme provider',
          }),
        }),
      );

      await expect(test({})).resolves.toEqual({
        success: false,
        error: 'No API key provided for acme provider',
      });
      expect(generate).not.toHaveBeenCalled();
    });

    it('counts a server that answers as connected when only the prompt failed', async () => {
      generate.mockRejectedValue(new Error('model failed to load'));
      const probe = jest.fn(async () => true);
      use(keyed({ probe }));

      await expect(test()).resolves.toMatchObject({
        success: true,
        message: 'Connected successfully, but model generation failed.',
        modelsAvailable: 1,
      });

      probe.mockResolvedValue(false);
      await expect(test()).resolves.toEqual({
        success: false,
        error: 'model failed to load',
      });
    });

    it('fails with the error of the prompt for a provider without a probe', async () => {
      generate.mockRejectedValue(new Error('401 Unauthorized'));
      use(keyed());

      await expect(test()).resolves.toEqual({
        success: false,
        error: '401 Unauthorized',
      });
    });

    it('says so when the type has no extension behind it', async () => {
      await expect(test()).resolves.toEqual({
        success: false,
        error:
          'The AI provider acme is not available: its extension is switched off.',
      });
    });
  });

  describe('a saved provider', () => {
    it('lists the models its provider reports, and none for a type that is not available', async () => {
      const definition = use(keyed());

      await expect(AIProviderManager.getProviderModels('7')).resolves.toEqual([
        { id: 'acme-1', name: 'Acme 1', supportsStreaming: true },
      ]);
      expect(definition.listModels).toHaveBeenCalledWith(
        expect.objectContaining({ providerId: 7, config: {} }),
      );

      db.getProvider.mockResolvedValue(row({ type: 'gone' }));
      await expect(AIProviderManager.getProviderModels('7')).resolves.toEqual(
        [],
      );
    });

    it('says for each model how hard it can be told to think, where the provider knows', async () => {
      const levelsOf = jest.fn((modelId: string) =>
        modelId === 'acme-think' ? ['low', 'high'] : [],
      );
      use(
        keyed({
          listModels: jest.fn(async () => [
            { id: 'acme-1', name: 'Acme 1', supportsStreaming: true },
            { id: 'acme-think', name: 'Acme Think', supportsStreaming: true },
          ]),
          effort: { levelsOf, providerOptions: () => ({}) },
        }),
      );

      await expect(AIProviderManager.getProviderModels('7')).resolves.toEqual([
        // A model without levels stays as the provider listed it
        { id: 'acme-1', name: 'Acme 1', supportsStreaming: true },
        {
          id: 'acme-think',
          name: 'Acme Think',
          supportsStreaming: true,
          efforts: ['low', 'high'],
        },
      ]);
      expect(levelsOf).toHaveBeenCalledWith('acme-1');
      expect(levelsOf).toHaveBeenCalledWith('acme-think');
    });

    it('fails its test early when it needs an API key and has none', async () => {
      use(keyed());
      keystore.getAIProviderCredential.mockResolvedValue(null);

      await expect(AIProviderManager.testProvider('7')).resolves.toEqual({
        success: false,
        error: 'No API key configured for acme provider',
      });
      expect(getVercelModel).not.toHaveBeenCalled();
    });

    it('accepts a key that is still in the saved settings (older versions)', async () => {
      use(keyed());
      keystore.getAIProviderCredential.mockResolvedValue(null);
      db.getProvider.mockResolvedValue(
        row({ config: JSON.stringify({ apiKey: 'legacy' }) }),
      );
      (getVercelModel as jest.Mock).mockResolvedValue('the model');

      await expect(AIProviderManager.testProvider('7')).resolves.toMatchObject({
        success: true,
        message: 'Provider test successful',
      });
    });

    it('does not ask for a key where the provider does not need one', async () => {
      use(keyed({ requiresApiKey: () => false }));
      (getVercelModel as jest.Mock).mockResolvedValue('the model');

      await expect(AIProviderManager.testProvider('7')).resolves.toMatchObject({
        success: true,
      });
      expect(keystore.getAIProviderCredential).not.toHaveBeenCalled();
    });

    it('tests as the active provider and puts the previous one back, also after a failure', async () => {
      use(keyed());
      keystore.getAIProviderCredential.mockResolvedValue('sk-1');
      db.getActiveProvider.mockResolvedValue({ id: 3 } as any);
      (getVercelModel as jest.Mock).mockResolvedValue('the model');

      await expect(AIProviderManager.testProvider('7')).resolves.toMatchObject({
        success: true,
      });
      expect(db.setActiveProvider.mock.calls).toEqual([[7], [3]]);

      db.setActiveProvider.mockClear();
      generate.mockRejectedValue(new Error('boom'));
      await expect(AIProviderManager.testProvider('7')).resolves.toEqual({
        success: false,
        error: 'Connection test failed: boom',
      });
      expect(db.setActiveProvider.mock.calls).toEqual([[7], [3]]);
    });

    it('counts a saved provider as connected when its probe says the server answers', async () => {
      const probe = jest.fn(async () => true);
      use(keyed({ requiresApiKey: () => false, probe }));
      (getVercelModel as jest.Mock).mockResolvedValue('the model');
      generate.mockRejectedValue(new Error('model failed to load'));

      await expect(AIProviderManager.testProvider('7')).resolves.toMatchObject({
        success: true,
      });
      expect(probe).toHaveBeenCalledWith(
        expect.objectContaining({ providerId: 7 }),
      );
    });

    it('says so when its type has no extension behind it', async () => {
      db.getProvider.mockResolvedValue(row({ type: 'gone', isActive: true }));

      await expect(AIProviderManager.testProvider('7')).resolves.toEqual({
        success: false,
        error:
          'The AI provider gone is not available: its extension is switched off.',
      });
      await expect(
        AIProviderManager.getProviderStatus('7'),
      ).resolves.toMatchObject({
        status: 'unhealthy',
        error:
          'The AI provider gone is not available: its extension is switched off.',
      });
    });
  });

  describe('the model of a one-shot completion', () => {
    const selected = async () =>
      (await AIProviderManager.getInitializedActiveProviderAndModel())
        .selectedModel;

    it('is the configured one, else the default of the provider, else gpt-4o', async () => {
      use(keyed({ completionModel: 'acme-completions' }));
      use(keyed({ type: 'plain' }));

      db.getActiveProvider.mockResolvedValue(
        row({ config: JSON.stringify({ model: 'configured' }) }),
      );
      await expect(selected()).resolves.toBe('configured');

      db.getActiveProvider.mockResolvedValue(row());
      await expect(selected()).resolves.toBe('acme-completions');

      db.getActiveProvider.mockResolvedValue(row({ type: 'plain' }));
      await expect(selected()).resolves.toBe('gpt-4o');

      db.getActiveProvider.mockResolvedValue(row({ type: 'gone' }));
      await expect(selected()).resolves.toBe('gpt-4o');
    });
  });

  describe('making a provider the active one', () => {
    it('reads the context windows of its models where the provider can', async () => {
      const fetchContextWindows = jest.fn(async () => ({ 'Acme-Huge': 999 }));
      use(keyed({ fetchContextWindows }));
      jest.spyOn(console, 'log').mockImplementation(() => undefined);

      await AIProviderManager.setActiveProvider('7');
      await new Promise((resolve) => {
        setTimeout(resolve, 0);
      });

      expect(db.setActiveProvider).toHaveBeenCalledWith(7);
      expect(fetchContextWindows).toHaveBeenCalledWith(
        expect.objectContaining({ providerId: 7 }),
      );
      expect(getContextWindow('acme-huge')).toBe(999);
    });
  });
});

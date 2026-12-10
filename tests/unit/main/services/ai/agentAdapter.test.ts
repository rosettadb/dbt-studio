import { getVercelModel } from '../../../../../src/main/services/ai/agentAdapter';
import {
  registerAiProvider,
  type AiProviderDefinition,
} from '../../../../../src/main/services/ai/providers/aiProviders';
import MainDatabaseService from '../../../../../src/main/services/mainDatabase.service';
import SecureStorageService from '../../../../../src/main/services/secureStorage.service';

jest.mock('../../../../../src/main/services/mainDatabase.service', () => ({
  __esModule: true,
  default: { getActiveProvider: jest.fn() },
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
  wrapLanguageModel: jest.fn(({ model }) => ({ wrapped: model })),
}));

const getActiveProvider = MainDatabaseService.getActiveProvider as jest.Mock;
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
});

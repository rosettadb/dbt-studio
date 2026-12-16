import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type {
  AiProviderDefinition,
  AiProviderModel,
} from '../../../../extensionApi/main';
import { discoverDefaultModel } from './discovery';

/** What a server of a known product answers on, and a model it usually has. */
type Defaults = { baseUrl: string; model: string };

const PROBE_TIMEOUT_MS = 3000;

const authHeaders = (apiKey?: string | null): Record<string, string> =>
  apiKey ? { Authorization: `Bearer ${apiKey}` } : {};

const modelsUrlOf = (baseURL: string): string =>
  `${baseURL.replace(/\/+$/, '')}/models`;

/** GET with a timeout: a local server that is not running never answers. */
const fetchWithTimeout = async (
  url: string,
  headers: Record<string, string>,
): Promise<Response> => {
  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), PROBE_TIMEOUT_MS);
  try {
    return await fetch(url, { headers, signal: controller.signal });
  } finally {
    clearTimeout(timeoutId);
  }
};

/** The models the server lists; none when it cannot be read. */
const listModels = async (
  baseURL: string,
  apiKey?: string | null,
): Promise<AiProviderModel[]> => {
  try {
    const response = await fetch(modelsUrlOf(baseURL), {
      headers: authHeaders(apiKey),
    });
    if (!response.ok) throw new Error(`HTTP ${response.status}`);
    const data = await response.json();
    const raw: any[] = data.data || data.models || [];
    return raw.map((model) => ({
      id: model.id ?? model.name,
      name: model.name ?? model.id,
      supportsStreaming: true,
    }));
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(
      '[ai-providers] Failed to fetch OpenAI-compatible models:',
      error,
    );
    return [];
  }
};

/**
 * A server that speaks the OpenAI Chat Completions API. `defaults` is for a
 * product with a known local address (LM Studio); without it the Base URL
 * and, when the server lists no models, the model must be set.
 */
export const openAiCompatibleProviderOf = (
  type: string,
  defaults?: Defaults,
): AiProviderDefinition => {
  /** The saved Base URL, else the product's own, else none. */
  const baseUrlOf = (config: Record<string, any>): string =>
    config.baseUrl?.trim() || defaults?.baseUrl || '';

  return {
    type,
    defaultModel: async ({ config, getApiKey }) => {
      const apiKey = await getApiKey();
      return discoverDefaultModel(
        type,
        async () => {
          const baseURL = baseUrlOf(config);
          if (!baseURL) throw new Error(`No base URL configured for ${type}`);
          const modelsUrl = modelsUrlOf(baseURL);
          const response = await fetchWithTimeout(
            modelsUrl,
            authHeaders(apiKey),
          );
          if (!response.ok) {
            throw new Error(`Failed to fetch models from ${modelsUrl}`);
          }
          const data = await response.json();
          const models: any[] = data.data || data.models || [];
          if (models.length === 0) return undefined;
          const firstId = models[0].id ?? models[0].name;
          if (typeof firstId !== 'string' || firstId.trim() === '') {
            throw new Error(
              `Invalid model identifier received from ${modelsUrl}`,
            );
          }
          return firstId;
        },
        defaults?.model,
      );
    },
    createModel: async ({ config, getApiKey, modelId }) => {
      // The key is optional: sent when there is one.
      const apiKey = await getApiKey();
      const baseURL = baseUrlOf(config);
      if (!baseURL) {
        throw new Error(
          `No base URL configured for ${type} provider. Please set a Base URL in Settings.`,
        );
      }
      return createOpenAICompatible({
        name: type,
        baseURL,
        ...(apiKey ? { apiKey } : {}),
        includeUsage: config.includeUsage ?? true,
      })(modelId);
    },
    // As it always was: the model list of a saved provider is read without
    // its key.
    listModels: async ({ config }) => {
      const baseURL = baseUrlOf(config);
      return baseURL ? listModels(baseURL, null) : [];
    },
    prepareTest: async ({ config, getApiKey }) => {
      const apiKey = await getApiKey();
      const baseURL = baseUrlOf(config);
      if (!baseURL) {
        return {
          error:
            'No Base URL configured. Please provide a Base URL for this provider.',
        };
      }

      const models = await listModels(baseURL, apiKey);
      const testModelId = config.model || models[0]?.id || defaults?.model;
      if (!testModelId) {
        return {
          error:
            'No model ID available. Please configure a model or ensure the server exposes a /v1/models endpoint.',
        };
      }

      return {
        model: createOpenAICompatible({
          name: type,
          baseURL,
          ...(apiKey ? { apiKey } : {}),
        })(testModelId),
        models,
      };
    },
    probe: async ({ config, getApiKey, providerId }) => {
      try {
        const baseURL = baseUrlOf(config);
        if (!baseURL) return false;
        // As it always was: a saved provider is probed without its key, one
        // in the dialog with the key typed there.
        const apiKey = providerId === undefined ? await getApiKey() : null;
        const response = await fetchWithTimeout(
          modelsUrlOf(baseURL),
          authHeaders(apiKey),
        );
        return response.ok;
      } catch {
        return false;
      }
    },
  };
};

/** LM Studio: its local server on port 1234 when no Base URL is set. */
export const lmStudioProvider = openAiCompatibleProviderOf('lmstudio', {
  baseUrl: 'http://localhost:1234/v1',
  model: 'llama-3.2-1b',
});

/** Any other OpenAI-compatible server. */
export const openAiCompatibleProvider =
  openAiCompatibleProviderOf('openai-compatible');

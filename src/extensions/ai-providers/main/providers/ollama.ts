import { createOllama } from 'ai-sdk-ollama';
import type {
  AiProviderContext,
  AiProviderDefinition,
  AiProviderModel,
} from '../../../../extensionApi/main';
import { discoverDefaultModel } from './discovery';
import {
  buildOllamaHeaders,
  buildOllamaTagsUrl,
  isHostedOllamaCloudUrl,
  isRemoteOllamaUrl,
  normalizeOllamaBaseUrl,
  shouldAttachOllamaAuth,
} from './ollamaUrls';

const TYPE = 'ollama';

/**
 * Local Ollama uses no key, so the keystore is not read for it; a remote
 * server may use one as a bearer token.
 */
const apiKeyOf = async ({
  config,
  getApiKey,
}: AiProviderContext): Promise<string | null> =>
  isRemoteOllamaUrl(config.baseUrl) ? getApiKey() : null;

/** What the server has installed. Throws when it cannot be read. */
const fetchTags = async (
  baseUrl: string | undefined,
  apiKey: string | null,
): Promise<Array<{ name: string; size: number }>> => {
  const response = await fetch(buildOllamaTagsUrl(baseUrl), {
    headers: shouldAttachOllamaAuth(baseUrl, apiKey)
      ? buildOllamaHeaders(apiKey)
      : undefined,
  });
  if (!response.ok) {
    throw new Error(`Ollama API error: ${response.statusText}`);
  }
  const data = await response.json();
  return data.models;
};

const listModels = async (
  baseUrl: string | undefined,
  apiKey: string | null,
): Promise<AiProviderModel[]> => {
  try {
    return (await fetchTags(baseUrl, apiKey)).map((model) => ({
      id: model.name,
      name: model.name,
      description: `Size: ${(model.size / 1024 / 1024 / 1024).toFixed(1)}GB`,
      supportsStreaming: true,
    }));
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Failed to fetch Ollama models:', error);
    // Return fallback models
    return [
      { id: 'llama3.2', name: 'Llama 3.2', supportsStreaming: true },
      { id: 'llama2', name: 'Llama 2', supportsStreaming: true },
      { id: 'mistral', name: 'Mistral', supportsStreaming: true },
    ];
  }
};

const createModel = (
  configuredBaseUrl: string | undefined,
  apiKey: string | null,
  modelId: string,
) => {
  const baseURL = normalizeOllamaBaseUrl(configuredBaseUrl);
  const ollama = createOllama({
    baseURL,
    ...(shouldAttachOllamaAuth(baseURL, apiKey)
      ? { headers: buildOllamaHeaders(apiKey) }
      : {}),
  });
  return ollama(modelId);
};

/**
 * Ollama: a local server needs no key; a remote self-hosted one may use
 * bearer auth; ollama.com needs a key.
 */
export const ollamaProvider: AiProviderDefinition = {
  type: TYPE,
  requiresApiKey: (config) => isHostedOllamaCloudUrl(config?.baseUrl),
  clearsEmptyApiKey: true,
  completionModel: 'llama2',
  defaultModel: async (context) => {
    const apiKey = await apiKeyOf(context);
    return discoverDefaultModel(
      TYPE,
      async () => (await fetchTags(context.config.baseUrl, apiKey))?.[0]?.name,
      'llama3.2',
    );
  },
  createModel: async (context) => {
    const apiKey = await apiKeyOf(context);
    if (isHostedOllamaCloudUrl(context.config.baseUrl) && !apiKey) {
      throw new Error(
        'No API key configured for hosted Ollama. Please add credentials in Settings.',
      );
    }
    return createModel(context.config.baseUrl, apiKey, context.modelId);
  },
  listModels: async (context) => {
    const apiKey = await apiKeyOf(context);
    if (isHostedOllamaCloudUrl(context.config.baseUrl) && !apiKey) return [];
    return listModels(context.config.baseUrl, apiKey);
  },
  prepareTest: async (context) => {
    const { baseUrl } = context.config;
    const apiKey = await apiKeyOf(context);
    if (isHostedOllamaCloudUrl(baseUrl) && !apiKey) {
      return { error: 'No API key provided for hosted Ollama provider' };
    }
    const models = await listModels(baseUrl, apiKey);
    const modelId = await fetchTags(baseUrl, apiKey)
      .then((tags) => tags?.[0]?.name || 'llama3.2')
      .catch(() => 'llama3.2');
    return { model: createModel(baseUrl, apiKey, modelId), models };
  },
  probe: async (context) => {
    try {
      const { baseUrl } = context.config;
      const apiKey = await apiKeyOf(context);
      const response = await fetch(buildOllamaTagsUrl(baseUrl), {
        headers: shouldAttachOllamaAuth(baseUrl, apiKey)
          ? buildOllamaHeaders(apiKey)
          : undefined,
      });
      return response.ok;
    } catch {
      return false;
    }
  },
};

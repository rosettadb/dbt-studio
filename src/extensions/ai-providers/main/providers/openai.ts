import { createOpenAI } from '@ai-sdk/openai';
import type {
  AiProviderDefinition,
  AiProviderModel,
} from '../../../../extensionApi/main';
import {
  discoverDefaultModel,
  missingApiKeyMessage,
  missingTestApiKeyMessage,
} from './discovery';
import { openAiSpeech } from './openaiSpeech';
import { openAiEffort } from './effort';

const TYPE = 'openai';
const MODELS_URL = 'https://api.openai.com/v1/models';

type ListedModel = { id: string; context_window?: number };

/** What the models API lists for the key. Throws when it cannot be read. */
const fetchListedModels = async (apiKey: string): Promise<ListedModel[]> => {
  const response = await fetch(MODELS_URL, {
    headers: { Authorization: `Bearer ${apiKey}` },
  });
  if (!response.ok) {
    throw new Error(`OpenAI API error: ${response.statusText}`);
  }
  const data = await response.json();
  return data.data;
};

/** The chat models among them, newest name first. */
const chatModelIds = (models: ListedModel[]): string[] =>
  models
    .map((model) => model.id)
    .filter(
      (id) =>
        id.startsWith('gpt-') || id.startsWith('o1-') || id.startsWith('o3-'),
    )
    .sort((a, b) => b.localeCompare(a));

const listModels = async (
  apiKey?: string | null,
): Promise<AiProviderModel[]> => {
  try {
    if (!apiKey) return [];
    return chatModelIds(await fetchListedModels(apiKey)).map((id) => ({
      id,
      name: id,
      supportsStreaming: true,
    }));
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Failed to fetch OpenAI models:', error);
    // Return fallback models
    return [
      { id: 'gpt-4.1', name: 'GPT-4.1', supportsStreaming: true },
      { id: 'gpt-4o', name: 'GPT-4o', supportsStreaming: true },
      { id: 'gpt-4o-mini', name: 'GPT-4o Mini', supportsStreaming: true },
    ];
  }
};

/** OpenAI with an API key. */
export const openAiProvider: AiProviderDefinition = {
  type: TYPE,
  requiresApiKey: () => true,
  speech: openAiSpeech,
  effort: openAiEffort,
  completionModel: 'gpt-4.1',
  defaultModel: async ({ getApiKey }) => {
    const apiKey = await getApiKey();
    return discoverDefaultModel(
      TYPE,
      async () => {
        if (!apiKey) throw new Error('API key required for OpenAI');
        return chatModelIds(await fetchListedModels(apiKey))[0];
      },
      'gpt-4o',
    );
  },
  createModel: async ({ getApiKey, modelId }) => {
    const apiKey = await getApiKey();
    if (!apiKey) throw new Error(missingApiKeyMessage(TYPE));
    // Use .chat() to force the Chat Completions API (/v1/chat/completions).
    // In @ai-sdk/openai v3+, calling the provider directly routes to the
    // Responses API (/v1/responses) which enforces strict JSON schema rules
    // that are incompatible with optional fields in structured output schemas.
    return createOpenAI({ apiKey }).chat(modelId);
  },
  listModels: async ({ getApiKey }) => listModels(await getApiKey()),
  prepareTest: async ({ getApiKey }) => {
    const apiKey = await getApiKey();
    if (!apiKey) return { error: missingTestApiKeyMessage(TYPE) };
    const modelId = await fetchListedModels(apiKey)
      .then((models) => chatModelIds(models)[0] || 'gpt-4o')
      .catch(() => 'gpt-4o');
    const models = await listModels(apiKey);
    return { model: createOpenAI({ apiKey })(modelId), models };
  },
  fetchContextWindows: async ({ getApiKey }) => {
    const apiKey = await getApiKey();
    if (!apiKey) return {};
    const windows: Record<string, number> = {};
    (await fetchListedModels(apiKey)).forEach((model) => {
      if (model.context_window) windows[model.id] = model.context_window;
    });
    return windows;
  },
};

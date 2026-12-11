import { createGoogleGenerativeAI } from '@ai-sdk/google';
import type {
  AiProviderDefinition,
  AiProviderModel,
} from '../../../../extensionApi/main';
import {
  discoverDefaultModel,
  missingApiKeyMessage,
  missingTestApiKeyMessage,
} from './discovery';
import { geminiEffort } from './effort';

const TYPE = 'gemini';
const MODELS_URL = 'https://generativelanguage.googleapis.com/v1beta/models';

type ListedModel = {
  /** `models/gemini-2.5-flash` */
  name: string;
  displayName?: string;
  description?: string;
  inputTokenLimit?: number;
  supportedGenerationMethods?: string[];
};

/** `models/gemini-2.5-flash` -> `gemini-2.5-flash` */
const idOf = (model: ListedModel): string =>
  model.name.split('/').pop() as string;

/** What the models API lists for the key. Throws when it cannot be read. */
const fetchListedModels = async (apiKey: string): Promise<ListedModel[]> => {
  const response = await fetch(`${MODELS_URL}?key=${apiKey}`);
  if (!response.ok) {
    throw new Error(`Gemini API error: ${response.statusText}`);
  }
  const data = await response.json();
  return data.models;
};

/** The Gemini models that generate content, newest name first. */
const chatModels = (models: ListedModel[]): ListedModel[] =>
  models
    .filter(
      (model) =>
        model.supportedGenerationMethods?.includes('generateContent') &&
        model.name.includes('gemini'),
    )
    .sort((a, b) => b.name.localeCompare(a.name));

const listModels = async (
  apiKey?: string | null,
): Promise<AiProviderModel[]> => {
  try {
    if (!apiKey) return [];
    return chatModels(await fetchListedModels(apiKey))
      .map((model) => ({
        id: idOf(model),
        name: model.displayName || idOf(model),
        description: model.description,
        supportsStreaming: true,
      }))
      .sort((a, b) => b.id.localeCompare(a.id));
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('Failed to fetch Gemini models:', error);
    // Return fallback models
    return [
      {
        id: 'gemini-2.5-flash',
        name: 'Gemini 2.5 Flash',
        supportsStreaming: true,
      },
      {
        id: 'gemini-2.5-pro',
        name: 'Gemini 2.5 Pro',
        supportsStreaming: true,
      },
      {
        id: 'gemini-2.0-flash',
        name: 'Gemini 2.0 Flash',
        supportsStreaming: true,
      },
    ];
  }
};

/** The id of the first model the API lists, or undefined. */
const firstModelId = async (apiKey: string): Promise<string | undefined> => {
  const [first] = chatModels(await fetchListedModels(apiKey));
  return first ? idOf(first) : undefined;
};

/** Google Gemini with an API key. */
export const geminiProvider: AiProviderDefinition = {
  type: TYPE,
  requiresApiKey: () => true,
  effort: geminiEffort,
  completionModel: 'gemini-2.5-flash',
  defaultModel: async ({ getApiKey }) => {
    const apiKey = await getApiKey();
    return discoverDefaultModel(
      TYPE,
      async () => {
        if (!apiKey) throw new Error('API key required for Gemini');
        return firstModelId(apiKey);
      },
      'gemini-2.5-flash',
    );
  },
  createModel: async ({ getApiKey, modelId }) => {
    const apiKey = await getApiKey();
    if (!apiKey) throw new Error(missingApiKeyMessage(TYPE));
    return createGoogleGenerativeAI({ apiKey })(modelId);
  },
  listModels: async ({ getApiKey }) => listModels(await getApiKey()),
  prepareTest: async ({ getApiKey }) => {
    const apiKey = await getApiKey();
    if (!apiKey) return { error: missingTestApiKeyMessage(TYPE) };
    const modelId = await firstModelId(apiKey)
      .then((id) => id || 'gemini-2.5-flash')
      .catch(() => 'gemini-2.5-flash');
    const models = await listModels(apiKey);
    return { model: createGoogleGenerativeAI({ apiKey })(modelId), models };
  },
  fetchContextWindows: async ({ getApiKey }) => {
    const apiKey = await getApiKey();
    if (!apiKey) return {};
    const windows: Record<string, number> = {};
    (await fetchListedModels(apiKey)).forEach((model) => {
      if (model.inputTokenLimit) windows[idOf(model)] = model.inputTokenLimit;
    });
    return windows;
  },
};

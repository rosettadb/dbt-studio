import { createAnthropic } from '@ai-sdk/anthropic';
import type {
  AiProviderDefinition,
  AiProviderModel,
} from '../../../../extensionApi/main';
import { missingApiKeyMessage, missingTestApiKeyMessage } from './discovery';
import { anthropicEffort } from './effort';

const TYPE = 'anthropic';
// Anthropic doesn't have a public models API: the latest known model.
const LATEST_MODEL = 'claude-sonnet-4-6';

// Anthropic doesn't have a public models API endpoint: the known models.
const MODELS: AiProviderModel[] = [
  {
    id: 'claude-sonnet-4-6',
    name: 'Claude Sonnet 4.6',
    supportsStreaming: true,
  },
  {
    id: 'claude-4.1-sonnet-20250815',
    name: 'Claude 4.1 Sonnet',
    supportsStreaming: true,
  },
  {
    id: 'claude-3-5-sonnet-20241022',
    name: 'Claude 3.5 Sonnet',
    supportsStreaming: true,
  },
];

/** Anthropic Claude with an API key. */
export const anthropicProvider: AiProviderDefinition = {
  type: TYPE,
  requiresApiKey: () => true,
  effort: anthropicEffort,
  completionModel: 'claude-4.1-sonnet-20250815',
  defaultModel: () => LATEST_MODEL,
  createModel: async ({ getApiKey, modelId }) => {
    const apiKey = await getApiKey();
    if (!apiKey) throw new Error(missingApiKeyMessage(TYPE));
    return createAnthropic({ apiKey })(modelId);
  },
  listModels: async () => MODELS.map((model) => ({ ...model })),
  prepareTest: async ({ getApiKey }) => {
    const apiKey = await getApiKey();
    if (!apiKey) return { error: missingTestApiKeyMessage(TYPE) };
    return {
      model: createAnthropic({ apiKey })(LATEST_MODEL),
      models: MODELS.map((model) => ({ ...model })),
    };
  },
};

import type {
  AiProviderDefinition,
  AiProviderModel,
} from '../../../../extensionApi/main';
import ChatGptAuthService from '../chatgpt/chatgptAuth.service';
import { createChatGptModel } from '../chatgpt/chatgptModel';
import { CHATGPT_PROVIDER_TYPE } from '../../shared/chatgptAuth';
import {
  CHATGPT_CONTEXT_WINDOWS,
  CHATGPT_DEFAULT_MODEL,
  CHATGPT_INPUT_TOKEN_LIMIT,
  CHATGPT_MODELS,
  CHATGPT_PROVIDER_ID,
} from '../../shared/chatgptModels';
import { openAiEffort } from './effort';

const models = (): AiProviderModel[] =>
  CHATGPT_MODELS.map((model) => ({ ...model }));

/**
 * ChatGPT sign-in (Plan 71): OAuth tokens, no API key. The model's fetch
 * reads a fresh token on every request, so nothing credential-related is
 * built in.
 */
export const chatGptProvider: AiProviderDefinition = {
  type: CHATGPT_PROVIDER_TYPE,
  // The same models as with an API key, so the same levels. The `gpt-6`
  // models get none: `@ai-sdk/openai` does not take them for reasoning
  // models and would drop the option.
  effort: openAiEffort,
  completionModel: CHATGPT_DEFAULT_MODEL,
  defaultModel: () => CHATGPT_DEFAULT_MODEL,
  createModel: ({ providerId, modelId }) =>
    createChatGptModel(
      (options) => ChatGptAuthService.getValidCredential(providerId, options),
      modelId,
    ),
  // The ChatGPT endpoint has no models API: the fixed list.
  listModels: async () => models(),
  prepareTest: async ({ config, credentials }) => {
    // Test Connection before the provider is saved: use the pending
    // sign-in from the dialog. Only the login ID crosses IPC.
    const pendingLoginId = credentials.pendingLoginId || config.pendingLoginId;
    if (!pendingLoginId) return { error: 'Sign in with ChatGPT first.' };
    return {
      model: createChatGptModel(
        () => ChatGptAuthService.getPendingCredential(pendingLoginId),
        config.model || CHATGPT_DEFAULT_MODEL,
      ),
      models: models(),
    };
  },
  /**
   * The settings carry a `pendingLoginId`, never a key. For a new provider
   * the pending OAuth credential moves to its keystore entry once the row
   * exists; "Sign in again" on an existing one moves it right away.
   */
  prepareSave: async ({ config, providerId }) => {
    // An API key never belongs to a ChatGPT sign-in; drop it if present.
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { pendingLoginId, apiKey, ...configToSave } = config;
    const hasLogin = typeof pendingLoginId === 'string' && pendingLoginId;

    if (providerId === undefined) {
      if (!hasLogin) {
        throw new Error('Sign in with ChatGPT before creating the provider.');
      }
      return {
        config: { ...configToSave, authKind: 'oauth' },
        afterCreate: (newProviderId) =>
          ChatGptAuthService.adoptPendingLogin(pendingLoginId, newProviderId),
      };
    }

    if (hasLogin) {
      await ChatGptAuthService.adoptPendingLogin(pendingLoginId, providerId);
      configToSave.signedOut = false;
    }
    return { config: { ...configToSave, authKind: 'oauth' } };
  },
  // The caps of a ChatGPT sign-in apply to the model it built only, so the
  // same model ID on an OpenAI API key keeps its own context window.
  contextWindowOf: (modelId, sdkProvider) =>
    sdkProvider === CHATGPT_PROVIDER_ID
      ? (CHATGPT_CONTEXT_WINDOWS[modelId] ?? CHATGPT_INPUT_TOKEN_LIMIT)
      : undefined,
};

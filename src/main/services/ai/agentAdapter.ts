// Agent Adapter - Credential Bridge for Vercel AI SDK v6
// This file bridges SecureStorageService (existing credential store) with Vercel AI SDK v6.
// Nothing else in the credential system changes.

import { defaultSettingsMiddleware, wrapLanguageModel } from 'ai';
import MainDatabaseService from '../mainDatabase.service';
import {
  requireAiProvider,
  type AiProviderSdkModel,
} from './providers/aiProviders';
import { savedAiProviderContext } from './providers/aiProviderContext';

async function maybeWrapWithDevtools<TModel>(model: TModel): Promise<TModel> {
  if (process.env.NODE_ENV === 'production') {
    return model;
  }

  try {
    const { devToolsMiddleware } = await import('@ai-sdk/devtools');
    return wrapLanguageModel({
      model: model as any,
      middleware: devToolsMiddleware(),
    }) as TModel;
  } catch {
    return model;
  }
}

/** What a conversation chose for its runs, next to the model. */
export interface VercelModelChoice {
  /**
   * The saved provider to use instead of the active one. A provider that no
   * longer exists is an error: the conversation has to pick another model.
   */
  providerId?: number;
  /**
   * The effort level to ask the model for. Left out when the model of the
   * run does not have that level.
   */
  effort?: string;
}

/**
 * Reads the active provider from existing DB + keychain and returns
 * a Vercel AI SDK v6 LanguageModel instance.
 *
 * How the model is built is the business of the provider's definition
 * (`api.ai.providers.add`); the credentials stay in SecureStorageService.
 *
 * `choice` is what a conversation picked for itself: another saved provider
 * than the active one, and an effort level.
 */
export async function getVercelModel(
  requestedModel?: string,
  choice: VercelModelChoice = {},
): Promise<AiProviderSdkModel> {
  let provider;
  if (choice.providerId !== undefined && choice.providerId !== null) {
    provider = await MainDatabaseService.getProvider(choice.providerId);
    if (!provider) {
      throw new Error(
        'The AI provider chosen for this conversation no longer exists. Pick another model.',
      );
    }
  } else {
    provider = await MainDatabaseService.getActiveProvider();
    if (!provider) {
      throw new Error(
        'No active AI provider configured. Please configure a provider in Settings.',
      );
    }
  }

  const definition = requireAiProvider(provider.type);
  const context = savedAiProviderContext(provider);

  // Determine model: requested > configured > the provider's default
  const modelId =
    requestedModel ||
    context.config.model ||
    (await definition.defaultModel(context));

  const built = await definition.createModel({ ...context, modelId });
  const effortOptions =
    choice.effort &&
    definition.effort?.levelsOf(modelId).includes(choice.effort)
      ? definition.effort.providerOptions(modelId, choice.effort)
      : undefined;
  // The effort rides on every call of the run as provider options. Options
  // a call sets itself still win over these.
  const model = effortOptions
    ? (wrapLanguageModel({
        model: built as any,
        middleware: defaultSettingsMiddleware({
          settings: { providerOptions: effortOptions },
        }),
      }) as AiProviderSdkModel)
    : built;

  return maybeWrapWithDevtools(model);
}

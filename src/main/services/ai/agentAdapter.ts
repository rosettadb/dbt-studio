// Agent Adapter - Credential Bridge for Vercel AI SDK v6
// This file bridges SecureStorageService (existing credential store) with Vercel AI SDK v6.
// Nothing else in the credential system changes.

import { wrapLanguageModel } from 'ai';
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

/**
 * Reads the active provider from existing DB + keychain and returns
 * a Vercel AI SDK v6 LanguageModel instance.
 *
 * How the model is built is the business of the provider's definition
 * (`api.ai.providers.add`); the credentials stay in SecureStorageService.
 */
export async function getVercelModel(
  requestedModel?: string,
): Promise<AiProviderSdkModel> {
  const activeProvider = await MainDatabaseService.getActiveProvider();
  if (!activeProvider) {
    throw new Error(
      'No active AI provider configured. Please configure a provider in Settings.',
    );
  }

  const definition = requireAiProvider(activeProvider.type);
  const context = savedAiProviderContext(activeProvider);

  // Determine model: requested > configured > the provider's default
  const modelId =
    requestedModel ||
    context.config.model ||
    (await definition.defaultModel(context));

  return maybeWrapWithDevtools(
    await definition.createModel({ ...context, modelId }),
  );
}

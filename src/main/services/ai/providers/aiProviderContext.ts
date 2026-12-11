import SecureStorageService from '../../secureStorage.service';
import { parseAiProviderConfig, type AiProviderContext } from './aiProviders';

/**
 * What the definition of a saved provider works with: the settings of its
 * row and its API key in the system keystore. The keystore is read when the
 * definition first asks for the key, and once.
 */
export const savedAiProviderContext = (provider: {
  id: number;
  type: string;
  config: unknown;
}): AiProviderContext & { providerId: number } => {
  let apiKey: Promise<string | null> | undefined;
  return {
    providerId: provider.id,
    config: parseAiProviderConfig(provider.config),
    getApiKey: () => {
      apiKey ??= SecureStorageService.getAIProviderCredential(
        provider.id,
        provider.type,
      );
      return apiKey;
    },
  };
};

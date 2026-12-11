import { generateText } from 'ai';
import MainDatabaseService from '../mainDatabase.service';
import SecureStorageService from '../secureStorage.service';
import { AIProvider, NewAIProvider } from '../../schemas/mainDatabase.schema';
import { getVercelModel } from './agentAdapter';
import { HealthStatus } from './types/provider.types';
import { cacheContextWindows } from './tokenEstimator';
import {
  aiProviderUnavailableMessage,
  findAiProvider,
  parseAiProviderConfig,
  requireAiProvider,
  type AiProviderDefinition,
} from './providers/aiProviders';
import { savedAiProviderContext } from './providers/aiProviderContext';
import {
  CompletionRequest,
  CompletionResponse,
  TypedCompletionRequest,
} from './types/completion.types';

export interface ProviderTestResult {
  success: boolean;
  error?: string;
  models?: any[];
  message?: string;
  latencyMs?: number;
  modelsAvailable?: number;
}

export class AIProviderManager {
  private static providers: Map<string, any> = new Map();

  /**
   * @deprecated Use getVercelModel() from agentAdapter.ts instead.
   * This method is kept for backward compatibility only.
   * Returns the selected model name and provider type.
   */
  static async getInitializedActiveProviderAndModel(
    requestedModel?: string,
  ): Promise<{
    selectedModel: string;
    providerType: string;
  }> {
    // Get the active provider from DB
    const activeProvider = await MainDatabaseService.getActiveProvider();
    if (!activeProvider) {
      throw new Error(
        'No active AI provider configured. Please configure and activate a provider in settings.',
      );
    }

    // Parse provider config
    let config: any = {};
    try {
      config =
        typeof activeProvider.config === 'string'
          ? JSON.parse(activeProvider.config)
          : activeProvider.config || {};
    } catch (configError) {
      throw new Error(
        'Invalid provider configuration. Please reconfigure the provider in settings.',
      );
    }

    // Select model
    const selectedModel =
      requestedModel && requestedModel.trim().length > 0
        ? requestedModel
        : this.getDefaultModelForProvider(activeProvider.type, config);

    return {
      selectedModel,
      providerType: activeProvider.type,
    };
  }

  static async createProvider(
    providerData: NewAIProvider,
  ): Promise<AIProvider> {
    const definition = requireAiProvider(providerData.type);
    if (definition.prepareSave) {
      return this.createWithOwnCredential(definition, providerData);
    }
    try {
      // Extract API key before saving to database
      let apiKey: string | null = null;
      if (providerData.type && providerData.config) {
        let config: any;

        // Handle both string and object config formats
        if (typeof providerData.config === 'string') {
          try {
            config = JSON.parse(providerData.config);
          } catch (parseError) {
            // eslint-disable-next-line no-console
            console.error(
              '[PROVIDER MANAGER] Failed to parse config string:',
              parseError,
            );
            throw new Error('Invalid config format');
          }
        } else if (typeof providerData.config === 'object') {
          config = providerData.config as any;
        }

        if (config && config.apiKey) {
          apiKey = config.apiKey;

          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          const { apiKey: removedKey, ...configWithoutKey } = config;

          // Always store config as JSON string in database WITHOUT API key
          providerData.config = JSON.stringify(configWithoutKey);
        } else if (config) {
          providerData.config =
            typeof providerData.config === 'string'
              ? providerData.config
              : JSON.stringify(config);
        }
      }

      // Create provider in database
      const newProvider = await MainDatabaseService.saveProvider(providerData);

      // Store API key in secure storage with provider ID
      if (apiKey && newProvider.id) {
        await SecureStorageService.setAIProviderCredential(
          newProvider.id,
          newProvider.type as any,
          apiKey,
        );
      }

      return newProvider;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[PROVIDER MANAGER] Failed to create AI provider:', error);
      throw error;
    }
  }

  /**
   * A provider that keeps something else than an API key (a sign-in): its
   * definition says what is saved. The row is saved first, then the
   * definition stores its credential for the new provider. If that fails,
   * the row is removed so no provider exists without a credential.
   */
  private static async createWithOwnCredential(
    definition: AiProviderDefinition,
    providerData: NewAIProvider,
  ): Promise<AIProvider> {
    const { config, afterCreate } = await definition.prepareSave!({
      config: parseAiProviderConfig(providerData.config),
    });

    const newProvider = await MainDatabaseService.saveProvider({
      ...providerData,
      config: JSON.stringify(config),
    });
    if (afterCreate) {
      try {
        await afterCreate(newProvider.id);
      } catch (error) {
        await MainDatabaseService.deleteProvider(newProvider.id);
        throw error;
      }
    }
    return newProvider;
  }

  static async updateProvider(
    id: number,
    updates: Partial<NewAIProvider>,
  ): Promise<AIProvider> {
    const definition =
      updates.type && updates.config
        ? requireAiProvider(updates.type)
        : undefined;
    if (definition?.prepareSave) {
      // A sign-in, not an API key: the definition says what is saved.
      const { config } = await definition.prepareSave({
        config: parseAiProviderConfig(updates.config),
        providerId: id,
      });
      updates.config = JSON.stringify(config);
      await MainDatabaseService.updateProvider(id, updates);
      const updated = await MainDatabaseService.getProvider(id);
      if (!updated) throw new Error(`Provider ${id} not found after update`);
      return updated;
    }
    try {
      // Handle API key updates if present
      if (updates.type && updates.config) {
        let config: any;

        // Parse config if it's a string, otherwise use as object
        if (typeof updates.config === 'string') {
          try {
            config = JSON.parse(updates.config);
          } catch (parseError) {
            // eslint-disable-next-line no-console
            console.error(
              '[PROVIDER MANAGER] Failed to parse config string:',
              parseError,
            );
            throw new Error('Invalid config format');
          }
        } else {
          config = updates.config as any;
        }

        const hasApiKeyUpdate =
          Object.prototype.hasOwnProperty.call(config, 'apiKey') &&
          config.apiKey !== undefined;
        const normalizedApiKey =
          typeof config.apiKey === 'string'
            ? config.apiKey.trim()
            : config.apiKey;

        if (hasApiKeyUpdate && normalizedApiKey) {
          await SecureStorageService.setAIProviderCredential(
            id,
            updates.type as any,
            normalizedApiKey,
          );

          // Remove API key from config before storing in database
          // eslint-disable-next-line @typescript-eslint/no-unused-vars
          const { apiKey, ...configWithoutKey } = config;

          // Always store as JSON string in database
          updates.config = JSON.stringify(configWithoutKey);
        } else {
          if (definition?.clearsEmptyApiKey && hasApiKeyUpdate) {
            await SecureStorageService.deleteAIProviderCredential(
              id,
              updates.type,
            );
          }

          if (hasApiKeyUpdate) {
            // Remove an empty API key from config before storing in database
            // eslint-disable-next-line @typescript-eslint/no-unused-vars
            const { apiKey, ...configWithoutKey } = config;

            updates.config = JSON.stringify(configWithoutKey);
          } else {
            updates.config = JSON.stringify(config);
          }
        }
      }
      // Update provider in database
      await MainDatabaseService.updateProvider(id, updates);
      const updatedProvider = await MainDatabaseService.getProvider(id);
      if (!updatedProvider) {
        // eslint-disable-next-line no-console
        console.error(
          '[PROVIDER MANAGER] Provider not found after update:',
          id,
        );
        throw new Error(`Provider ${id} not found after update`);
      }
      return updatedProvider;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[PROVIDER MANAGER] Failed to update AI provider:', error);
      throw error;
    }
  }

  static async deleteProvider(id: number): Promise<void> {
    try {
      const provider = await MainDatabaseService.getProvider(id);
      if (provider) {
        try {
          await SecureStorageService.deleteAIProviderCredential(
            provider.id!,
            provider.type,
          );
        } catch (credError) {
          // eslint-disable-next-line no-console
          console.error(
            '[PROVIDER MANAGER] Failed to delete AI provider credential:',
            credError,
          );
          // Continue with deletion even if credential deletion fails
        }
      }

      // Delete from database
      await MainDatabaseService.deleteProvider(id);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[PROVIDER MANAGER] Failed to delete AI provider:', error);
      throw error;
    }
  }

  static async setActiveProvider(id: string): Promise<void> {
    try {
      await MainDatabaseService.setActiveProvider(parseInt(id, 10));

      // Fire-and-forget: refresh context window cache for the newly active
      // provider, when its definition can read the sizes from its API.
      const provider = await MainDatabaseService.getProvider(parseInt(id, 10));
      const definition = provider && findAiProvider(provider.type);
      if (provider && definition?.fetchContextWindows) {
        definition
          .fetchContextWindows(savedAiProviderContext(provider))
          .then(cacheContextWindows)
          .catch(() => {
            // silently ignored — fallback table is always available
          });
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Failed to set active provider:', error);
      throw error;
    }
  }

  static async testTemporaryProvider(
    config: NewAIProvider,
    credentials: Record<string, any>,
  ): Promise<ProviderTestResult> {
    try {
      const startTime = Date.now();

      // Parse the provider config
      const parsedConfig = parseAiProviderConfig(config.config);

      const definition = findAiProvider(config.type);
      if (!definition) {
        return {
          success: false,
          error: aiProviderUnavailableMessage(config.type),
        };
      }

      const apiKey = credentials.apiKey || parsedConfig.apiKey;

      // Test DIRECTLY without touching the database at all: the definition
      // builds the model from what the dialog holds.
      const context = {
        config: parsedConfig,
        getApiKey: async () => apiKey || null,
        credentials,
      };
      const plan = await definition.prepareTest(context);
      if ('error' in plan) {
        return { success: false, error: plan.error };
      }
      const { model, models: discoveredModels } = plan;

      try {
        await generateText({
          model,
          prompt: 'Say "test successful" if you can read this.',
        });
      } catch (genError) {
        // If we successfully discovered models but generation fails (e.g. local compute error),
        // we still consider the connection successful.
        if (definition.probe && (await definition.probe(context))) {
          // eslint-disable-next-line no-console
          console.warn(
            '[PROVIDER MANAGER] Model generation failed, but connection works:',
            genError,
          );
          const latencyMs = Date.now() - startTime;
          return {
            success: true,
            message: 'Connected successfully, but model generation failed.',
            latencyMs,
            models: discoveredModels,
            modelsAvailable: discoveredModels.length,
          };
        }
        throw genError;
      }

      const latencyMs = Date.now() - startTime;

      return {
        success: true,
        message: 'Provider test successful',
        latencyMs,
        models: discoveredModels,
        modelsAvailable: discoveredModels.length,
      };
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(
        '[PROVIDER MANAGER] testTemporaryProvider - Test failed:',
        error,
      );
      return {
        success: false,
        error:
          error instanceof Error ? error.message : 'Unknown error occurred',
      };
    }
  }

  static async getProviderModels(providerId: string): Promise<any[]> {
    try {
      // Get provider from database
      const provider = await MainDatabaseService.getProvider(
        parseInt(providerId, 10),
      );
      if (!provider) {
        // eslint-disable-next-line no-console
        console.error(`Provider with ID ${providerId} not found`);
        return [];
      }

      // The provider's definition knows where its models are listed
      const definition = findAiProvider(provider.type);
      if (!definition) return [];
      const models = await definition.listModels(
        savedAiProviderContext(provider),
      );
      // The effort levels of each model, for the model picker of the AI
      // workspace. Models without levels stay as they are listed.
      const { effort } = definition;
      if (!effort) return models;
      return models.map((model) => {
        const efforts = effort.levelsOf(model.id);
        return efforts.length > 0 ? { ...model, efforts } : model;
      });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(`=== Failed to get models for provider ${providerId} ===`);
      // eslint-disable-next-line no-console
      console.error('Error details:', error);
      return [];
    }
  }

  static async testProvider(providerId: string): Promise<ProviderTestResult> {
    try {
      // Parse the providerId (it might be a string number)
      const id = parseInt(providerId, 10);
      if (Number.isNaN(id)) {
        return {
          success: false,
          error: `Invalid provider ID: ${providerId}`,
        };
      }

      // Get provider from database
      const provider = await MainDatabaseService.getProvider(id);
      if (!provider) {
        return {
          success: false,
          error: `Provider ${id} not found`,
        };
      }

      const definition = findAiProvider(provider.type);
      if (!definition) {
        return {
          success: false,
          error: aiProviderUnavailableMessage(provider.type),
        };
      }
      const context = savedAiProviderContext(provider);

      // A provider that cannot work without an API key fails early. A key
      // still in the saved settings counts (backward compatibility).
      if (definition.requiresApiKey?.(context.config)) {
        const apiKey = (await context.getApiKey()) || context.config.apiKey;
        if (!apiKey) {
          // eslint-disable-next-line no-console
          console.error(
            `[PROVIDER MANAGER] testProvider - No API key found for provider ${provider.type}`,
          );
          return {
            success: false,
            error: `No API key configured for ${provider.type} provider`,
          };
        }
      }

      // Test the connection using AI SDK v6
      try {
        const startTime = Date.now();

        // Temporarily set as active to test
        const previousActive = await MainDatabaseService.getActiveProvider();

        await MainDatabaseService.setActiveProvider(provider.id!);

        try {
          // Test with a simple completion
          const model = await getVercelModel();

          try {
            await generateText({
              model: model as any,
              prompt: 'Say "test successful" if you can read this.',
            });
          } catch (genError) {
            // If the connection succeeded (getVercelModel works) but generation fails
            // (e.g. compute error on local server), consider the connection successful.
            if (definition.probe && (await definition.probe(context))) {
              // eslint-disable-next-line no-console
              console.warn(
                '[PROVIDER MANAGER] testProvider - generateText failed, but connection works:',
                genError,
              );
            } else {
              throw genError;
            }
          }

          const latencyMs = Date.now() - startTime;

          // Restore previous active provider
          if (previousActive) {
            await MainDatabaseService.setActiveProvider(previousActive.id!);
          }

          return {
            success: true,
            message: 'Provider test successful',
            latencyMs,
            models: [],
            modelsAvailable: 0,
          };
        } catch (testError) {
          // eslint-disable-next-line no-console
          console.error(
            '[PROVIDER MANAGER] testProvider - generateText failed:',
            testError,
          );

          // Restore previous active provider
          if (previousActive) {
            await MainDatabaseService.setActiveProvider(previousActive.id!);
          }
          throw testError;
        }
      } catch (testError) {
        // eslint-disable-next-line no-console
        console.error(
          `[PROVIDER MANAGER] testProvider - Connection test failed:`,
          testError,
        );
        return {
          success: false,
          error: `Connection test failed: ${
            testError instanceof Error ? testError.message : 'Unknown error'
          }`,
        };
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(
        `[PROVIDER MANAGER] testProvider - Unexpected error testing provider ${providerId}:`,
        error,
      );
      return {
        success: false,
        error:
          error instanceof Error ? error.message : 'Unknown error occurred',
      };
    }
  }

  static async getAllAvailableModels(): Promise<Map<string, any[]>> {
    try {
      const modelsMap = new Map<string, any[]>();

      // Get all providers from database
      const dbProviders = await MainDatabaseService.getProviders();

      dbProviders.forEach((provider) => {
        modelsMap.set(provider.id.toString(), []);
      });

      return modelsMap;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('Failed to get all available models:', error);
      throw error;
    }
  }

  static async generateCompletion<T = any>(
    request: CompletionRequest<T>,
  ): Promise<CompletionResponse<T>> {
    try {
      // Get the active provider info
      const { selectedModel } = await this.getInitializedActiveProviderAndModel(
        request.model,
      );

      // Use AI SDK v6 generateText
      const model = await getVercelModel(selectedModel);

      // Use prompt from request
      const prompt = request.prompt || '';

      const result = await generateText({
        model: model as any,
        prompt,
        temperature: request.temperature,
      });

      return {
        content: result.text,
        model: selectedModel,
        providerId: selectedModel,
        usage: {
          promptTokens: 0, // AI SDK v6 doesn't provide separate prompt tokens
          completionTokens: 0, // AI SDK v6 doesn't provide separate completion tokens
          totalTokens: result.usage.totalTokens || 0,
        },
      } as CompletionResponse<T>;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(error);
      throw error;
    }
  }

  /**
   * Strongly typed completion method with schema validation
   */
  static async generateTypedCompletion<T>(
    request: TypedCompletionRequest<T>,
  ): Promise<CompletionResponse<T>> {
    return this.generateCompletion<T>(request);
  }

  // Helper method to get default model for a provider
  private static getDefaultModelForProvider(
    providerType: string,
    config: any,
  ): string {
    // First priority: Use the model from provider config if it's valid
    if (typeof config.model === 'string' && config.model.trim().length > 0) {
      return config.model;
    }

    // Second priority: the provider's own default, then Studio's
    return findAiProvider(providerType)?.completionModel || 'gpt-4o';
  }

  static async getProviderStatus(providerId: string): Promise<HealthStatus> {
    try {
      // Parse the providerId (it might be a string number)
      const id = parseInt(providerId, 10);
      if (Number.isNaN(id)) {
        throw new Error(`Invalid provider ID: ${providerId}`);
      }

      // Get provider from database
      const provider = await MainDatabaseService.getProvider(id);
      if (!provider) {
        return {
          status: 'unhealthy',
          lastCheck: new Date(),
          error: `Provider ${id} not found`,
        };
      }

      // If provider is not active, return degraded status
      if (!provider.isActive) {
        return {
          status: 'degraded',
          lastCheck: new Date(),
          error: 'Provider is not active',
        };
      }

      const definition = findAiProvider(provider.type);
      if (!definition) {
        return {
          status: 'unhealthy',
          lastCheck: new Date(),
          error: aiProviderUnavailableMessage(provider.type),
        };
      }
      const context = savedAiProviderContext(provider);

      // A provider that cannot work without an API key fails early
      if (
        definition.requiresApiKey?.(context.config) &&
        !(await context.getApiKey())
      ) {
        return {
          status: 'unhealthy',
          lastCheck: new Date(),
          error: 'No API key configured',
        };
      }

      // Perform a quick health check using AI SDK v6
      try {
        const startTime = Date.now();

        // Temporarily set as active to test
        const previousActive = await MainDatabaseService.getActiveProvider();
        await MainDatabaseService.setActiveProvider(provider.id!);

        try {
          // Test with a simple completion
          const model = await getVercelModel();
          try {
            await generateText({
              model: model as any,
              prompt: 'Say "test successful" if you can read this.',
            });
          } catch (genError) {
            if (definition.probe && (await definition.probe(context))) {
              // eslint-disable-next-line no-console
              console.warn(
                '[PROVIDER MANAGER] getProviderStatus - generateText failed, but connection works:',
                genError,
              );
            } else {
              throw genError;
            }
          }

          const responseTimeMs = Date.now() - startTime;

          // Restore previous active provider
          if (previousActive) {
            await MainDatabaseService.setActiveProvider(previousActive.id!);
          }

          return {
            status: 'healthy',
            lastCheck: new Date(),
            responseTimeMs,
          };
        } catch (testError) {
          // Restore previous active provider
          if (previousActive) {
            await MainDatabaseService.setActiveProvider(previousActive.id!);
          }

          const responseTimeMs = Date.now() - startTime;
          return {
            status: 'degraded',
            lastCheck: new Date(),
            responseTimeMs,
            error:
              testError instanceof Error
                ? testError.message
                : 'Connection test failed',
          };
        }
      } catch (testError) {
        return {
          status: 'unhealthy',
          lastCheck: new Date(),
          error: `Health check failed: ${
            testError instanceof Error ? testError.message : 'Unknown error'
          }`,
        };
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(`Failed to get provider status ${providerId}:`, error);
      return {
        status: 'unhealthy',
        lastCheck: new Date(),
        error:
          error instanceof Error ? error.message : 'Unknown error occurred',
      };
    }
  }
}
export default AIProviderManager;

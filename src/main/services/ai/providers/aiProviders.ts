import type { LanguageModel } from 'ai';
import type { AiSpeechAudio } from '../../../../types/aiSpeech';

/** A model of the AI SDK, as a provider builds it for a run. */
export type AiProviderSdkModel = Exclude<LanguageModel, string>;

/** One model a provider offers, for the model list of the settings. */
export interface AiProviderModel {
  id: string;
  name: string;
  description?: string;
  supportsStreaming: boolean;
  contextWindow?: number;
  /**
   * The effort levels the model can be asked for, weakest first. Absent or
   * empty: the model has none. Filled in by Studio from the definition's
   * `effort`; a definition does not set it.
   */
  efforts?: string[];
}

/**
 * Effort (how hard a model thinks before it answers) of a kind of provider
 * whose models have it.
 */
export interface AiProviderEffort {
  /** The levels of a model, weakest first. Empty: the model has none. */
  levelsOf: (modelId: string) => string[];
  /**
   * The provider options of the AI SDK that ask the model for a level, as
   * `providerOptions` of a call. Only asked for a level `levelsOf` named.
   */
  providerOptions: (
    modelId: string,
    level: string,
  ) => Record<string, Record<string, any>>;
}

/**
 * What a provider gets to work with: the settings of one provider row and
 * the way to its API key.
 */
export interface AiProviderContext {
  /**
   * Id of the saved provider. Absent while the Add AI Provider dialog tests
   * one that is not saved yet.
   */
  providerId?: number;
  /** The saved settings (base URL, model, ...). The API key is never in it. */
  config: Record<string, any>;
  /**
   * The API key: from the system keystore for a saved provider, the one
   * typed into the dialog for one that is not saved yet. The keystore is
   * read when this is first called, and once.
   */
  getApiKey: () => Promise<string | null>;
}

/** What `prepareTest` answers: the model to try, or why none can be tried. */
export type AiProviderTestPlan =
  | { model: AiProviderSdkModel; models: AiProviderModel[] }
  | { error: string };

/** What a kind of provider can do with speech. Both are optional. */
export interface AiProviderSpeech {
  /** The words of a recording (at most 25 MB). */
  transcribe?: (
    context: AiProviderContext,
    input: AiSpeechAudio & {
      /** ISO 639-1 code of the spoken language, when it is known. */
      language?: string;
    },
  ) => Promise<string>;
  /** A text (at most 4 000 characters), spoken. */
  synthesize?: (
    context: AiProviderContext,
    input: { text: string },
  ) => Promise<AiSpeechAudio>;
}

/**
 * A kind of AI provider (OpenAI, Ollama, ...): everything Studio needs to
 * run, list and test the providers of one `type`. Studio keeps the rows,
 * the keystore entries and the test itself; the definition says how its
 * type is reached.
 */
export interface AiProviderDefinition {
  /** The `type` of the provider rows it serves: `openai`. */
  type: string;
  /**
   * True when a provider with these settings cannot work without an API
   * key. Testing a saved provider then fails early with "No API key
   * configured". Without it, a key is never demanded.
   */
  requiresApiKey?: (config: Record<string, any>) => boolean;
  /**
   * Builds the model of a saved provider for a run. Throws, in words for
   * the user, when something it needs is missing.
   */
  createModel: (
    context: AiProviderContext & { providerId: number; modelId: string },
  ) => AiProviderSdkModel | Promise<AiProviderSdkModel>;
  /**
   * The model of a run when neither the request nor the saved settings name
   * one.
   */
  defaultModel: (context: AiProviderContext) => string | Promise<string>;
  /**
   * The model of a one-shot completion (`ai:completion:generate`) when the
   * saved settings name none. Studio uses `gpt-4o` without it.
   */
  completionModel?: string;
  /** The models to offer for a saved provider. */
  listModels: (context: AiProviderContext) => Promise<AiProviderModel[]>;
  /**
   * Effort, for a kind of provider whose models can be asked to think more
   * or less. The AI workspace offers the levels per conversation.
   */
  effort?: AiProviderEffort;
  /**
   * Test Connection of a provider that is not saved yet: the model Studio
   * sends its test prompt to and the models that were found, or why the
   * connection cannot be tried. `credentials` is what the dialog sent with
   * the test.
   */
  prepareTest: (
    context: AiProviderContext & { credentials: Record<string, any> },
  ) => Promise<AiProviderTestPlan>;
  /**
   * For servers that count as connected when they answer at all (a local
   * server whose model fails to load): asked after the test prompt failed.
   */
  probe?: (context: AiProviderContext) => Promise<boolean>;
  /**
   * For a provider that keeps something else than an API key (a sign-in):
   * turns the settings the dialog sent into the ones that are saved.
   * `providerId` is set when an existing provider is updated. `afterCreate`
   * runs once a new row exists; when it throws, the row is removed again.
   * A definition with this function gets no API key handling.
   */
  prepareSave?: (input: {
    config: Record<string, any>;
    providerId?: number;
  }) => Promise<{
    config: Record<string, any>;
    afterCreate?: (providerId: number) => Promise<void>;
  }>;
  /**
   * An update that sends an empty API key removes the stored one. Without
   * it the stored key stays.
   */
  clearsEmptyApiKey?: boolean;
  /**
   * The context windows of the provider's models, by model id, read from
   * its API when the provider becomes the active one.
   */
  fetchContextWindows?: (
    context: AiProviderContext,
  ) => Promise<Record<string, number>>;
  /**
   * The context window of a model this provider built, when it has its own
   * limits. `sdkProvider` is the `provider` of the AI SDK model. Undefined
   * leaves it to Studio's table.
   */
  contextWindowOf?: (
    modelId: string,
    sdkProvider: string | undefined,
  ) => number | undefined;
  /**
   * Speech, for a kind of provider that has it. Studio uses the active
   * provider when its kind has the capability that is asked for, otherwise
   * the first saved provider whose kind has it. Throw in words for the
   * user (a missing key, a refused request).
   */
  speech?: AiProviderSpeech;
}

const definitions = new Map<string, AiProviderDefinition>();

/**
 * Adds a kind of AI provider. Returns the function that takes it out
 * again. One definition per type.
 */
export const registerAiProvider = (
  definition: AiProviderDefinition,
): (() => void) => {
  if (definitions.has(definition.type)) {
    throw new Error(`There already is an AI provider "${definition.type}"`);
  }
  definitions.set(definition.type, definition);
  return () => {
    if (definitions.get(definition.type) === definition) {
      definitions.delete(definition.type);
    }
  };
};

/** The definition of a type, or undefined. */
export const findAiProvider = (
  type: string,
): AiProviderDefinition | undefined => definitions.get(type);

/** What is said when a saved provider's type has no definition. */
export const aiProviderUnavailableMessage = (type: string): string =>
  `The AI provider ${type} is not available: its extension is switched off.`;

/** The definition of a type. Throws when nobody registered it. */
export const requireAiProvider = (type: string): AiProviderDefinition => {
  const definition = definitions.get(type);
  if (!definition) throw new Error(aiProviderUnavailableMessage(type));
  return definition;
};

/** The definitions, in the order they were added. */
export const listAiProviders = (): ReadonlyArray<AiProviderDefinition> =>
  Array.from(definitions.values());

/** The saved settings of a provider row, whichever way they are stored. */
export const parseAiProviderConfig = (config: unknown): Record<string, any> =>
  (typeof config === 'string' ? JSON.parse(config) : config) || {};

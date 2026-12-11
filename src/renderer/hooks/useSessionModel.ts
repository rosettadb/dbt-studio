import { useCallback, useMemo, useSyncExternalStore } from 'react';
import {
  useGetAIProviders,
  useGetActiveAIProvider,
  type AIProvider,
} from '../controllers/aiProviders.controller';
import {
  getSessionModel,
  setSessionModel,
  subscribeToSessionModels,
  type SessionModelChoice,
} from '../services/sessionModels.store';

/** The model a saved AI provider was set up with; '' when it has none. */
export const providerModelOf = (provider?: AIProvider | null): string => {
  if (!provider?.config) return '';
  try {
    const config =
      typeof provider.config === 'string'
        ? JSON.parse(provider.config)
        : provider.config;
    const model = config?.model || config?.modelId;
    return typeof model === 'string' ? model : '';
  } catch {
    return '';
  }
};

/** What a run is told about the model, on top of the message. */
export interface SessionModelRun {
  providerId?: number;
  requestedModel?: string;
  effort?: string;
}

export interface SessionModel {
  /** The provider the conversation runs on; null when there is none. */
  provider: AIProvider | null;
  /** The model it runs on; '' when the provider names none. */
  model: string;
  /** How hard the model thinks, when that was picked. */
  effort?: string;
  /**
   * True when nothing was picked for the conversation (or what was picked
   * is gone): it runs on the active provider as that was set up.
   */
  isDefault: boolean;
  /** What is sent with each run. Empty for the default. */
  run: SessionModelRun;
  /** Picks a model for the conversation; `undefined` goes back to default. */
  setChoice: (choice: SessionModelChoice | undefined) => void;
}

/**
 * The model of one conversation of the AI workspace: what the user picked
 * for it, or the active provider. A pick whose provider was deleted counts
 * as no pick, so the conversation keeps working.
 */
export const useSessionModel = (
  sessionId: number | undefined,
): SessionModel => {
  const { data: providers = [] } = useGetAIProviders();
  const { data: activeProvider } = useGetActiveAIProvider();
  const getSnapshot = useCallback(
    () => getSessionModel(sessionId),
    [sessionId],
  );
  const choice = useSyncExternalStore(subscribeToSessionModels, getSnapshot);

  const setChoice = useCallback(
    (next: SessionModelChoice | undefined) => {
      if (sessionId !== undefined) setSessionModel(sessionId, next);
    },
    [sessionId],
  );

  return useMemo(() => {
    const chosenProvider = choice
      ? providers.find((provider) => provider.id === choice.providerId)
      : undefined;
    if (!choice || !chosenProvider) {
      return {
        provider: activeProvider ?? null,
        model: providerModelOf(activeProvider),
        effort: undefined,
        isDefault: true,
        run: {},
        setChoice,
      };
    }
    return {
      provider: chosenProvider,
      model: choice.model || providerModelOf(chosenProvider),
      effort: choice.effort,
      isDefault: false,
      run: {
        providerId: choice.providerId,
        requestedModel: choice.model,
        effort: choice.effort,
      },
      setChoice,
    };
  }, [choice, providers, activeProvider, setChoice]);
};

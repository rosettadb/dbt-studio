/**
 * The model of a run when the provider's settings name none: the first one
 * its API lists, else `fallback`. A provider without a fallback fails with
 * a message that asks for a model.
 */
export const discoverDefaultModel = async (
  type: string,
  discover: () => Promise<string | undefined>,
  fallback?: string,
): Promise<string> => {
  try {
    const found = await discover();
    if (found) return found;
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(
      '[ai-providers] Failed to fetch default model dynamically:',
      error,
    );
  }

  // Absolute fallback only if API fails
  if (fallback) return fallback;

  throw new Error(
    `Failed to discover models for ${type}. Please specify a model explicitly.`,
  );
};

/** What a run says when a provider that needs an API key has none. */
export const missingApiKeyMessage = (type: string): string =>
  `No API key configured for ${type}. Please add credentials in Settings.`;

/** What Test Connection says when no API key was typed in. */
export const missingTestApiKeyMessage = (type: string): string =>
  `No API key provided for ${type} provider`;

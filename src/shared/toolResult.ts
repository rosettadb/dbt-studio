type ToolResultEnvelope = {
  ok?: unknown;
  success?: unknown;
  error?: unknown;
  data?: {
    error?: unknown;
  };
};

const asEnvelope = (result: unknown): ToolResultEnvelope | null => {
  if (!result || typeof result !== 'object') return null;
  return result as ToolResultEnvelope;
};

/**
 * The tool set a call only switched on, without running the call: the AI
 * workspace stops a call of a set that was off and asks the model to call
 * again. Undefined for any other result.
 */
export const toolsetSwitchedOnBy = (result: unknown): string | undefined => {
  const toolset = (asEnvelope(result) as { switchedOnToolset?: unknown } | null)
    ?.switchedOnToolset;
  return typeof toolset === 'string' && toolset ? toolset : undefined;
};

export const isToolResultFailure = (result: unknown): boolean => {
  const envelope = asEnvelope(result);
  // A call that only switched its tool set on did not fail.
  if (toolsetSwitchedOnBy(result)) return false;
  return envelope?.ok === false || envelope?.success === false;
};

export const getToolResultError = (result: unknown): string | undefined => {
  const envelope = asEnvelope(result);
  if (!envelope) return undefined;
  const error = envelope.error ?? envelope.data?.error;
  if (typeof error === 'string' && error.trim()) return error;
  if (error instanceof Error) return error.message;
  return undefined;
};

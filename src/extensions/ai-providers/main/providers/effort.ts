import type { AiProviderEffort } from '../../../../extensionApi/main';

/**
 * Effort of the providers' models: which levels a model can be asked for and
 * how the AI SDK is told. None of the providers' APIs say which models take
 * an effort, so these are tables by model name, kept to what the installed
 * AI SDK packages accept and send.
 */

// ── OpenAI (API key and ChatGPT sign-in) ─────────────────────────────────────

/**
 * `@ai-sdk/openai` sends an effort only for what it takes for a reasoning
 * model (its `getOpenAILanguageModelCapabilities`); for any other model it
 * drops the option with a warning. The same test, so a level is offered
 * exactly when it is sent.
 */
const isOpenAiReasoningModel = (modelId: string): boolean =>
  modelId.startsWith('o1') ||
  modelId.startsWith('o3') ||
  modelId.startsWith('o4-mini') ||
  (modelId.startsWith('gpt-5') && !modelId.startsWith('gpt-5-chat'));

/**
 * Reasoning models that take no choice of effort: `o1-mini` and
 * `o1-preview` refuse the parameter, the `-pro` models only run at `high`.
 */
const hasFixedOpenAiEffort = (modelId: string): boolean =>
  modelId.startsWith('o1-mini') ||
  modelId.startsWith('o1-preview') ||
  /-pro(-|$)/.test(modelId);

/**
 * `low`, `medium` and `high` are the levels every other reasoning model
 * takes. `none`, `minimal` and `xhigh` exist for some models only and are
 * not offered.
 */
export const openAiEffort: AiProviderEffort = {
  levelsOf: (modelId) =>
    isOpenAiReasoningModel(modelId) && !hasFixedOpenAiEffort(modelId)
      ? ['low', 'medium', 'high']
      : [],
  providerOptions: (_modelId, level) => ({
    openai: { reasoningEffort: level },
  }),
};

// ── Anthropic ────────────────────────────────────────────────────────────────

/** `claude-sonnet-4-6` -> sonnet 4.6; `claude-opus-4-20250514` -> opus 4.0. */
const parseClaudeModel = (
  modelId: string,
): { family: string; major: number; minor: number } | undefined => {
  const match = /^claude-([a-z]+)-(\d+)(?:-(\d+))?/.exec(modelId);
  if (!match) return undefined;
  const minor = match[3] ? Number(match[3]) : 0;
  return {
    family: match[1],
    major: Number(match[2]),
    // A long number after the major version is a snapshot date, not a minor.
    minor: minor > 99 ? 0 : minor,
  };
};

/**
 * Claude 4.6 and later take `low` to `max`; Opus 4.5 takes `low` to `high`;
 * older models (and Sonnet 4.5, Haiku 4.5) refuse the parameter. `xhigh`,
 * which Opus 4.7 and later also have, is not offered: the installed
 * `@ai-sdk/anthropic` does not accept it.
 */
export const anthropicEffort: AiProviderEffort = {
  levelsOf: (modelId) => {
    const model = parseClaudeModel(modelId);
    if (!model) return [];
    const { family, major, minor } = model;
    if (major > 4 || (major === 4 && minor >= 6)) {
      return ['low', 'medium', 'high', 'max'];
    }
    if (family === 'opus' && major === 4 && minor === 5) {
      return ['low', 'medium', 'high'];
    }
    return [];
  },
  providerOptions: (_modelId, level) => ({ anthropic: { effort: level } }),
};

// ── Google Gemini ────────────────────────────────────────────────────────────

/**
 * The Gemini 3 models have thinking levels: `low` and `high` on all of
 * them, `medium` on 3.1 Pro, and `minimal` and `medium` on the Flash
 * models. Gemini 2.5 and older have a thinking budget in tokens instead of
 * levels, so they offer none.
 */
export const geminiEffort: AiProviderEffort = {
  levelsOf: (modelId) => {
    if (!modelId.startsWith('gemini-3')) return [];
    if (modelId.includes('flash')) return ['minimal', 'low', 'medium', 'high'];
    if (modelId.startsWith('gemini-3.1-pro')) return ['low', 'medium', 'high'];
    return ['low', 'high'];
  },
  providerOptions: (_modelId, level) => ({
    google: { thinkingConfig: { thinkingLevel: level } },
  }),
};

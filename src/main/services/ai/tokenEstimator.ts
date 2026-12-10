/* eslint-disable no-console */
import {
  CHAT_IMAGE_TOKEN_ESTIMATE,
  attachmentTextForModel,
  isChatTextAttachment,
} from '../../../types/chatAttachments';

/**
 * Token Estimator Service
 * Provides fast approximate token counts and context window sizes per model.
 * Rule of thumb: 1 token ≈ 3.5 chars for English code/text (used by major LLM providers).
 * We use 3 chars/token to slightly over-estimate, which is safer for context management.
 *
 * Context window resolution order:
 *   0. A provider with its own limits for the model it built (a ChatGPT
 *      sign-in): those only
 *   1. Live cache filled by cacheContextWindows() with what a provider's API
 *      reported (called by providerManager when a provider becomes active)
 *   2. Static fallback table below (covers known models at build time)
 *   3. 'default' entry (32K) if nothing matches
 */

import { listAiProviders } from './providers/aiProviders';

// ─── Static Fallback Table ────────────────────────────────────────────────────
// Last updated: April 2026. Used when the provider API is unreachable.
const CONTEXT_WINDOWS_FALLBACK: Record<string, number> = {
  // OpenAI — GPT-5 family (released 2026)
  // Total context 400K (272K input + 128K output); 5.4 supports 1M experimentally
  'gpt-5.4': 1_000_000,
  'gpt-5.4-pro': 400_000,
  'gpt-5.3': 400_000,
  'gpt-5.2': 400_000,
  'gpt-5.2-pro': 400_000,
  'gpt-5': 400_000,
  // OpenAI — GPT-4.1 family (1M context, released 2026)
  'gpt-4.1': 1_000_000,
  'gpt-4.1-mini': 128_000,
  'gpt-4.1-nano': 128_000,
  // OpenAI — GPT-4o family
  'gpt-4o': 128_000,
  'gpt-4o-mini': 128_000,
  // OpenAI — o-series reasoning models
  'o4-mini': 200_000,
  'o3-mini': 200_000,
  o3: 200_000,
  o1: 200_000,
  // OpenAI — legacy
  'gpt-4-turbo': 128_000,
  'gpt-3.5-turbo': 16_000,

  // Anthropic — Claude 4.6 (1M context GA, March 2026)
  'claude-opus-4-6': 1_000_000,
  'claude-sonnet-4-6': 1_000_000,
  // Anthropic — Claude 4.x standard (200K)
  'claude-opus-4': 200_000,
  'claude-sonnet-4': 200_000,
  'claude-haiku-4': 200_000,
  // Anthropic — Claude 3.x (legacy)
  'claude-3-7': 200_000,
  'claude-3-5-sonnet': 200_000,
  'claude-3-5-haiku': 200_000,
  'claude-3-haiku': 200_000,
  'claude-3-opus': 200_000,

  // Google Gemini 3.x (released 2026)
  'gemini-3.1-pro': 1_000_000,
  'gemini-3.1-flash': 1_000_000,
  'gemini-3.0-pro': 1_000_000,
  'gemini-3.0-flash': 200_000,
  'gemini-3': 1_000_000,
  // Google Gemini 2.x
  'gemini-2.5-flash': 1_000_000,
  'gemini-2.5-pro': 1_000_000,
  'gemini-2.0-flash': 1_000_000,
  // Gemini 1.x (legacy)
  'gemini-1.5-flash': 1_000_000,
  'gemini-1.5-pro': 2_000_000,

  // Ollama / local models
  llama4: 10_000_000, // Llama 4 Scout — 10M context
  'llama3.3': 128_000,
  'llama3.2': 128_000,
  'llama3.1': 128_000,
  llama3: 8_000,
  qwen3: 128_000, // supports 128K; Ollama default is 4K — set num_ctx explicitly
  'qwen2.5': 128_000,
  'deepseek-v3': 128_000,
  'deepseek-r1': 128_000,
  'deepseek-coder': 16_000,
  mistral: 32_000,
  mixtral: 32_000,
  codestral: 32_000,
  phi4: 16_000,
  gemma3: 128_000,

  default: 32_000,
};

// ─── Live Cache ───────────────────────────────────────────────────────────────
// Populated at runtime by cacheContextWindows().
// Keys are exact lowercase model IDs returned by provider APIs.
const liveCache: Record<string, number> = {};

/**
 * Keeps the context window sizes a provider's API reported, by model id.
 * The static fallback table stays in place for everything else.
 */
export function cacheContextWindows(windows: Record<string, number>): void {
  Object.entries(windows).forEach(([modelId, size]) => {
    if (size) liveCache[modelId.toLowerCase()] = size;
  });
  console.log(
    `[tokenEstimator] Cached ${Object.keys(liveCache).length} context windows`,
  );
}

/**
 * Estimates token count for a string or serializable object.
 * @param input - Text string or object to serialize
 * @returns Estimated token count (slightly conservative)
 */
export function estimateTokens(
  input: string | object | null | undefined,
): number {
  if (!input) return 0;
  const text = typeof input === 'string' ? input : JSON.stringify(input);
  // 3 chars/token (conservative over-estimate)
  return Math.ceil(text.length / 3);
}

/**
 * The text of a context item that counts: of a file attached as text only
 * the part the conversation carries, of everything else its content.
 */
const contextItemText = (item: {
  type?: string;
  name?: string;
  content?: string | null;
}): string =>
  isChatTextAttachment(item)
    ? attachmentTextForModel({ name: item.name ?? '', content: item.content })
    : (item.content ?? '');

/**
 * Estimates tokens for the context items sent with a new message.
 */
export function estimateContextItemsTokens(
  items:
    | ReadonlyArray<{
        type?: string;
        name?: string;
        content?: string | null;
      }>
    | undefined,
): number {
  if (!items?.length) return 0;
  return items.reduce(
    (sum, item) =>
      sum +
      (isChatTextAttachment(item)
        ? estimateTokens(contextItemText(item))
        : estimateTokens(item)),
    0,
  );
}

/**
 * Estimates tokens for an array of chat messages.
 * Includes per-message overhead for role etc.
 */
export function estimateMessagesTokens(
  messages: Array<{
    role: string;
    content: any;
    contextItems?: any[];
    toolCalls?: any[];
    imageAttachments?: any[];
  }>,
): number {
  return messages.reduce((sum, msg) => {
    let tokens: number;
    if (typeof msg.content === 'string') {
      tokens = estimateTokens(msg.content);
    } else if (Array.isArray(msg.content)) {
      // Multimodal content array: estimate text parts, count image/binary parts flat.
      tokens = (msg.content as Array<{ type?: string; text?: string }>).reduce(
        (cSum, part) =>
          part.type === 'text'
            ? cSum + estimateTokens(part.text ?? '')
            : cSum + CHAT_IMAGE_TOKEN_ESTIMATE,
        0,
      );
    } else {
      tokens = estimateTokens(msg.content);
    }

    if (msg.contextItems?.length) {
      tokens += msg.contextItems.reduce(
        (cSum, ctx) => cSum + estimateTokens(contextItemText(ctx)),
        0,
      );
    }

    if (msg.toolCalls?.length) {
      tokens += msg.toolCalls.reduce((tcSum, tc) => {
        const inputStr =
          typeof tc.toolInput === 'string'
            ? tc.toolInput
            : JSON.stringify(tc.toolInput ?? tc.args ?? '');
        const outputStr =
          typeof tc.toolOutput === 'string'
            ? tc.toolOutput
            : JSON.stringify(tc.toolOutput ?? tc.result ?? '');
        return tcSum + estimateTokens(inputStr) + estimateTokens(outputStr);
      }, 0);
    }

    tokens += (msg.imageAttachments?.length ?? 0) * CHAT_IMAGE_TOKEN_ESTIMATE;

    // ~4 tokens overhead per message (role, separators)
    return sum + tokens + 4;
  }, 0);
}

/**
 * Returns the context window size for a given model ID.
 * `provider` is the AI SDK model's `provider` string; pass it so a model
 * whose provider has its own limits (a ChatGPT sign-in) gets those.
 * Otherwise checks the live cache (populated from provider APIs) first,
 * then falls back to substring matching against the static table.
 */
export function getContextWindow(modelId: string, provider?: string): number {
  const normalized = (modelId || '').toLowerCase();

  // 0. A provider's own limits apply to the models it built only. Kept out
  //    of the live cache so they never leak to another provider.
  let own: number | undefined;
  listAiProviders().some((definition) => {
    own = definition.contextWindowOf?.(normalized, provider);
    return own !== undefined;
  });
  if (own !== undefined) return own;

  // 1. Exact match in live cache
  if (liveCache[normalized]) return liveCache[normalized];

  // 2. Substring match in live cache (handles versioned suffixes like "gpt-4.1-2026-04-14")
  const liveCacheKey = Object.keys(liveCache).find((k) =>
    normalized.includes(k),
  );
  if (liveCacheKey) return liveCache[liveCacheKey];

  // 3. Substring match in static fallback table
  const fallbackKey = Object.keys(CONTEXT_WINDOWS_FALLBACK).find((k) =>
    normalized.includes(k),
  );
  return CONTEXT_WINDOWS_FALLBACK[fallbackKey ?? 'default'];
}

/**
 * Computes what % of the context window is used by a given token count.
 */
export function contextUsagePercent(tokens: number, modelId: string): number {
  const window = getContextWindow(modelId);
  if (window === 0) return 0;
  return Math.min(100, Math.round((tokens / window) * 100));
}

/**
 * Truncates a long tool result to fit within a token budget.
 * Keeps the first 2/3 and last 1/3 with a gap indicator.
 */
export function truncateToolResult(content: string, maxTokens: number): string {
  const estimate = estimateTokens(content);
  if (estimate <= maxTokens) return content;

  // approximate chars for the budget
  const maxChars = maxTokens * 3;
  const keepStart = Math.floor(maxChars * 0.67);
  const keepEnd = Math.floor(maxChars * 0.33);

  if (content.length <= keepStart + keepEnd) return content;

  const omitted = content.length - keepStart - keepEnd;
  return `${content.slice(
    0,
    keepStart,
  )}\n\n… [${omitted} characters omitted] …\n\n${content.slice(
    content.length - keepEnd,
  )}`;
}

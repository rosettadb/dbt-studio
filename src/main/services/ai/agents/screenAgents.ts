import type { BaseAgentConfig } from './baseAgentConfig';
import type { EnrichedConnectionMeta } from './agentTypes';
import { STUDIO_CHAT_SCOPE } from '../../../../types/agentEvents';

/** What the agent of a screen gets for one run of the chat. */
export interface ScreenAgentContext {
  conversationId: number;
  /** `chat` is Ask (read-only) mode, `agent` is Code mode. */
  toolMode: 'chat' | 'agent';
  /** The connection the screen is working on. */
  connectionMeta: EnrichedConnectionMeta;
  connectionId?: string;
  /** The notebook that is open, on the Notebooks screen. */
  notebookId?: string;
  /** The Analytics page that is open, on the Analytics screen. */
  pageId?: string;
  /**
   * The project tools the user allows. The ones that write to the project
   * are already taken out: a screen agent only reads the linked project.
   */
  enabledTools: Record<string, any>;
  /** Names of the tools the user switched off in AI settings. */
  disabledTools: string[];
  /** The skills block for the system prompt. */
  skills: string;
}

/** Builds the agent of one screen for one run. */
export type ScreenAgentFactory = (
  base: BaseAgentConfig,
  context: ScreenAgentContext,
) => Promise<any> | any;

/** A tool call of a run, as the agent service collected it. */
export type ScreenAgentToolCall = { toolName: string; output: unknown };

export interface ScreenAgentOptions {
  /**
   * What to say when the model ends a run without writing anything: built
   * from the tool calls of the run (in the order they ran). Returning null
   * leaves Studio's general "could not generate a response" message.
   */
  emptyAnswerFallback?: (
    toolCalls: ReadonlyArray<ScreenAgentToolCall>,
  ) => string | null;
}

const factories = new Map<string, ScreenAgentFactory>();
const optionsByScope = new Map<string, ScreenAgentOptions>();

/**
 * Adds the AI agent of a chat scope (the assistant of a screen): the chat
 * opened with this `scope` runs it. Returns the function that takes it out
 * again. One agent per scope; `project` is Studio's own.
 */
export function registerScreenAgent(
  scope: string,
  factory: ScreenAgentFactory,
  options: ScreenAgentOptions = {},
): () => void {
  // `project` and the full-window chat have Studio's own agents.
  if (
    scope === 'project' ||
    scope === STUDIO_CHAT_SCOPE ||
    factories.has(scope)
  ) {
    throw new Error(`The "${scope}" chat already has an AI agent`);
  }
  factories.set(scope, factory);
  optionsByScope.set(scope, options);
  return () => {
    if (factories.get(scope) !== factory) return;
    factories.delete(scope);
    optionsByScope.delete(scope);
  };
}

export const getScreenAgent = (scope: string): ScreenAgentFactory | undefined =>
  factories.get(scope);

export const getScreenAgentOptions = (
  scope: string,
): ScreenAgentOptions | undefined => optionsByScope.get(scope);

/**
 * The runs of the AI agent, one state per conversation, kept for the whole
 * window.
 *
 * The state used to live in the chat component, so it was lost when the chat
 * was unmounted: going to another screen while the assistant worked and
 * coming back showed the Send button and no loader, although the run went
 * on. Here the events of the main process are listened to once, whatever is
 * on screen, and a chat reads the state of its conversation from here: the
 * loader, the Stop button, what was streamed so far, the permission prompts
 * and the time the run has taken survive leaving and reopening the chat.
 */
import type { QueryClient } from 'react-query';
import {
  subscribeToChatStreamChunks,
  subscribeToTerminalConfirm,
} from './agentEvents.service';
import * as agentService from './agent.service';
import { parseAgentError } from '../utils/agentErrorParser';
import { QUERY_KEYS } from '../config/constants';
import type { ParsedAgentError } from '../utils/agentErrorParser';
import {
  getToolResultError,
  isToolResultFailure,
} from '../../shared/toolResult';
import type { ChatImageAttachment } from '../../types/chatAttachments';
import { STUDIO_CHAT_SCOPE } from '../../types/agentEvents';
import type {
  AgentTerminalConfirmPayload,
  ChatStreamChunkPayload,
} from '../../types/agentEvents';

/** The text of a tool error the AI SDK sent as an Error or another value. */
export const toolErrorText = (error: unknown): string => {
  if (typeof error === 'string') return error;
  if (error instanceof Error) return error.message || error.name;
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  try {
    return JSON.stringify(error) ?? String(error);
  } catch {
    return String(error);
  }
};

// ---------------------------------------------------------------------------
// Content part types — ordered interleaved stream units (Kiro/Claude style)
// ---------------------------------------------------------------------------

export interface TextContentPart {
  type: 'text';
  text: string;
}

export interface ToolCallContentPart {
  type: 'tool-call';
  toolCallId: string;
  toolName: string;
  args: Record<string, unknown>;
  result?: unknown;
  error?: string;
  status: 'running' | 'done' | 'error';
  durationMs?: number;
}

export type StreamContentPart = TextContentPart | ToolCallContentPart;

// ---------------------------------------------------------------------------
// Legacy types — kept for AgentStepBlock / ToolCallRow / MessageRenderer
// They are now DERIVED from contentParts, not the primary source of truth.
// ---------------------------------------------------------------------------

export interface ToolCallState {
  id: string;
  toolName: string;
  args: Record<string, unknown>;
  result?: unknown;
  error?: string;
  status: 'running' | 'done' | 'error';
  durationMs?: number;
}

export interface AgentStep {
  stepNumber: number;
  toolCalls: ToolCallState[];
  startedAt: number;
  durationMs?: number;
}

export interface TerminalConfirmRequest {
  requestId: string;
  toolName: string;
  command: string;
  cwd: string;
  /** Set when the banner may offer "Allow for this chat" */
  allowScope?: string;
}

// ---------------------------------------------------------------------------
// AgentStreamState — contentParts is the primary field
// steps + currentText are derived for backward-compatible consumers
// ---------------------------------------------------------------------------

export interface AgentStreamState {
  isStreaming: boolean;
  /** Ordered interleaved content parts — primary source of truth */
  contentParts: StreamContentPart[];
  /**
   * Derived from contentParts for backward compatibility.
   * Concatenation of all TextContentPart.text values.
   */
  currentText: string;
  /**
   * Derived from contentParts for backward compatibility.
   * Tool calls grouped by implicit step order (one step per contiguous group).
   */
  steps: AgentStep[];
  error: ParsedAgentError | null;
  pendingConfirm: TerminalConfirmRequest | null;
  confirmQueue: TerminalConfirmRequest[];
  /**
   * When the message of the run was sent (milliseconds since the epoch), or
   * null when no run was started from this window. It stays after the run
   * ended, until the next one starts.
   */
  startedAt: number | null;
}

/** What a run is started with. */
export interface AgentRunStart {
  content: string;
  contextItems?: any[];
  requestedModel?: string;
  toolMode?: 'chat' | 'agent';
  scope?: string;
  connectionId?: string;
  notebookId?: string;
  pageId?: string;
  includeProjectAiContext?: boolean;
  imageAttachmentIds?: string[];
  imageAttachments?: ChatImageAttachment[];
  /** The saved AI provider the run uses; the active one without it. */
  providerId?: number;
  /** How hard the model thinks, for a model that can be told. */
  effort?: string;
}

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function deriveCurrentText(parts: StreamContentPart[]): string {
  return parts
    .filter((p): p is TextContentPart => p.type === 'text')
    .map((p) => p.text)
    .join('');
}

function deriveSteps(parts: StreamContentPart[]): AgentStep[] {
  // Group tool-call parts into a single synthetic step (step 0)
  // preserving the order they arrived
  const toolCalls: ToolCallState[] = parts
    .filter((p): p is ToolCallContentPart => p.type === 'tool-call')
    .map((p) => ({
      id: p.toolCallId,
      toolName: p.toolName,
      args: p.args,
      result: p.result,
      error: p.error,
      status: p.status,
      durationMs: p.durationMs,
    }));

  if (toolCalls.length === 0) return [];
  return [{ stepNumber: 0, toolCalls, startedAt: 0 }];
}

export const EMPTY_AGENT_STREAM_STATE: AgentStreamState = {
  isStreaming: false,
  contentParts: [],
  currentText: '',
  steps: [],
  error: null,
  pendingConfirm: null,
  confirmQueue: [],
  startedAt: null,
};

function withParts(
  prev: AgentStreamState,
  updater: (parts: StreamContentPart[]) => StreamContentPart[],
): AgentStreamState {
  const nextParts = updater(prev.contentParts);
  return {
    ...prev,
    contentParts: nextParts,
    currentText: deriveCurrentText(nextParts),
    steps: deriveSteps(nextParts),
  };
}

const appendText = (
  parts: StreamContentPart[],
  text: string,
): StreamContentPart[] => {
  const last = parts[parts.length - 1];
  if (last?.type === 'text') {
    // Append to the current text part
    return [...parts.slice(0, -1), { type: 'text', text: last.text + text }];
  }
  // Start a fresh text part
  return [...parts, { type: 'text', text }];
};

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------

type Listener = () => void;

const states = new Map<number, AgentStreamState>();
/** The scope each conversation's latest run was started with. */
const runScopes = new Map<number, string | undefined>();
const listeners = new Map<number, Set<Listener>>();
/** Told when any conversation starts or stops running. */
const runningListeners = new Set<Listener>();
let runningIds: ReadonlyArray<number> = [];
// The scope of the chat each conversation's last run was started in.
const runScopes = new Map<number, string | undefined>();

const refreshRunningIds = () => {
  const next = Array.from(states.entries())
    .filter(([, state]) => state.isStreaming)
    .map(([id]) => id)
    .sort((a, b) => a - b);
  if (
    next.length === runningIds.length &&
    next.every((id, index) => id === runningIds[index])
  ) {
    return;
  }
  runningIds = next;
  runningListeners.forEach((listener) => listener());
};

/** The state of a conversation's run; the empty state when it has none. */
export const getAgentRunState = (
  conversationId: number | undefined,
): AgentStreamState =>
  (conversationId !== undefined && states.get(conversationId)) ||
  EMPTY_AGENT_STREAM_STATE;

const setState = (
  conversationId: number,
  updater: (prev: AgentStreamState) => AgentStreamState,
) => {
  const prev = getAgentRunState(conversationId);
  const next = updater(prev);
  if (next === prev) return;
  states.set(conversationId, next);
  listeners.get(conversationId)?.forEach((listener) => listener());
  if (next.isStreaming !== prev.isStreaming) refreshRunningIds();
};

const applyStreamChunk = (data: ChatStreamChunkPayload) => {
  const id = data.conversationId;

  if (data.done) {
    // A terminal stream must never leave a tool call spinning forever.
    setState(id, (prev) =>
      withParts({ ...prev, isStreaming: false }, (parts) =>
        parts.map((part) =>
          part.type === 'tool-call' && part.status === 'running'
            ? {
                ...part,
                status: 'error' as const,
                error:
                  'Tool call ended without a result. Check the tool arguments and try again.',
              }
            : part,
        ),
      ),
    );
    return;
  }

  const { chunk } = data;

  // String chunks come from timeout/fallback messages or the non-streaming path
  if (typeof chunk === 'string') {
    if (chunk) {
      setState(id, (prev) =>
        withParts(prev, (parts) => appendText(parts, chunk)),
      );
    }
    return;
  }

  switch (chunk.type) {
    case 'text-delta':
      setState(id, (prev) =>
        withParts(prev, (parts) => appendText(parts, chunk.text)),
      );
      break;

    case 'tool-call': {
      const toolCallId = (chunk as any).toolCallId as string;
      const toolName = (chunk as any).toolName as string;
      const args = ((chunk as any).input ?? {}) as Record<string, unknown>;
      setState(id, (prev) =>
        withParts(prev, (parts) => [
          ...parts,
          {
            type: 'tool-call',
            toolCallId,
            toolName,
            args,
            status: 'running',
          } satisfies ToolCallContentPart,
        ]),
      );
      break;
    }

    case 'tool-result': {
      const resultToolCallId = (chunk as any).toolCallId as string;
      const { output } = chunk as any;
      const failed = isToolResultFailure(output);
      setState(id, (prev) =>
        withParts(prev, (parts) =>
          parts.map((p) =>
            p.type === 'tool-call' && p.toolCallId === resultToolCallId
              ? {
                  ...p,
                  result: output,
                  error: failed ? getToolResultError(output) : undefined,
                  status: failed ? ('error' as const) : ('done' as const),
                }
              : p,
          ),
        ),
      );
      break;
    }

    case 'tool-error': {
      const errorToolCallId = (chunk as any).toolCallId as string;
      const rawError = (chunk as any).error || (chunk as any).message;
      // The row shows it as text: an error object would crash the chat.
      const errorDetail =
        rawError instanceof Error ? rawError.message : String(rawError ?? '');
      setState(id, (prev) =>
        withParts(prev, (parts) =>
          parts.map((p) =>
            p.type === 'tool-call' && p.toolCallId === errorToolCallId
              ? {
                  ...p,
                  // The AI SDK sends an Error object here (a tool that
                  // threw, arguments that failed validation). Rendered
                  // as-is it crashes the window ("Objects are not valid as
                  // a React child"), so the AI workspace keeps its text.
                  error:
                    runScopes.get(id) === STUDIO_CHAT_SCOPE
                      ? toolErrorText(errorDetail)
                      : errorDetail,
                  status: 'error' as const,
                }
              : p,
          ),
        ),
      );
      break;
    }

    case 'reasoning-delta': {
      // Reasoning/thinking deltas are captured by the backend into
      // thinkingContent and persisted. No dedicated UI state field here.
      break;
    }

    case 'error': {
      setState(id, (prev) => ({
        ...prev,
        error: parseAgentError((chunk as any).error),
      }));
      break;
    }

    default:
      // Other chunk types (source, etc.) are ignored in UI
      break;
  }
};

const applyTerminalConfirm = (data: AgentTerminalConfirmPayload) => {
  setState(data.conversationId, (prev) => {
    const newItem: TerminalConfirmRequest = {
      requestId: data.requestId,
      toolName: data.toolName,
      command: data.command,
      cwd: data.cwd,
      ...(data.allowScope ? { allowScope: data.allowScope } : {}),
    };
    const newQueue = [...prev.confirmQueue, newItem];
    return {
      ...prev,
      confirmQueue: newQueue,
      pendingConfirm: prev.pendingConfirm ?? newItem,
    };
  });
};

let unsubscribeFromMain: (() => void) | undefined;

/**
 * Listens to the main process, once for the window. Called by everything
 * that reads or starts a run, so the first chat that is shown switches it
 * on and it stays on whatever is on screen afterwards.
 */
export const ensureAgentRunEvents = (): void => {
  if (unsubscribeFromMain) return;
  // FE-03: through agentEvents.service, not raw ipcRenderer.
  const unsubChunks = subscribeToChatStreamChunks(applyStreamChunk);
  const unsubConfirm = subscribeToTerminalConfirm(applyTerminalConfirm);
  unsubscribeFromMain = () => {
    unsubChunks();
    unsubConfirm();
  };
};

/**
 * Follows the run of a conversation. The state of a run that is over is
 * dropped once nobody looks at its conversation any more: reopening the
 * chat later shows the saved messages only, as it always did. A run that is
 * still going, or that ended while nobody looked, is kept for the next
 * time the chat is opened.
 */
export const subscribeToAgentRun = (
  conversationId: number | undefined,
  listener: Listener,
): (() => void) => {
  if (conversationId === undefined) return () => undefined;
  ensureAgentRunEvents();
  let set = listeners.get(conversationId);
  if (!set) {
    set = new Set();
    listeners.set(conversationId, set);
  }
  set.add(listener);
  return () => {
    const current = listeners.get(conversationId);
    current?.delete(listener);
    if (current && current.size > 0) return;
    listeners.delete(conversationId);
    // After the task that unsubscribed: a chat that is shown again right
    // away (React mounting an effect twice) keeps what it had.
    setTimeout(() => {
      if (listeners.has(conversationId)) return;
      if (getAgentRunState(conversationId).isStreaming) return;
      states.delete(conversationId);
    }, 0);
  };
};

/**
 * The scope of the chat the last run of a conversation was started in
 * (`studio` for the AI workspace); undefined for a run not started here.
 */
export const getAgentRunScope = (conversationId: number): string | undefined =>
  runScopes.get(conversationId);

/** The conversations the assistant is working on right now. */
export const getRunningConversationIds = (): ReadonlyArray<number> =>
  runningIds;

export const subscribeToRunningConversations = (
  listener: Listener,
): (() => void) => {
  ensureAgentRunEvents();
  runningListeners.add(listener);
  return () => {
    runningListeners.delete(listener);
  };
};

const messagesKeyOf = (conversationId: number) =>
  [
    QUERY_KEYS.GET_CHAT_MESSAGES_WITH_CONTEXT,
    conversationId,
    undefined,
    undefined,
  ] as const;

/**
 * Sends a message and runs the agent on it. Resolves true when the run
 * ended well, false when it failed (the error is in the state) or when the
 * conversation already has a run going.
 */
export const startAgentRun = async (
  conversationId: number,
  run: AgentRunStart,
  queryClient: QueryClient,
): Promise<boolean> => {
  ensureAgentRunEvents();
  // One run per conversation: a second one would take over the first one's
  // Stop button and mix both answers.
  if (getAgentRunState(conversationId).isStreaming) return false;
  runScopes.set(conversationId, run.scope);

  const msgKey = messagesKeyOf(conversationId);
  const { content, contextItems, imageAttachments } = run;

  // Optimistic: add the user message immediately so it shows while agent runs
  const tempUserId = -Date.now();
  const tempUserMsg = {
    id: tempUserId,
    conversationId,
    role: 'user',
    content,
    contextItems: contextItems?.length
      ? contextItems.map((ci, i) => ({ id: i, ...ci }))
      : null,
    // Include image descriptors so the user bubble shows pills immediately
    imageAttachments: imageAttachments?.length ? imageAttachments : [],
    toolCalls: null,
    thinkingContent: null,
    signature: null,
    isStreaming: false,
    parentMessageId: null,
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  } as any;

  const prevMessages = queryClient.getQueryData<any[]>(msgKey) ?? [];
  queryClient.setQueryData(msgKey, [...prevMessages, tempUserMsg]);

  runScopes.set(conversationId, run.scope);
  setState(conversationId, () => ({
    ...EMPTY_AGENT_STREAM_STATE,
    isStreaming: true,
    startedAt: Date.now(),
  }));

  try {
    await agentService.runAgent({
      conversationId,
      content,
      contextItems,
      requestedModel: run.requestedModel,
      toolMode: run.toolMode,
      scope: run.scope,
      connectionId: run.connectionId,
      notebookId: run.notebookId,
      pageId: run.pageId,
      includeProjectAiContext: run.includeProjectAiContext,
      imageAttachmentIds: run.imageAttachmentIds,
      providerId: run.providerId,
      effort: run.effort,
    });

    // Agent completed — replace optimistic message with persisted data
    await queryClient.invalidateQueries(msgKey);
    // Clear live content parts — persisted messages now show from DB.
    // Keep steps (derived) so FilesChangedBlock can still read changed files.
    setState(conversationId, (s) => ({
      ...s,
      isStreaming: false,
      contentParts: s.contentParts.filter((p) => p.type === 'tool-call'),
      currentText: '',
    }));
    return true;
  } catch (error: unknown) {
    await queryClient.invalidateQueries(msgKey);
    setState(conversationId, (s) => ({
      ...s,
      isStreaming: false,
      contentParts: s.contentParts.filter((p) => p.type === 'tool-call'),
      currentText: '',
      pendingConfirm: null,
      confirmQueue: [],
      error: parseAgentError(error),
    }));
    return false;
  }
};

/** Stops the run of a conversation. */
export const cancelAgentRun = async (conversationId: number): Promise<void> => {
  try {
    await agentService.cancelAgent(conversationId);
    setState(conversationId, (prev) => ({
      ...prev,
      isStreaming: false,
      pendingConfirm: null,
      confirmQueue: [],
    }));
  } catch (err) {
    // eslint-disable-next-line no-console
    console.error(err);
  }
};

/**
 * Answers the permission prompt that is shown in a conversation.
 * `remember` is "Allow for this chat".
 */
export const answerAgentConfirm = async (
  conversationId: number,
  allow: boolean,
  remember = false,
): Promise<void> => {
  const p = getAgentRunState(conversationId).pendingConfirm;
  if (!p) return;
  try {
    await agentService.resolveTerminalConfirm(p.requestId, allow, remember);
    // "Allow for this chat" also answers queued requests of the same
    // kind (main resolves them), so drop their banners.
    const grantScope = allow && remember ? p.allowScope : undefined;
    setState(conversationId, (prev) => {
      const remaining = prev.confirmQueue.filter(
        (item) =>
          item.requestId !== p.requestId &&
          !(grantScope && item.allowScope === grantScope),
      );
      return {
        ...prev,
        confirmQueue: remaining,
        pendingConfirm: remaining.length > 0 ? remaining[0] : null,
      };
    });
  } catch (e) {
    // eslint-disable-next-line no-console
    console.error(e);
  }
};

/**
 * Takes the permission prompts of a conversation off the screen: Autopilot
 * was switched on and the main process allowed everything that waited.
 */
export const clearAgentConfirms = (conversationId: number): void => {
  setState(conversationId, (prev) =>
    prev.pendingConfirm || prev.confirmQueue.length > 0
      ? { ...prev, pendingConfirm: null, confirmQueue: [] }
      : prev,
  );
};

export const clearAgentRunError = (conversationId: number): void => {
  setState(conversationId, (prev) =>
    prev.error ? { ...prev, error: null } : prev,
  );
};

/** For tests: forgets every run and stops listening to the main process. */
export const resetAgentRunStore = (): void => {
  unsubscribeFromMain?.();
  unsubscribeFromMain = undefined;
  states.clear();
  runScopes.clear();
  listeners.clear();
  runningListeners.clear();
  runScopes.clear();
  runningIds = [];
};

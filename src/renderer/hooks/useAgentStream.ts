import { useCallback, useSyncExternalStore } from 'react';
import { useQueryClient } from 'react-query';
import {
  answerAgentConfirm,
  cancelAgentRun,
  clearAgentRunError,
  getAgentRunState,
  getRunningConversationIds,
  startAgentRun,
  subscribeToAgentRun,
  subscribeToRunningConversations,
} from '../services/agentRuns.store';
import type { ChatImageAttachment } from '../../types/chatAttachments';

// The types of a run live with the store that keeps the runs; the chat
// components import them from here, as they always did.
export type {
  AgentStep,
  AgentStreamState,
  StreamContentPart,
  TerminalConfirmRequest,
  TextContentPart,
  ToolCallContentPart,
  ToolCallState,
} from '../services/agentRuns.store';

/** What a run can be told on top of the message. */
export interface StartStreamOptions {
  /** The saved AI provider the run uses; the active one without it. */
  providerId?: number;
  /** How hard the model thinks, for a model that can be told. */
  effort?: string;
}

/**
 * The run of the agent in one conversation. The state is kept for the
 * whole window (see agentRuns.store), so it is still there when the chat
 * was closed, or another conversation was shown, while the assistant
 * worked.
 */
export const useAgentStream = (sessionId: number | undefined) => {
  const queryClient = useQueryClient();

  const subscribe = useCallback(
    (listener: () => void) => subscribeToAgentRun(sessionId, listener),
    [sessionId],
  );
  const getSnapshot = useCallback(
    () => getAgentRunState(sessionId),
    [sessionId],
  );
  const streamState = useSyncExternalStore(subscribe, getSnapshot);

  const startStream = useCallback(
    async (
      content: string,
      contextItems?: any[],
      requestedModel?: string,
      toolMode?: 'chat' | 'agent',
      scope?: string,
      connectionId?: string,
      notebookId?: string,
      pageId?: string,
      includeProjectAiContext?: boolean,
      imageAttachmentIds?: string[],
      imageAttachments?: ChatImageAttachment[],
      options?: StartStreamOptions,
    ) => {
      if (!sessionId) return false;
      return startAgentRun(
        sessionId,
        {
          content,
          contextItems,
          requestedModel,
          toolMode,
          scope,
          connectionId,
          notebookId,
          pageId,
          includeProjectAiContext,
          imageAttachmentIds,
          imageAttachments,
          providerId: options?.providerId,
          effort: options?.effort,
        },
        queryClient,
      );
    },
    [sessionId, queryClient],
  );

  const cancelStream = useCallback(async () => {
    if (!sessionId) return;
    await cancelAgentRun(sessionId);
  }, [sessionId]);

  const confirmTerminal = useCallback(
    async (allow: boolean, remember = false) => {
      if (!sessionId) return;
      await answerAgentConfirm(sessionId, allow, remember);
    },
    [sessionId],
  );

  const clearError = useCallback(() => {
    if (sessionId) clearAgentRunError(sessionId);
  }, [sessionId]);

  return {
    streamState,
    startStream,
    cancelStream,
    confirmTerminal,
    clearError,
  };
};

/** The conversations the assistant is working on right now. */
export const useRunningConversationIds = (): ReadonlyArray<number> =>
  useSyncExternalStore(
    subscribeToRunningConversations,
    getRunningConversationIds,
  );

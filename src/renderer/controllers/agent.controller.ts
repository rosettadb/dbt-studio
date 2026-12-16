// Agent Controller - React Query hooks for agent operations

import { useEffect, useCallback } from 'react';
import { useMutation, useQuery, useQueryClient } from 'react-query';
import * as agentService from '../services/agent.service';
import { clearAgentConfirms } from '../services/agentRuns.store';
import type {
  AgentRunRequest,
  StreamChunkPayload,
  TerminalConfirmPayload,
  ContextUsagePayload,
} from '../services/agent.service';

/**
 * Hook to run the agent
 */
export const useRunAgent = (options?: {
  onSuccess?: () => void;
  onError?: (error: Error) => void;
}) => {
  const queryClient = useQueryClient();

  return useMutation(
    (request: AgentRunRequest) => {
      // eslint-disable-next-line no-console
      console.log('[Controller][Agent] runAgent', request);
      return agentService.runAgent(request);
    },
    {
      onSuccess: () => {
        // eslint-disable-next-line no-console
        console.log('[Controller][Agent] runAgent success');
        // Invalidate chat messages to refresh the UI
        queryClient.invalidateQueries(['chat', 'messages']);
        options?.onSuccess?.();
      },
      onError: (error: Error) => {
        // eslint-disable-next-line no-console
        console.error('[Controller][Agent] runAgent error', error);
        options?.onError?.(error);
      },
    },
  );
};

/**
 * Hook to cancel agent execution
 */
export const useCancelAgent = (options?: {
  onSuccess?: () => void;
  onError?: (error: Error) => void;
}) => {
  return useMutation(
    (conversationId: number) => {
      // eslint-disable-next-line no-console
      console.log('[Controller][Agent] cancelAgent', { conversationId });
      return agentService.cancelAgent(conversationId);
    },
    {
      onSuccess: () => {
        // eslint-disable-next-line no-console
        console.log('[Controller][Agent] cancelAgent success');
        options?.onSuccess?.();
      },
      onError: (error: Error) => {
        // eslint-disable-next-line no-console
        console.error('[Controller][Agent] cancelAgent error', error);
        options?.onError?.(error);
      },
    },
  );
};

/**
 * The tools Settings > AI lists. Asked for again each time the list is
 * shown: extensions add and remove tools as they are switched on and off.
 */
export const useListAgentTools = () => {
  return useQuery(['agent', 'tools'], () => agentService.listTools());
};

export const useGetAgentContextOverhead = (
  request: agentService.AgentContextOverheadRequest | undefined,
) =>
  useQuery(
    ['agent', 'context-overhead', request],
    () => agentService.getContextOverhead(request!),
    {
      enabled: Boolean(request?.conversationId),
      staleTime: 30_000,
    },
  );

// ---------------------------------------------------------------------------
// IPC event subscription hooks (FE-03: subscriptions live here, not in components)
// ---------------------------------------------------------------------------

/**
 * Subscribe to streaming chat/agent chunks for a specific conversation.
 * Returns an unsubscribe function — call it in useEffect cleanup.
 */
export const useOnStreamChunk = (
  conversationId: number | undefined,
  handler: (payload: StreamChunkPayload) => void,
) => {
  const stableHandler = useCallback(handler, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (conversationId == null) return undefined;
    return agentService.onStreamChunk((payload) => {
      if (payload.conversationId === conversationId) stableHandler(payload);
    });
  }, [conversationId, stableHandler]);
};

/**
 * Subscribe to terminal confirmation requests for a specific conversation.
 */
export const useOnTerminalConfirm = (
  conversationId: number | undefined,
  handler: (payload: TerminalConfirmPayload) => void,
) => {
  const stableHandler = useCallback(handler, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (conversationId == null) return undefined;
    return agentService.onTerminalConfirm((payload) => {
      if (payload.conversationId === conversationId) stableHandler(payload);
    });
  }, [conversationId, stableHandler]);
};

/**
 * Subscribe to context usage breakdown events for a specific conversation.
 */
export const useOnContextUsage = (
  conversationId: number | undefined,
  handler: (payload: ContextUsagePayload) => void,
) => {
  const stableHandler = useCallback(handler, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (conversationId == null) return undefined;
    return agentService.onContextUsage((payload) => {
      if (payload.conversationId === conversationId) stableHandler(payload);
    });
  }, [conversationId, stableHandler]);
};

/**
 * Autopilot of a conversation: while it is on, the assistant runs what it
 * would otherwise ask about (commands, SQL that changes data, installs).
 * The choice is saved with the conversation. Switching it on also allows
 * what is waiting for an answer right now, so the prompts on screen go.
 */
export const useAutopilot = (
  conversationId: number | undefined,
  options?: { onError?: (error: Error) => void },
) => {
  const queryClient = useQueryClient();
  const key = ['agent', 'autopilot', conversationId];
  const { data: enabled = false } = useQuery(
    key,
    () => agentService.getAutopilot(conversationId!),
    { enabled: conversationId != null },
  );
  const { mutate: setEnabled, isLoading: isSaving } = useMutation(
    (next: boolean) => agentService.setAutopilot(conversationId!, next),
    {
      onSuccess: (_result, next) => {
        queryClient.setQueryData(key, next);
        if (next && conversationId != null) clearAgentConfirms(conversationId);
      },
      onError: (error: Error) => options?.onError?.(error),
    },
  );
  return { enabled: conversationId != null && enabled, setEnabled, isSaving };
};

/**
 * Resolve a pending terminal confirmation (Allow / Deny).
 */
export const useResolveTerminalConfirm = () =>
  useMutation(({ requestId, allow }: { requestId: string; allow: boolean }) =>
    agentService.resolveTerminalConfirm(requestId, allow),
  );

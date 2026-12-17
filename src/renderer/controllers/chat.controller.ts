import {
  useMutation,
  UseMutationOptions,
  UseMutationResult,
  useQuery,
  useQueryClient,
  UseQueryOptions,
} from 'react-query';
import type { CustomError } from '../../types/backend';
import { QUERY_KEYS } from '../config/constants';
import { chatService } from '../services/chat.service';
import type {
  ChatFolder,
  ChatSession,
  ChatMessage,
  ChatMessageWithContext,
  NewChatSession,
} from '../../types/chat';

// Chat Session Controllers
// These hooks provide React Query integration for chat session operations

export interface GetSessionsFilter {
  projectId?: number;
  scope?: string;
  connectionId?: string | null;
  notebookId?: string | null;
  pageId?: string | null;
}

export interface ChatCompactionSummary {
  id: number;
  conversationId: number;
  content: string;
  coversUpToMessageId: number | null;
  createdAt: string | null;
  updatedAt: string | null;
}

// Get all chat sessions
export const useGetChatSessions = (
  filter?: number | GetSessionsFilter,
  customOptions?: UseQueryOptions<ChatSession[], CustomError, ChatSession[]>,
) => {
  const normalized =
    typeof filter === 'number' ? { projectId: filter } : (filter ?? {});
  return useQuery({
    queryKey: [QUERY_KEYS.GET_CHAT_SESSIONS, normalized],
    queryFn: async () => {
      return chatService.getSessions(normalized);
    },
    ...customOptions,
  });
};

// Get specific chat session
export const useGetChatSession = (
  sessionId?: number,
  customOptions?: UseQueryOptions<
    ChatSession | null,
    CustomError,
    ChatSession | null
  >,
) => {
  return useQuery({
    queryKey: [QUERY_KEYS.GET_CHAT_SESSION_BY_ID, sessionId],
    queryFn: async () => {
      return chatService.getSession(sessionId!);
    },
    enabled: !!sessionId,
    ...customOptions,
  });
};

export const useGetLatestChatCompactionSummary = (
  sessionId?: number,
  customOptions?: UseQueryOptions<
    ChatCompactionSummary | null,
    CustomError,
    ChatCompactionSummary | null
  >,
) => {
  return useQuery({
    queryKey: ['GET_CHAT_LATEST_COMPACTION_SUMMARY', sessionId],
    queryFn: async () => {
      return chatService.getLatestCompactionSummary(sessionId!);
    },
    enabled: !!sessionId,
    ...customOptions,
  });
};

// Create chat session
export const useCreateChatSession = (
  customOptions?: UseMutationOptions<
    ChatSession,
    CustomError,
    {
      title: string;
      projectId?: number;
      scope?: string;
      connectionId?: string;
      notebookId?: string;
      pageId?: string;
      folderId?: number;
      inRecents?: boolean;
    }
  >,
): UseMutationResult<
  ChatSession,
  CustomError,
  {
    title: string;
    projectId?: number;
    scope?: string;
    connectionId?: string;
    notebookId?: string;
    pageId?: string;
    folderId?: number;
    inRecents?: boolean;
  }
> => {
  const { onSuccess: onCustomSuccess, onError: onCustomError } =
    customOptions || {};
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({
      title,
      projectId,
      scope,
      connectionId,
      notebookId,
      pageId,
      folderId,
      inRecents,
    }) => {
      return chatService.createSession(
        title,
        projectId,
        scope,
        connectionId,
        notebookId,
        pageId,
        folderId,
        inRecents,
      );
    },
    onSuccess: async (session, variables, ...args) => {
      await queryClient.invalidateQueries([QUERY_KEYS.GET_CHAT_SESSIONS]);
      await queryClient.invalidateQueries([
        QUERY_KEYS.GET_CHAT_SESSIONS,
        { projectId: variables.projectId },
      ]);
      onCustomSuccess?.(session, variables, ...args);
    },
    onError: (...args) => {
      onCustomError?.(...args);
    },
  });
};

// Update chat session
export const useUpdateChatSession = (
  customOptions?: UseMutationOptions<
    void,
    CustomError,
    { sessionId: number; updates: Partial<NewChatSession> }
  >,
): UseMutationResult<
  void,
  CustomError,
  { sessionId: number; updates: Partial<NewChatSession> }
> => {
  const { onSuccess: onCustomSuccess, onError: onCustomError } =
    customOptions || {};
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async ({ sessionId, updates }) => {
      return chatService.updateSession(sessionId, updates);
    },
    onSuccess: async (_, variables, ...args) => {
      await queryClient.invalidateQueries([QUERY_KEYS.GET_CHAT_SESSIONS]);
      await queryClient.invalidateQueries([
        QUERY_KEYS.GET_CHAT_SESSION_BY_ID,
        variables.sessionId,
      ]);
      onCustomSuccess?.(_, variables, ...args);
    },
    onError: (...args) => {
      onCustomError?.(...args);
    },
  });
};

// Delete chat session
export const useDeleteChatSession = (
  customOptions?: UseMutationOptions<void, CustomError, number>,
): UseMutationResult<void, CustomError, number> => {
  const { onSuccess: onCustomSuccess, onError: onCustomError } =
    customOptions || {};
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async (sessionId: number) => {
      return chatService.deleteSession(sessionId);
    },
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries([QUERY_KEYS.GET_CHAT_SESSIONS]);
      onCustomSuccess?.(...args);
    },
    onError: (...args) => {
      onCustomError?.(...args);
    },
  });
};

// The folders of the AI workspace
export const useGetChatFolders = (
  customOptions?: UseQueryOptions<ChatFolder[], CustomError, ChatFolder[]>,
) =>
  useQuery({
    queryKey: [QUERY_KEYS.GET_CHAT_FOLDERS],
    queryFn: () => chatService.getFolders(),
    ...customOptions,
  });

export const useCreateChatFolder = (
  customOptions?: UseMutationOptions<ChatFolder, CustomError, string>,
): UseMutationResult<ChatFolder, CustomError, string> => {
  const queryClient = useQueryClient();
  return useMutation({
    ...customOptions,
    mutationFn: (name: string) => chatService.createFolder(name),
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries([QUERY_KEYS.GET_CHAT_FOLDERS]);
      customOptions?.onSuccess?.(...args);
    },
  });
};

export const useRenameChatFolder = (
  customOptions?: UseMutationOptions<
    void,
    CustomError,
    { id: number; name: string }
  >,
): UseMutationResult<void, CustomError, { id: number; name: string }> => {
  const queryClient = useQueryClient();
  return useMutation({
    ...customOptions,
    mutationFn: ({ id, name }) => chatService.renameFolder(id, name),
    onSuccess: async (...args) => {
      await queryClient.invalidateQueries([QUERY_KEYS.GET_CHAT_FOLDERS]);
      customOptions?.onSuccess?.(...args);
    },
  });
};

// Its conversations stay and are in no folder after this.
export const useDeleteChatFolder = (
  customOptions?: UseMutationOptions<void, CustomError, number>,
): UseMutationResult<void, CustomError, number> => {
  const queryClient = useQueryClient();
  return useMutation({
    ...customOptions,
    mutationFn: (id: number) => chatService.deleteFolder(id),
    onSuccess: async (...args) => {
      await Promise.all([
        queryClient.invalidateQueries([QUERY_KEYS.GET_CHAT_FOLDERS]),
        queryClient.invalidateQueries([QUERY_KEYS.GET_CHAT_SESSIONS]),
      ]);
      customOptions?.onSuccess?.(...args);
    },
  });
};

// Cleanup orphaned chat sessions
export const useCleanupOrphanedChats = (
  customOptions?: UseMutationOptions<
    { deletedCount: number },
    CustomError,
    void
  >,
): UseMutationResult<{ deletedCount: number }, CustomError, void> => {
  const { onSuccess: onCustomSuccess, onError: onCustomError } =
    customOptions || {};
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: async () => {
      return chatService.cleanupOrphanedSessions();
    },
    onSuccess: async (data, variables, context) => {
      if (data.deletedCount > 0) {
        await queryClient.invalidateQueries([QUERY_KEYS.GET_CHAT_SESSIONS]);
      }
      onCustomSuccess?.(data, variables, context);
    },
    onError: (...args) => {
      onCustomError?.(...args);
    },
  });
};

// Chat Message Controllers

// Get messages for a session
export const useGetChatMessages = (
  sessionId?: number,
  limit?: number,
  offset?: number,
  customOptions?: UseQueryOptions<ChatMessage[], CustomError, ChatMessage[]>,
) => {
  return useQuery({
    queryKey: [QUERY_KEYS.GET_CHAT_MESSAGES, sessionId, limit, offset],
    queryFn: async () => {
      return chatService.getMessages(sessionId!, limit, offset);
    },
    enabled: !!sessionId,
    ...customOptions,
  });
};

// Get messages with full context
export const useGetChatMessagesWithContext = (
  sessionId?: number,
  limit?: number,
  offset?: number,
  customOptions?: UseQueryOptions<
    ChatMessageWithContext[],
    CustomError,
    ChatMessageWithContext[]
  >,
) => {
  return useQuery({
    queryKey: [
      QUERY_KEYS.GET_CHAT_MESSAGES_WITH_CONTEXT,
      sessionId,
      limit,
      offset,
    ],
    queryFn: async () => {
      return chatService.getMessagesWithContext(sessionId!, limit, offset);
    },
    enabled: !!sessionId,
    ...customOptions,
  });
};

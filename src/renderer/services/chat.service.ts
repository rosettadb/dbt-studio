import { client } from '../config/client';
import type {
  ChatFolder,
  ChatSession,
  ChatMessage,
  ChatMessageWithContext,
  NewChatSession,
} from '../../types/chat';

class ChatService {
  // Chat Session Management

  static async getLatestCompactionSummary(sessionId: number): Promise<{
    id: number;
    conversationId: number;
    content: string;
    coversUpToMessageId: number | null;
    createdAt: string | null;
    updatedAt: string | null;
  } | null> {
    const { data } = await client.post<
      number,
      {
        id: number;
        conversationId: number;
        content: string;
        coversUpToMessageId: number | null;
        createdAt: string | null;
        updatedAt: string | null;
      } | null
    >('chat:conversation:get-latest-compaction-summary', sessionId);
    return data;
  }

  // Get all chat sessions
  static async getSessions(
    filter?:
      | number
      | {
          projectId?: number;
          scope?: string;
          connectionId?: string | null;
          notebookId?: string | null;
          pageId?: string | null;
        },
  ): Promise<ChatSession[]> {
    const payload = typeof filter === 'number' ? { projectId: filter } : filter;
    const { data } = await client.post<any, ChatSession[]>(
      'chat:conversation:list',
      payload,
    );
    return data;
  }

  // Get specific chat session
  static async getSession(sessionId: number): Promise<ChatSession | null> {
    const { data } = await client.post<number, ChatSession | null>(
      'chat:conversation:get',
      sessionId,
    );
    return data;
  }

  // Create new chat session
  static async createSession(
    title: string,
    projectId?: number,
    scope?: string,
    connectionId?: string,
    notebookId?: string,
    pageId?: string,
    folderId?: number,
    inRecents?: boolean,
  ): Promise<ChatSession> {
    const { data } = await client.post<
      {
        title: string;
        projectId?: number;
        scope?: string;
        connectionId?: string;
        notebookId?: string;
        pageId?: string;
        folderId?: number;
        inRecents?: boolean;
      },
      ChatSession
    >('chat:conversation:create', {
      title,
      projectId,
      scope,
      connectionId,
      notebookId,
      pageId,
      folderId,
      inRecents,
    });
    return data;
  }

  // Update chat session
  static async updateSession(
    sessionId: number,
    updates: Partial<NewChatSession>,
  ): Promise<void> {
    await client.post<{ id: number; updates: Partial<NewChatSession> }>(
      'chat:conversation:update',
      { id: sessionId, updates },
    );
  }

  // Delete chat session
  static async deleteSession(sessionId: number): Promise<void> {
    await client.post<number>('chat:conversation:delete', sessionId);
  }

  // Cleanup orphaned chat sessions
  static async cleanupOrphanedSessions(): Promise<{ deletedCount: number }> {
    const { data } = await client.post<any, { deletedCount: number }>(
      'chat:conversation:cleanup-orphaned',
      {},
    );
    return data;
  }

  // Folders of the AI workspace
  static async getFolders(): Promise<ChatFolder[]> {
    const { data } = await client.get<ChatFolder[]>('chat:folder:list');
    return data;
  }

  static async createFolder(name: string): Promise<ChatFolder> {
    const { data } = await client.post<{ name: string }, ChatFolder>(
      'chat:folder:create',
      { name },
    );
    return data;
  }

  static async renameFolder(id: number, name: string): Promise<void> {
    await client.post<{ id: number; name: string }>('chat:folder:rename', {
      id,
      name,
    });
  }

  static async deleteFolder(id: number): Promise<void> {
    await client.post<number>('chat:folder:delete', id);
  }

  // Chat Message Management

  // Get messages for a session
  static async getMessages(
    sessionId: number,
    limit?: number,
    offset?: number,
  ): Promise<ChatMessage[]> {
    const { data } = await client.post<
      { sessionId: number; limit?: number; offset?: number },
      ChatMessage[]
    >('chat:message:list', { sessionId, limit, offset });
    return data;
  }

  // Get messages with full context
  static async getMessagesWithContext(
    sessionId: number,
    limit?: number,
    offset?: number,
  ): Promise<ChatMessageWithContext[]> {
    const { data } = await client.post<
      { sessionId: number; limit?: number; offset?: number },
      ChatMessageWithContext[]
    >('chat:message:list-with-context', { sessionId, limit, offset });
    return data;
  }

  // Context Management

  // Resolve selected file context with DBT enhancements
  static async resolveSelectedFileContext(
    filePath: string,
    projectPath?: string,
  ): Promise<any> {
    const { data } = await client.post<
      { filePath: string; projectPath?: string },
      any
    >('chat:context:resolve-selected-file', { filePath, projectPath });
    return data;
  }

  // Get file metadata without full content
  static async getFileMetadata(filePath: string): Promise<{
    path: string;
    name: string;
    size: number;
    lastModified: string;
    language: string;
    fileType: string;
  }> {
    const { data } = await client.post<
      string,
      {
        path: string;
        name: string;
        size: number;
        lastModified: string;
        language: string;
        fileType: string;
      }
    >('chat:context:get-file-metadata', filePath);
    return data;
  }
}

// Export service instance following your existing pattern
export const chatService = {
  // Session management
  getLatestCompactionSummary: ChatService.getLatestCompactionSummary,
  getSessions: ChatService.getSessions,
  getSession: ChatService.getSession,
  createSession: ChatService.createSession,
  updateSession: ChatService.updateSession,
  deleteSession: ChatService.deleteSession,
  cleanupOrphanedSessions: ChatService.cleanupOrphanedSessions,
  getFolders: ChatService.getFolders,
  createFolder: ChatService.createFolder,
  renameFolder: ChatService.renameFolder,
  deleteFolder: ChatService.deleteFolder,

  // Message management
  getMessages: ChatService.getMessages,
  getMessagesWithContext: ChatService.getMessagesWithContext,

  // Context management
  resolveSelectedFileContext: ChatService.resolveSelectedFileContext,
  getFileMetadata: ChatService.getFileMetadata,
};

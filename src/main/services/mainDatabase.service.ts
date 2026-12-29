/* eslint-disable no-useless-catch */
// Main Database Service using Drizzle ORM
// This service manages the SQLite database for AI providers and future features
// Following SettingsService patterns for consistency with existing codebase

import { app } from 'electron';
import path from 'path';
import crypto from 'crypto';
import Database from 'better-sqlite3';
import { drizzle, BetterSQLite3Database } from 'drizzle-orm/better-sqlite3';
import {
  eq,
  desc,
  and,
  count,
  inArray,
  isNull,
  isNotNull,
  or,
  notInArray,
  ne,
  asc,
  gt,
  exists,
  getTableColumns,
  sql as drizzleSql,
} from 'drizzle-orm';
import * as schema from '../schemas/mainDatabase.schema';
import { MainDatabaseInfo, UsageStats } from '../../types/backend';
import {
  AIProvider,
  NewAIProvider,
  ChatConversation,
  ChatFolder,
  NewChatConversation,
  ChatMessage,
  NewChatMessage,
  ChatMessageWithContext,
  ChatImageAttachment,
  NewChatImageAttachment,
  ContextItem,
  NewContextItem,
  SessionMetadata,
  ToolCall,
  NewToolCall,
  PromptTemplate,
  NewPromptTemplate,
  NewAIUsageLog,
  ChatConversationWithMessages,
} from '../schemas/mainDatabase.schema';
import { STUDIO_CHAT_SCOPE, type AgentScope } from '../../types/agentEvents';
import {
  AnalyticsPage,
  NewAnalyticsPage,
  UpdateAnalyticsPage,
} from '../../types/analyticsPages';

export interface GetConversationsFilter {
  projectId?: number;
  scope?: AgentScope;
  connectionId?: string | null;
  notebookId?: string | null;
  pageId?: string | null;
}

export type SecondBrainEvidenceCursor = {
  updatedAt: string;
  stableId: string;
};

export type SecondBrainSessionEvidenceRow = {
  stableId: string;
  conversationId: number;
  conversationTitle: string;
  projectId: number | null;
  scope: string;
  connectionId: string | null;
  notebookId: string | null;
  pageId: string | null;
  role: string;
  content: string;
  toolCalls: unknown;
  contextItems: unknown;
  createdAt: string;
  updatedAt: string;
};

export type SecondBrainAnalyticsEvidenceRow = {
  stableId: string;
  connectionId: string;
  title: string;
  routePath: string;
  markdownContent: string;
  createdAt: string;
  updatedAt: string;
};

export default class MainDatabaseService {
  private static sqlite: Database.Database | null = null;

  private static db: BetterSQLite3Database<typeof schema> | null = null;

  private static factoryResetInProgress = false;

  private static readonly DB_PATH = path.join(
    app.getPath('userData'),
    'main-database.db',
  );

  // Initialize database following SettingsService patterns
  static async initializeDatabase(): Promise<void> {
    if (this.factoryResetInProgress) {
      throw new Error('Main database is unavailable during factory reset');
    }
    try {
      if (!this.sqlite) {
        // Create SQLite connection with optimizations
        this.sqlite = new Database(this.DB_PATH);

        // Enable WAL mode for better concurrency (like existing connection handling)
        this.sqlite.pragma('journal_mode = WAL');
        this.sqlite.pragma('synchronous = NORMAL');
        this.sqlite.pragma('cache_size = 1000');
        this.sqlite.pragma('temp_store = memory');
        this.sqlite.pragma('foreign_keys = ON');

        // Create Drizzle instance
        this.db = drizzle(this.sqlite, { schema });

        // Run migrations
        await this.runMigrations();
      }
    } catch (error) {
      throw error;
    }
  }

  // Get database instance (early initialization pattern like SettingsService)
  private static async getDatabase(): Promise<
    BetterSQLite3Database<typeof schema>
  > {
    if (!this.db) {
      await this.initializeDatabase();
    }
    return this.db!;
  }

  // Run migrations (following SettingsService version management pattern)
  private static async runMigrations(): Promise<void> {
    try {
      if (!this.db) {
        throw new Error('Database not initialized');
      }

      // Drizzle will handle migrations automatically
      // For now, we'll create tables manually until migration files are set up
      await this.createTables();

      // After creating tables, ensure schema is up to date for existing installs
      await this.ensureSchemaUpToDate();
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[MAIN DATABASE] Migration error:', error);
      throw error;
    }
  }

  // Create tables manually (temporary until proper migrations are set up)
  private static async createTables(): Promise<void> {
    if (!this.sqlite) {
      // eslint-disable-next-line no-console
      console.error('[MAIN DATABASE] SQLite connection not initialized');
      throw new Error('SQLite connection not initialized');
    }

    const createTablesSQL = `
      -- AI Providers table
      CREATE TABLE IF NOT EXISTS ai_providers (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL UNIQUE,
        type TEXT NOT NULL,
        config TEXT NOT NULL,
        is_active INTEGER DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );

      -- Folders of the AI workspace
      CREATE TABLE IF NOT EXISTS chat_folders (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );

      -- Chat Conversations table
      CREATE TABLE IF NOT EXISTS chat_conversations (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        title TEXT NOT NULL,
        project_id INTEGER,
        provider_id INTEGER,
        screen_key TEXT DEFAULT 'project',
        connection_id TEXT,
        notebook_id TEXT,
        page_id TEXT,
        folder_id INTEGER,
        in_recents INTEGER NOT NULL DEFAULT 0,
        is_pinned INTEGER NOT NULL DEFAULT 0,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (provider_id) REFERENCES ai_providers(id) ON DELETE SET NULL,
        FOREIGN KEY (folder_id) REFERENCES chat_folders(id) ON DELETE SET NULL
      );

      -- Chat Messages table - Enhanced with Continue.dev features
      CREATE TABLE IF NOT EXISTS chat_messages (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL,
        role TEXT NOT NULL,
        content TEXT NOT NULL,
        metadata TEXT,
        tool_calls TEXT,
        context_items TEXT,
        thinking_content TEXT,
        signature TEXT,
        is_streaming INTEGER DEFAULT 0,
        parent_message_id INTEGER,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE,
        FOREIGN KEY (parent_message_id) REFERENCES chat_messages(id) ON DELETE SET NULL
      );

      -- Context Items table - For Continue.dev context providers
      CREATE TABLE IF NOT EXISTS context_items (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id INTEGER NOT NULL,
        type TEXT NOT NULL,
        name TEXT NOT NULL,
        description TEXT,
        content TEXT NOT NULL,
        metadata TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE
      );

      CREATE TABLE IF NOT EXISTS chat_image_attachments (
        id TEXT PRIMARY KEY,
        conversation_id INTEGER NOT NULL,
        message_id INTEGER,
        name TEXT NOT NULL,
        media_type TEXT NOT NULL,
        byte_size INTEGER NOT NULL,
        width INTEGER NOT NULL,
        height INTEGER NOT NULL,
        storage_key TEXT NOT NULL,
        data_url TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE,
        FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE
      );

      -- Session Metadata table - For Continue.dev session-specific data
      CREATE TABLE IF NOT EXISTS session_metadata (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL,
        key TEXT NOT NULL,
        value TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE
      );

      -- Tool Calls table - For Continue.dev tool execution tracking
      CREATE TABLE IF NOT EXISTS tool_calls (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        message_id INTEGER NOT NULL,
        tool_name TEXT NOT NULL,
        tool_input TEXT NOT NULL,
        tool_output TEXT,
        status TEXT NOT NULL DEFAULT 'pending',
        started_at TEXT DEFAULT (datetime('now')),
        completed_at TEXT,
        error_message TEXT,
        FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE
      );

      -- Prompt Templates table
      CREATE TABLE IF NOT EXISTS prompt_templates (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT,
        template TEXT NOT NULL,
        category TEXT NOT NULL,
        provider_type TEXT,
        is_system INTEGER DEFAULT 0,
        variables TEXT,
        created_at TEXT DEFAULT (datetime('now'))
      );

      -- AI Usage Logs table
      CREATE TABLE IF NOT EXISTS ai_usage_logs (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        provider_id INTEGER,
        conversation_id INTEGER,
        operation_type TEXT NOT NULL,
        tokens_used INTEGER,
        cost_estimate REAL,
        duration_ms INTEGER NOT NULL,
        status TEXT NOT NULL,
        error_message TEXT,
        created_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (provider_id) REFERENCES ai_providers(id) ON DELETE SET NULL,
        FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE SET NULL
      );

      -- Chat Compaction Summaries table
      CREATE TABLE IF NOT EXISTS chat_compaction_summaries (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        conversation_id INTEGER NOT NULL,
        content TEXT NOT NULL,
        covers_up_to_message_id INTEGER,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now')),
        FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE
      );

      -- Create indexes for performance
      CREATE INDEX IF NOT EXISTS ai_providers_name_idx ON ai_providers(name);
      CREATE INDEX IF NOT EXISTS ai_providers_type_idx ON ai_providers(type);
      CREATE INDEX IF NOT EXISTS ai_providers_active_idx ON ai_providers(is_active);

      CREATE INDEX IF NOT EXISTS chat_messages_conversation_idx ON chat_messages(conversation_id);
      CREATE INDEX IF NOT EXISTS chat_messages_role_idx ON chat_messages(role);
      CREATE INDEX IF NOT EXISTS chat_messages_created_at_idx ON chat_messages(created_at);

      CREATE INDEX IF NOT EXISTS context_items_message_idx ON context_items(message_id);
      CREATE INDEX IF NOT EXISTS context_items_type_idx ON context_items(type);
      CREATE INDEX IF NOT EXISTS context_items_name_idx ON context_items(name);
      CREATE INDEX IF NOT EXISTS chat_image_attachments_conversation_idx ON chat_image_attachments(conversation_id);
      CREATE INDEX IF NOT EXISTS chat_image_attachments_message_idx ON chat_image_attachments(message_id);

      CREATE INDEX IF NOT EXISTS session_metadata_conversation_idx ON session_metadata(conversation_id);
      CREATE INDEX IF NOT EXISTS session_metadata_key_idx ON session_metadata(key);
      CREATE UNIQUE INDEX IF NOT EXISTS session_metadata_unique_idx ON session_metadata(conversation_id, key);

      CREATE INDEX IF NOT EXISTS tool_calls_message_idx ON tool_calls(message_id);
      CREATE INDEX IF NOT EXISTS tool_calls_tool_name_idx ON tool_calls(tool_name);
      CREATE INDEX IF NOT EXISTS tool_calls_status_idx ON tool_calls(status);
      CREATE INDEX IF NOT EXISTS tool_calls_started_at_idx ON tool_calls(started_at);

      CREATE INDEX IF NOT EXISTS prompt_templates_category_idx ON prompt_templates(category);
      CREATE INDEX IF NOT EXISTS prompt_templates_provider_type_idx ON prompt_templates(provider_type);
      CREATE INDEX IF NOT EXISTS prompt_templates_system_idx ON prompt_templates(is_system);

      CREATE INDEX IF NOT EXISTS ai_usage_logs_provider_idx ON ai_usage_logs(provider_id);
      CREATE INDEX IF NOT EXISTS ai_usage_logs_conversation_idx ON ai_usage_logs(conversation_id);
      CREATE INDEX IF NOT EXISTS ai_usage_logs_operation_idx ON ai_usage_logs(operation_type);
      CREATE INDEX IF NOT EXISTS ai_usage_logs_status_idx ON ai_usage_logs(status);
      CREATE INDEX IF NOT EXISTS ai_usage_logs_created_at_idx ON ai_usage_logs(created_at);

      CREATE INDEX IF NOT EXISTS chat_compaction_summaries_conversation_idx ON chat_compaction_summaries(conversation_id);

      -- Analytics Pages table
      CREATE TABLE IF NOT EXISTS analytics_pages (
        id TEXT PRIMARY KEY,
        connection_id TEXT NOT NULL,
        title TEXT NOT NULL,
        route_path TEXT NOT NULL,
        markdown_content TEXT NOT NULL,
        created_at TEXT DEFAULT (datetime('now')),
        updated_at TEXT DEFAULT (datetime('now'))
      );
      CREATE INDEX IF NOT EXISTS analytics_pages_connection_idx ON analytics_pages(connection_id);
      CREATE INDEX IF NOT EXISTS analytics_pages_route_path_idx ON analytics_pages(route_path);
      CREATE UNIQUE INDEX IF NOT EXISTS analytics_pages_unique_route_idx ON analytics_pages(connection_id, route_path);

      -- Static Site Build State table
      CREATE TABLE IF NOT EXISTS analytics_static_site_state (
        connection_id TEXT PRIMARY KEY,
        last_build_path TEXT NOT NULL,
        last_build_at TEXT NOT NULL,
        last_build_page_count INTEGER NOT NULL DEFAULT 0,
        last_build_query_count INTEGER NOT NULL DEFAULT 0
      );

      CREATE TABLE IF NOT EXISTS analytics_published_sites (
        connection_id TEXT PRIMARY KEY,
        site_id TEXT NOT NULL
      );
    `;

    this.sqlite.exec(createTablesSQL);
  }

  // Ensure schema is up-to-date for users with older DB files
  private static async ensureSchemaUpToDate(): Promise<void> {
    if (!this.sqlite) {
      throw new Error('SQLite connection not initialized');
    }

    // Helper to get current columns of a table
    const getColumns = (table: string): Set<string> => {
      const stmt = this.sqlite!.prepare(`PRAGMA table_info(${table});`);
      const rows = stmt.all() as Array<{ name: string }>;
      return new Set(rows.map((r) => r.name));
    };

    try {
      const alterStatements: string[] = [];

      // chat_conversations: ensure enhanced columns exist
      const chatConvCols = getColumns('chat_conversations');

      if (!chatConvCols.has('project_id')) {
        alterStatements.push(
          'ALTER TABLE chat_conversations ADD COLUMN project_id INTEGER;',
        );
      }

      if (!chatConvCols.has('provider_id')) {
        alterStatements.push(
          'ALTER TABLE chat_conversations ADD COLUMN provider_id INTEGER;',
        );
      }

      if (!chatConvCols.has('screen_key')) {
        alterStatements.push(
          "ALTER TABLE chat_conversations ADD COLUMN screen_key TEXT DEFAULT 'project';",
        );
      }

      if (!chatConvCols.has('connection_id')) {
        alterStatements.push(
          'ALTER TABLE chat_conversations ADD COLUMN connection_id TEXT;',
        );
      }
      if (!chatConvCols.has('notebook_id')) {
        alterStatements.push(
          'ALTER TABLE chat_conversations ADD COLUMN notebook_id TEXT;',
        );
        alterStatements.push(
          'CREATE INDEX IF NOT EXISTS chat_conversations_notebook_idx ON chat_conversations(notebook_id);',
        );
      }

      if (!chatConvCols.has('page_id')) {
        alterStatements.push(
          'ALTER TABLE chat_conversations ADD COLUMN page_id TEXT;',
        );
        alterStatements.push(
          'CREATE INDEX IF NOT EXISTS chat_conversations_page_idx ON chat_conversations(page_id);',
        );
      }

      if (!chatConvCols.has('folder_id')) {
        alterStatements.push(
          'ALTER TABLE chat_conversations ADD COLUMN folder_id INTEGER REFERENCES chat_folders(id) ON DELETE SET NULL;',
        );
      }

      if (!chatConvCols.has('in_recents')) {
        alterStatements.push(
          'ALTER TABLE chat_conversations ADD COLUMN in_recents INTEGER NOT NULL DEFAULT 0;',
        );
      }

      if (!chatConvCols.has('is_pinned')) {
        alterStatements.push(
          'ALTER TABLE chat_conversations ADD COLUMN is_pinned INTEGER NOT NULL DEFAULT 0;',
        );
      }

      // Ensure indexes exist for chat_conversations (safe with CREATE INDEX IF NOT EXISTS if columns exist)
      // We run these after potentially adding columns above
      alterStatements.push(
        'CREATE INDEX IF NOT EXISTS chat_conversations_project_idx ON chat_conversations(project_id);',
      );
      alterStatements.push(
        'CREATE INDEX IF NOT EXISTS chat_conversations_screen_key_idx ON chat_conversations(screen_key);',
      );
      alterStatements.push(
        'CREATE INDEX IF NOT EXISTS chat_conversations_connection_idx ON chat_conversations(connection_id);',
      );
      alterStatements.push(
        'CREATE INDEX IF NOT EXISTS chat_conversations_notebook_idx ON chat_conversations(notebook_id);',
      );
      alterStatements.push(
        'CREATE INDEX IF NOT EXISTS chat_conversations_page_idx ON chat_conversations(page_id);',
      );
      alterStatements.push(
        'CREATE INDEX IF NOT EXISTS chat_conversations_provider_idx ON chat_conversations(provider_id);',
      );
      alterStatements.push(
        'CREATE INDEX IF NOT EXISTS chat_conversations_folder_idx ON chat_conversations(folder_id);',
      );
      alterStatements.push(
        'CREATE INDEX IF NOT EXISTS chat_conversations_created_at_idx ON chat_conversations(created_at);',
      );

      // chat_messages: ensure enhanced columns exist
      const chatMsgCols = getColumns('chat_messages');
      if (!chatMsgCols.has('tool_calls')) {
        alterStatements.push(
          'ALTER TABLE chat_messages ADD COLUMN tool_calls TEXT;',
        );
      }
      if (!chatMsgCols.has('context_items')) {
        alterStatements.push(
          'ALTER TABLE chat_messages ADD COLUMN context_items TEXT;',
        );
      }
      if (!chatMsgCols.has('thinking_content')) {
        alterStatements.push(
          'ALTER TABLE chat_messages ADD COLUMN thinking_content TEXT;',
        );
      }
      if (!chatMsgCols.has('signature')) {
        alterStatements.push(
          'ALTER TABLE chat_messages ADD COLUMN signature TEXT;',
        );
      }
      if (!chatMsgCols.has('is_streaming')) {
        alterStatements.push(
          'ALTER TABLE chat_messages ADD COLUMN is_streaming INTEGER DEFAULT 0;',
        );
      }
      if (!chatMsgCols.has('parent_message_id')) {
        alterStatements.push(
          'ALTER TABLE chat_messages ADD COLUMN parent_message_id INTEGER;',
        );
      }

      const imageAttachmentCols = getColumns('chat_image_attachments');
      if (!imageAttachmentCols.has('data_url')) {
        alterStatements.push(
          'ALTER TABLE chat_image_attachments ADD COLUMN data_url TEXT;',
        );
      }

      // Ensure indexes exist for chat_messages (safe if columns exist)
      alterStatements.push(
        'CREATE INDEX IF NOT EXISTS chat_messages_parent_idx ON chat_messages(parent_message_id);',
      );
      alterStatements.push(
        'CREATE INDEX IF NOT EXISTS chat_messages_streaming_idx ON chat_messages(is_streaming);',
      );

      if (alterStatements.length > 0) {
        const transaction = this.sqlite.transaction((sqls: string[]) => {
          sqls.forEach((sql) => {
            this.sqlite!.prepare(sql).run();
          });
        });
        transaction(alterStatements);
        // Note: SQLite cannot add foreign keys via ALTER TABLE; acceptable for legacy DBs.
      }

      // tool_calls table might be missing entirely on older DBs; create if absent
      const tables = this.sqlite
        .prepare("SELECT name FROM sqlite_master WHERE type='table'")
        .all() as Array<{ name: string }>;
      const tableNames = new Set(tables.map((t) => t.name));
      if (!tableNames.has('tool_calls')) {
        this.sqlite.exec(`
          CREATE TABLE IF NOT EXISTS tool_calls (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            message_id INTEGER NOT NULL,
            tool_name TEXT NOT NULL,
            tool_input TEXT NOT NULL,
            tool_output TEXT,
            status TEXT NOT NULL DEFAULT 'pending',
            started_at TEXT DEFAULT (datetime('now')),
            completed_at TEXT,
            error_message TEXT,
            FOREIGN KEY (message_id) REFERENCES chat_messages(id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS tool_calls_message_idx ON tool_calls(message_id);
          CREATE INDEX IF NOT EXISTS tool_calls_tool_name_idx ON tool_calls(tool_name);
          CREATE INDEX IF NOT EXISTS tool_calls_status_idx ON tool_calls(status);
          CREATE INDEX IF NOT EXISTS tool_calls_started_at_idx ON tool_calls(started_at);
        `);
      }

      // chat_compaction_summaries table might be missing
      if (!tableNames.has('chat_compaction_summaries')) {
        this.sqlite.exec(`
          CREATE TABLE IF NOT EXISTS chat_compaction_summaries (
            id INTEGER PRIMARY KEY AUTOINCREMENT,
            conversation_id INTEGER NOT NULL,
            content TEXT NOT NULL,
            covers_up_to_message_id INTEGER,
            created_at TEXT DEFAULT (datetime('now')),
            updated_at TEXT DEFAULT (datetime('now')),
            FOREIGN KEY (conversation_id) REFERENCES chat_conversations(id) ON DELETE CASCADE
          );
          CREATE INDEX IF NOT EXISTS chat_compaction_summaries_conversation_idx ON chat_compaction_summaries(conversation_id);
        `);
      }

      // analytics_pages table might be missing
      if (!tableNames.has('analytics_pages')) {
        this.sqlite.exec(`
          CREATE TABLE IF NOT EXISTS analytics_pages (
            id TEXT PRIMARY KEY,
            connection_id TEXT NOT NULL,
            title TEXT NOT NULL,
            route_path TEXT NOT NULL,
            markdown_content TEXT NOT NULL,
            created_at TEXT DEFAULT (datetime('now')),
            updated_at TEXT DEFAULT (datetime('now'))
          );
          CREATE INDEX IF NOT EXISTS analytics_pages_connection_idx ON analytics_pages(connection_id);
          CREATE INDEX IF NOT EXISTS analytics_pages_route_path_idx ON analytics_pages(route_path);
          CREATE UNIQUE INDEX IF NOT EXISTS analytics_pages_unique_route_idx ON analytics_pages(connection_id, route_path);
        `);
      }

      // analytics_static_site_state table might be missing
      if (!tableNames.has('analytics_static_site_state')) {
        this.sqlite.exec(`
          CREATE TABLE IF NOT EXISTS analytics_static_site_state (
            connection_id TEXT PRIMARY KEY,
            last_build_path TEXT NOT NULL,
            last_build_at TEXT NOT NULL,
            last_build_page_count INTEGER NOT NULL DEFAULT 0,
            last_build_query_count INTEGER NOT NULL DEFAULT 0
          );
        `);
      }

      // analytics_published_sites table might be missing
      if (!tableNames.has('analytics_published_sites')) {
        this.sqlite.exec(`
          CREATE TABLE IF NOT EXISTS analytics_published_sites (
            connection_id TEXT PRIMARY KEY,
            site_id TEXT NOT NULL
          );
        `);
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[MAIN DATABASE] ensureSchemaUpToDate error:', error);
      // Re-throw to surface during init so we know something went wrong
      throw error;
    }
  }

  // AI Provider Management (following SettingsService patterns)
  static async saveProvider(provider: NewAIProvider): Promise<AIProvider> {
    const db = await this.getDatabase();

    try {
      const results = await db
        .insert(schema.aiProviders)
        .values({
          ...provider,
          updatedAt: new Date().toISOString(),
        })
        .returning();

      const [result] = Array.isArray(results) ? results : [results];
      if (!result) {
        throw new Error('Failed to save provider');
      }

      return result;
    } catch (error) {
      throw error;
    }
  }

  static async getProviders(): Promise<AIProvider[]> {
    const db = await this.getDatabase();

    try {
      const providers = await db
        .select()
        .from(schema.aiProviders)
        .orderBy(desc(schema.aiProviders.createdAt));

      return providers;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(
        '[MAIN DATABASE] getProviders - Error fetching providers:',
        error,
      );
      throw error;
    }
  }

  static async getProvider(id: number): Promise<AIProvider | null> {
    const db = await this.getDatabase();

    try {
      const results = await db
        .select()
        .from(schema.aiProviders)
        .where(eq(schema.aiProviders.id, id));

      if (Array.isArray(results)) {
        return results[0] || null;
      }
      return null;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(
        `[MAIN DATABASE] getProvider - Error getting provider ${id}:`,
        error,
      );
      throw error;
    }
  }

  static async updateProvider(
    id: number,
    updates: Partial<NewAIProvider>,
  ): Promise<void> {
    const db = await this.getDatabase();

    try {
      const updateData = {
        ...updates,
        updatedAt: new Date().toISOString(),
      };

      await db
        .update(schema.aiProviders)
        .set(updateData)
        .where(eq(schema.aiProviders.id, id));
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[MAIN DATABASE] Error during provider update:', error);
      // eslint-disable-next-line no-console
      console.error('[MAIN DATABASE] Error details:', {
        id,
        updates,
        errorMessage: error instanceof Error ? error.message : String(error),
        errorStack: error instanceof Error ? error.stack : undefined,
      });
      throw error;
    }
  }

  static async deleteProvider(id: number): Promise<void> {
    const db = await this.getDatabase();

    try {
      await db.delete(schema.aiProviders).where(eq(schema.aiProviders.id, id));
    } catch (error) {
      throw error;
    }
  }

  static async getActiveProvider(): Promise<AIProvider | null> {
    const db = await this.getDatabase();

    try {
      const results = await db
        .select()
        .from(schema.aiProviders)
        .where(eq(schema.aiProviders.isActive, true));

      return results[0] || null;
    } catch (error) {
      throw error;
    }
  }

  static async setActiveProvider(id: number): Promise<void> {
    const db = await this.getDatabase();

    try {
      // First, deactivate all providers
      await db.update(schema.aiProviders).set({ isActive: false });

      // Then activate the selected provider
      await db
        .update(schema.aiProviders)
        .set({ isActive: true })
        .where(eq(schema.aiProviders.id, id));
    } catch (error) {
      throw error;
    }
  }

  static async deactivateAllProviders(): Promise<void> {
    const db = await this.getDatabase();

    try {
      // Deactivate all providers
      await db.update(schema.aiProviders).set({ isActive: false });
    } catch (error) {
      throw error;
    }
  }

  // Chat Conversation Management
  static async createConversation(
    title: string,
    projectId?: number,
    providerId?: number,
    scope?: AgentScope,
    connectionId?: string,
    notebookId?: string,
    pageId?: string,
    folderId?: number,
    inRecents?: boolean,
  ): Promise<ChatConversation> {
    const db = await this.getDatabase();

    try {
      const results = await db
        .insert(schema.chatConversations)
        .values({
          title,
          projectId,
          providerId,
          scope: scope ?? 'project',
          connectionId,
          notebookId,
          pageId,
          folderId,
          inRecents,
        })
        .returning();

      const [result] = Array.isArray(results) ? results : [results];
      if (!result) {
        throw new Error('Failed to create conversation');
      }

      return result;
    } catch (error) {
      throw error;
    }
  }

  /**
   * The conversations, each with `hasMessages`: whether a message of it was
   * saved (a conversation without any is a draft).
   */
  static async getConversations(
    filter: number | GetConversationsFilter = {},
  ): Promise<Array<ChatConversation & { hasMessages: boolean }>> {
    const db = await this.getDatabase();

    const opts: GetConversationsFilter =
      typeof filter === 'number' ? { projectId: filter } : filter;

    try {
      const conditions = [];
      if (opts.projectId !== undefined)
        conditions.push(eq(schema.chatConversations.projectId, opts.projectId));
      if (opts.scope !== undefined)
        conditions.push(eq(schema.chatConversations.scope, opts.scope));
      if (opts.connectionId !== undefined) {
        if (opts.connectionId === null) {
          conditions.push(isNull(schema.chatConversations.connectionId));
        } else {
          conditions.push(
            eq(schema.chatConversations.connectionId, opts.connectionId),
          );
        }
      }
      if (opts.notebookId !== undefined) {
        if (opts.notebookId === null) {
          conditions.push(isNull(schema.chatConversations.notebookId));
        } else {
          conditions.push(
            eq(schema.chatConversations.notebookId, opts.notebookId),
          );
        }
      }
      if (opts.pageId !== undefined) {
        if (opts.pageId === null) {
          conditions.push(isNull(schema.chatConversations.pageId));
        } else {
          conditions.push(eq(schema.chatConversations.pageId, opts.pageId));
        }
      }

      const hasMessages = exists(
        db
          .select({ id: schema.chatMessages.id })
          .from(schema.chatMessages)
          .where(
            eq(schema.chatMessages.conversationId, schema.chatConversations.id),
          ),
      ).mapWith(Boolean);
      const query = db
        .select({
          ...getTableColumns(schema.chatConversations),
          hasMessages,
        })
        .from(schema.chatConversations)
        .orderBy(desc(schema.chatConversations.updatedAt));

      return conditions.length > 0
        ? await query.where(and(...conditions))
        : await query;
    } catch (error) {
      throw error;
    }
  }

  static async getConversation(
    id: number,
  ): Promise<ChatConversationWithMessages | null> {
    const db = await this.getDatabase();

    try {
      const conversation = await db
        .select()
        .from(schema.chatConversations)
        .where(eq(schema.chatConversations.id, id));

      if (!conversation[0]) {
        return null;
      }

      const messages = await db
        .select()
        .from(schema.chatMessages)
        .where(eq(schema.chatMessages.conversationId, id))
        .orderBy(schema.chatMessages.createdAt);

      return {
        ...conversation[0],
        messages,
        messageCount: messages.length,
        lastMessageAt: messages[messages.length - 1]?.createdAt || undefined,
      };
    } catch (error) {
      throw error;
    }
  }

  static async getConversationScope(id: number): Promise<{
    id: number;
    projectId: number | null;
    scope: string;
    connectionId: string | null;
    notebookId: string | null;
    pageId: string | null;
  } | null> {
    const db = await this.getDatabase();
    const [conversation] = await db
      .select({
        id: schema.chatConversations.id,
        projectId: schema.chatConversations.projectId,
        scope: schema.chatConversations.scope,
        connectionId: schema.chatConversations.connectionId,
        notebookId: schema.chatConversations.notebookId,
        pageId: schema.chatConversations.pageId,
      })
      .from(schema.chatConversations)
      .where(eq(schema.chatConversations.id, id))
      .limit(1);

    return conversation ?? null;
  }

  static async getSecondBrainSessionEvidence(options: {
    after?: SecondBrainEvidenceCursor;
    limit: number;
  }): Promise<SecondBrainSessionEvidenceRow[]> {
    const db = await this.getDatabase();
    const limit = Math.max(1, Math.min(options.limit, 200));
    const effectiveUpdatedAt = drizzleSql<string>`coalesce(${schema.chatMessages.updatedAt}, ${schema.chatMessages.createdAt}, '')`;
    const conditions = [
      inArray(schema.chatMessages.role, ['user', 'assistant']),
      or(
        eq(schema.chatMessages.isStreaming, false),
        isNull(schema.chatMessages.isStreaming),
      )!,
    ];
    if (options.after) {
      if (!/^\d+$/u.test(options.after.stableId)) {
        throw new Error('Invalid Second Brain session evidence cursor.');
      }
      conditions.push(
        or(
          gt(effectiveUpdatedAt, options.after.updatedAt),
          and(
            eq(effectiveUpdatedAt, options.after.updatedAt),
            gt(schema.chatMessages.id, Number(options.after.stableId)),
          ),
        )!,
      );
    }

    const rows = await db
      .select({
        stableId: schema.chatMessages.id,
        conversationId: schema.chatConversations.id,
        conversationTitle: schema.chatConversations.title,
        projectId: schema.chatConversations.projectId,
        scope: schema.chatConversations.scope,
        connectionId: schema.chatConversations.connectionId,
        notebookId: schema.chatConversations.notebookId,
        pageId: schema.chatConversations.pageId,
        role: schema.chatMessages.role,
        content: schema.chatMessages.content,
        toolCalls: schema.chatMessages.toolCalls,
        contextItems: schema.chatMessages.contextItems,
        createdAt: schema.chatMessages.createdAt,
        updatedAt: effectiveUpdatedAt,
      })
      .from(schema.chatMessages)
      .innerJoin(
        schema.chatConversations,
        eq(schema.chatMessages.conversationId, schema.chatConversations.id),
      )
      .where(and(...conditions))
      .orderBy(asc(effectiveUpdatedAt), asc(schema.chatMessages.id))
      .limit(limit);

    return rows.map((row) => ({
      ...row,
      stableId: String(row.stableId),
      createdAt: row.createdAt ?? '',
      updatedAt: row.updatedAt,
    }));
  }

  static async getSecondBrainAnalyticsEvidence(options: {
    after?: SecondBrainEvidenceCursor;
    limit: number;
  }): Promise<SecondBrainAnalyticsEvidenceRow[]> {
    const db = await this.getDatabase();
    const limit = Math.max(1, Math.min(options.limit, 100));
    const effectiveUpdatedAt = drizzleSql<string>`coalesce(${schema.analyticsPages.updatedAt}, ${schema.analyticsPages.createdAt}, '')`;
    const conditions = [];
    if (options.after) {
      conditions.push(
        or(
          gt(effectiveUpdatedAt, options.after.updatedAt),
          and(
            eq(effectiveUpdatedAt, options.after.updatedAt),
            gt(schema.analyticsPages.id, options.after.stableId),
          ),
        )!,
      );
    }

    const query = db
      .select({
        stableId: schema.analyticsPages.id,
        connectionId: schema.analyticsPages.connectionId,
        title: schema.analyticsPages.title,
        routePath: schema.analyticsPages.routePath,
        markdownContent: schema.analyticsPages.markdownContent,
        createdAt: schema.analyticsPages.createdAt,
        updatedAt: effectiveUpdatedAt,
      })
      .from(schema.analyticsPages)
      .orderBy(asc(effectiveUpdatedAt), asc(schema.analyticsPages.id))
      .limit(limit);
    const rows =
      conditions.length > 0
        ? await query.where(and(...conditions))
        : await query;

    return rows.map((row) => ({
      ...row,
      createdAt: row.createdAt ?? '',
      updatedAt: row.updatedAt,
    }));
  }

  static async updateConversation(
    id: number,
    updates: Partial<NewChatConversation>,
  ): Promise<void> {
    const db = await this.getDatabase();
    // Putting a conversation somewhere else in the list, or with another
    // project, is not using it: it keeps the time it was last used.
    const changed = Object.keys(updates);
    const isOnlyMoved =
      changed.length > 0 &&
      changed.every((key) =>
        ['folderId', 'inRecents', 'isPinned', 'projectId'].includes(key),
      );

    try {
      await db
        .update(schema.chatConversations)
        .set(
          isOnlyMoved
            ? updates
            : { ...updates, updatedAt: new Date().toISOString() },
        )
        .where(eq(schema.chatConversations.id, id));
    } catch (error) {
      throw error;
    }
  }

  /** The folders of the AI workspace, by name. */
  static async getChatFolders(): Promise<ChatFolder[]> {
    const db = await this.getDatabase();
    return db
      .select()
      .from(schema.chatFolders)
      .orderBy(drizzleSql`lower(${schema.chatFolders.name})`);
  }

  static async createChatFolder(name: string): Promise<ChatFolder> {
    const db = await this.getDatabase();
    const [folder] = await db
      .insert(schema.chatFolders)
      .values({ name })
      .returning();
    return folder;
  }

  static async renameChatFolder(id: number, name: string): Promise<void> {
    const db = await this.getDatabase();
    await db
      .update(schema.chatFolders)
      .set({ name, updatedAt: new Date().toISOString() })
      .where(eq(schema.chatFolders.id, id));
  }

  /** Deletes a folder. Its conversations stay, in no folder. */
  static async deleteChatFolder(id: number): Promise<void> {
    const db = await this.getDatabase();
    await db.delete(schema.chatFolders).where(eq(schema.chatFolders.id, id));
  }

  static async deleteConversation(id: number): Promise<void> {
    const db = await this.getDatabase();

    try {
      // Due to 'cascade' delete setup on chatMessages, contextItems,
      // toolCalls, and chatCompactionSummaries in the schema,
      // deleting the parent conversation automatically wipes all the child data.
      await db
        .delete(schema.chatConversations)
        .where(eq(schema.chatConversations.id, id));
    } catch (error) {
      throw error;
    }
  }

  /**
   * Deletes all conversations associated with a specific project.
   * Leverages database-level cascades to clean up messages, context, and logs.
   */
  static async deleteConversationsByProject(projectId: number): Promise<void> {
    const db = await this.getDatabase();
    try {
      await db
        .delete(schema.chatConversations)
        .where(eq(schema.chatConversations.projectId, projectId));
    } catch (error) {
      throw error;
    }
  }

  /**
   * Deletes all conversations associated with a specific connection.
   * Leverages database-level cascades to clean up messages, context, and logs.
   */
  static async deleteConversationsByConnection(
    connectionId: string,
  ): Promise<void> {
    const db = await this.getDatabase();
    try {
      await db
        .delete(schema.chatConversations)
        .where(eq(schema.chatConversations.connectionId, connectionId));
    } catch (error) {
      throw error;
    }
  }

  /**
   * Deletes conversations that are no longer associated with any existing project or connection.
   * Returns the number of deleted conversations.
   */
  static async deleteOrphanedConversations(
    validProjectIds: number[],
    validConnectionIds: string[],
  ): Promise<number> {
    const db = await this.getDatabase();
    try {
      const conditions = [];

      // If a conversation has a projectId that is not in the valid list, it's orphaned
      if (validProjectIds.length > 0) {
        conditions.push(
          and(
            notInArray(schema.chatConversations.projectId, validProjectIds),
            ne(schema.chatConversations.projectId, 0), // Assuming 0 is not a valid ID
          ),
        );
      } else {
        // If no valid projects exist, any conversation with a projectId is orphaned
        conditions.push(ne(schema.chatConversations.projectId, 0));
      }

      // If a conversation has a connectionId that is not in the valid list, it's orphaned
      if (validConnectionIds.length > 0) {
        conditions.push(
          notInArray(schema.chatConversations.connectionId, validConnectionIds),
        );
      } else {
        // If no valid connections exist, any conversation with a connectionId is orphaned
        conditions.push(ne(schema.chatConversations.connectionId, ''));
      }

      // We want to delete conversations that meet ANY of the orphan criteria
      // but only if they actually have the field set.
      // Actually, a simpler way:
      // Delete if (projectId IS NOT NULL AND projectId NOT IN validProjectIds)
      // OR (connectionId IS NOT NULL AND connectionId NOT IN validConnectionIds)

      const projectInvalidCondition =
        validProjectIds.length > 0
          ? or(
              isNull(schema.chatConversations.projectId),
              and(
                isNotNull(schema.chatConversations.projectId),
                notInArray(schema.chatConversations.projectId, validProjectIds),
              ),
            )
          : or(
              isNull(schema.chatConversations.projectId),
              isNotNull(schema.chatConversations.projectId),
            );

      const connectionInvalidCondition =
        validConnectionIds.length > 0
          ? or(
              isNull(schema.chatConversations.connectionId),
              and(
                isNotNull(schema.chatConversations.connectionId),
                notInArray(
                  schema.chatConversations.connectionId,
                  validConnectionIds,
                ),
              ),
            )
          : or(
              isNull(schema.chatConversations.connectionId),
              isNotNull(schema.chatConversations.connectionId),
            );

      const result = await db.delete(schema.chatConversations).where(
        and(
          projectInvalidCondition,
          connectionInvalidCondition,
          // A conversation of the AI workspace needs no project.
          or(
            ne(schema.chatConversations.scope, STUDIO_CHAT_SCOPE),
            isNotNull(schema.chatConversations.projectId),
          ),
        ),
      );

      // better-sqlite3 returns the number of changes in the info object if using run()
      // but Drizzle's delete().returning() or delete() behavior varies.
      // For better-sqlite3, we might need to use the underlying driver or just trust it.
      // Drizzle's delete() returns a result object that contains the changes for better-sqlite3.
      return (result as any).changes || 0;
    } catch (error) {
      throw error;
    }
  }

  // Chat Message Management
  static async addMessage(
    conversationId: number,
    message: Omit<NewChatMessage, 'conversationId'>,
  ): Promise<ChatMessage> {
    const db = await this.getDatabase();

    try {
      const results = await db
        .insert(schema.chatMessages)
        .values({
          ...message,
          conversationId,
        })
        .returning();

      const [result] = Array.isArray(results) ? results : [results];
      if (!result) {
        throw new Error('Failed to insert message');
      }

      // Update conversation's updatedAt timestamp
      await db
        .update(schema.chatConversations)
        .set({ updatedAt: new Date().toISOString() })
        .where(eq(schema.chatConversations.id, conversationId));

      return result;
    } catch (error) {
      throw error;
    }
  }

  static async getMessages(
    conversationId: number,
    limit?: number,
    offset?: number,
  ): Promise<ChatMessage[]> {
    const db = await this.getDatabase();

    try {
      if (limit && offset) {
        return await db
          .select()
          .from(schema.chatMessages)
          .where(eq(schema.chatMessages.conversationId, conversationId))
          .orderBy(schema.chatMessages.createdAt)
          .limit(limit)
          .offset(offset);
      }
      if (limit) {
        return await db
          .select()
          .from(schema.chatMessages)
          .where(eq(schema.chatMessages.conversationId, conversationId))
          .orderBy(schema.chatMessages.createdAt)
          .limit(limit);
      }
      if (offset) {
        return await db
          .select()
          .from(schema.chatMessages)
          .where(eq(schema.chatMessages.conversationId, conversationId))
          .orderBy(schema.chatMessages.createdAt)
          .offset(offset);
      }
      return await db
        .select()
        .from(schema.chatMessages)
        .where(eq(schema.chatMessages.conversationId, conversationId))
        .orderBy(schema.chatMessages.createdAt);
    } catch (error) {
      throw error;
    }
  }

  static async updateMessage(id: number, content: string): Promise<void> {
    const db = await this.getDatabase();

    try {
      await db
        .update(schema.chatMessages)
        .set({ content })
        .where(eq(schema.chatMessages.id, id));
    } catch (error) {
      throw error;
    }
  }

  static async deleteMessage(id: number): Promise<void> {
    const db = await this.getDatabase();

    try {
      // Delete context items for this message
      await db
        .delete(schema.contextItems)
        .where(eq(schema.contextItems.messageId, id));

      // Delete tool calls for this message
      await db
        .delete(schema.toolCalls)
        .where(eq(schema.toolCalls.messageId, id));

      // Delete the message itself
      await db
        .delete(schema.chatMessages)
        .where(eq(schema.chatMessages.id, id));
    } catch (error) {
      throw error;
    }
  }

  static async getLatestCompactionSummary(conversationId: number) {
    const db = await this.getDatabase();
    try {
      const results = await db
        .select()
        .from(schema.chatCompactionSummaries)
        .where(
          eq(schema.chatCompactionSummaries.conversationId, conversationId),
        )
        .orderBy(desc(schema.chatCompactionSummaries.id))
        .limit(1);
      return results[0] || null;
    } catch (error) {
      throw error;
    }
  }

  static async saveCompactionSummary(
    conversationId: number,
    coversUpToMessageId: number,
    content: string,
  ) {
    const db = await this.getDatabase();
    try {
      const results = await db
        .insert(schema.chatCompactionSummaries)
        .values({
          conversationId,
          content,
          coversUpToMessageId,
          createdAt: new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        })
        .returning();

      await db
        .update(schema.chatConversations)
        .set({ updatedAt: new Date().toISOString() })
        .where(eq(schema.chatConversations.id, conversationId));

      return results[0];
    } catch (error) {
      throw error;
    }
  }

  static async compactConversationMessages(
    conversationId: number,
    summarizedMessageIds: number[],
    summaryContent: string,
    createdAt?: string,
  ): Promise<ChatMessage | null> {
    if (summarizedMessageIds.length === 0) return null;

    const db = await this.getDatabase();

    try {
      await db
        .delete(schema.contextItems)
        .where(inArray(schema.contextItems.messageId, summarizedMessageIds));

      await db
        .delete(schema.toolCalls)
        .where(inArray(schema.toolCalls.messageId, summarizedMessageIds));

      await db
        .delete(schema.chatMessages)
        .where(
          and(
            eq(schema.chatMessages.conversationId, conversationId),
            inArray(schema.chatMessages.id, summarizedMessageIds),
          ),
        );

      const results = await db
        .insert(schema.chatMessages)
        .values({
          conversationId,
          role: 'system',
          content: summaryContent,
          metadata: {
            compacted: true,
            summarizedMessageCount: summarizedMessageIds.length,
          },
          createdAt: createdAt ?? new Date().toISOString(),
          updatedAt: new Date().toISOString(),
        })
        .returning();

      const [summaryMessage] = Array.isArray(results) ? results : [results];

      await db
        .update(schema.chatConversations)
        .set({ updatedAt: new Date().toISOString() })
        .where(eq(schema.chatConversations.id, conversationId));

      return summaryMessage ?? null;
    } catch (error) {
      throw error;
    }
  }

  static async getPromptTemplates(
    category?: string,
    providerType?: string,
  ): Promise<PromptTemplate[]> {
    const db = await this.getDatabase();

    try {
      const conditions = [];

      if (category) {
        conditions.push(eq(schema.promptTemplates.category, category));
      }

      if (providerType) {
        conditions.push(eq(schema.promptTemplates.providerType, providerType));
      }

      if (conditions.length > 0) {
        return await db
          .select()
          .from(schema.promptTemplates)
          .where(and(...conditions))
          .orderBy(schema.promptTemplates.name);
      }
      return await db
        .select()
        .from(schema.promptTemplates)
        .orderBy(schema.promptTemplates.name);
    } catch (error) {
      throw error;
    }
  }

  static async savePromptTemplate(
    template: NewPromptTemplate,
  ): Promise<PromptTemplate> {
    const db = await this.getDatabase();

    try {
      const results = await db
        .insert(schema.promptTemplates)
        .values(template)
        .returning();

      const result = results[0];
      if (!result) {
        throw new Error('Failed to save prompt template');
      }

      return result;
    } catch (error) {
      throw error;
    }
  }

  static async updatePromptTemplate(
    id: number,
    updates: Partial<NewPromptTemplate>,
  ): Promise<void> {
    const db = await this.getDatabase();

    try {
      await db
        .update(schema.promptTemplates)
        .set(updates)
        .where(eq(schema.promptTemplates.id, id));
    } catch (error) {
      throw error;
    }
  }

  static async deletePromptTemplate(id: number): Promise<void> {
    const db = await this.getDatabase();

    try {
      await db
        .delete(schema.promptTemplates)
        .where(eq(schema.promptTemplates.id, id));
    } catch (error) {
      throw error;
    }
  }

  // Analytics and Usage Logging
  static async logUsage(usage: NewAIUsageLog): Promise<void> {
    const db = await this.getDatabase();

    try {
      await db.insert(schema.aiUsageLogs).values(usage);
    } catch (error) {
      throw error;
    }
  }

  static async getUsageStats(
    timeframe: 'day' | 'week' | 'month',
    providerId?: number,
  ): Promise<UsageStats> {
    const db = await this.getDatabase();

    try {
      // Calculate date range based on timeframe
      const now = new Date();
      const startDate = new Date();

      switch (timeframe) {
        case 'day':
          startDate.setDate(now.getDate() - 1);
          break;
        case 'week':
          startDate.setDate(now.getDate() - 7);
          break;
        case 'month':
          startDate.setMonth(now.getMonth() - 1);
          break;
        default:
          startDate.setDate(now.getDate() - 7); // Default to week
          break;
      }

      const startDateStr = startDate.toISOString();

      // Build base query conditions
      const conditions = [eq(schema.aiUsageLogs.createdAt, startDateStr)];
      if (providerId) {
        conditions.push(eq(schema.aiUsageLogs.providerId, providerId));
      }

      // This is a simplified implementation
      // In production, you'd want more sophisticated aggregation queries
      const logs = await db
        .select()
        .from(schema.aiUsageLogs)
        .where(and(...conditions));

      // Calculate statistics
      const totalRequests = logs.length;
      const totalTokens = logs.reduce(
        (acc, log) => acc + (log.tokensUsed || 0),
        0,
      );
      const totalCost = logs.reduce(
        (acc, log) => acc + (log.costEstimate || 0),
        0,
      );
      const successfulLogs = logs.filter((log) => log.status === 'success');
      const successRate =
        totalRequests > 0 ? successfulLogs.length / totalRequests : 0;
      const averageResponseTime =
        logs.reduce((acc, log) => acc + log.durationMs, 0) / totalRequests || 0;

      // Group by provider
      const byProvider: UsageStats['byProvider'] = {};
      const byOperation: UsageStats['byOperation'] = {};

      logs.forEach((log) => {
        if (log.providerId) {
          if (!byProvider[log.providerId]) {
            byProvider[log.providerId] = {
              requests: 0,
              tokens: 0,
              cost: 0,
              avgResponseTime: 0,
            };
          }
          byProvider[log.providerId].requests += 1;
          byProvider[log.providerId].tokens += log.tokensUsed || 0;
          byProvider[log.providerId].cost += log.costEstimate || 0;
          byProvider[log.providerId].avgResponseTime += log.durationMs;
        }

        if (!byOperation[log.operationType]) {
          byOperation[log.operationType] = {
            requests: 0,
            tokens: 0,
            avgResponseTime: 0,
          };
        }
        byOperation[log.operationType].requests += 1;
        byOperation[log.operationType].tokens += log.tokensUsed || 0;
        byOperation[log.operationType].avgResponseTime += log.durationMs;
      });

      // Calculate averages
      Object.values(byProvider).forEach((stats) => {
        if (stats.requests > 0) {
          stats.avgResponseTime /= stats.requests;
        }
      });

      Object.values(byOperation).forEach((stats) => {
        if (stats.requests > 0) {
          stats.avgResponseTime /= stats.requests;
        }
      });

      return {
        totalRequests,
        totalTokens,
        totalCost,
        averageResponseTime,
        successRate,
        byProvider,
        byOperation,
      };
    } catch (error) {
      throw error;
    }
  }

  // Utility methods for database management
  static async closeDatabase(): Promise<void> {
    try {
      if (this.sqlite) {
        this.sqlite.close();
        this.sqlite = null;
        this.db = null;
      }
    } catch (error) {
      // Ignore close errors
    }
  }

  // Factory reset support (following SettingsService pattern)
  static async resetDatabase(): Promise<void> {
    try {
      await this.closeDatabase();

      // Remove database file
      const fs = await import('fs-extra');
      if (await fs.pathExists(this.DB_PATH)) {
        await fs.remove(this.DB_PATH);
      }

      // Reinitialize
      this.factoryResetInProgress = false;
      await this.initializeDatabase();
    } catch (error) {
      throw error;
    }
  }

  static async beginFactoryReset(): Promise<void> {
    this.factoryResetInProgress = true;
    await this.closeDatabase();
  }

  static cancelFactoryReset(): void {
    this.factoryResetInProgress = false;
  }

  // Database Information Methods
  static async getDatabaseInfo(): Promise<MainDatabaseInfo> {
    try {
      const db = await this.getDatabase();
      const fs = await import('fs-extra');

      // Get file stats
      const stats = await fs.stat(this.DB_PATH);
      const sizeInBytes = stats.size;
      const sizeFormatted = this.formatFileSize(sizeInBytes);

      // Get SQLite version using raw connection
      const sqliteVersionResult = this.sqlite
        ?.prepare('SELECT sqlite_version() as version')
        .get() as { version: string };
      const sqliteVersion = sqliteVersionResult?.version || 'Unknown';

      // Get table counts
      const [
        conversationsResult,
        messagesResult,
        providersResult,
        templatesResult,
      ] = await Promise.all([
        db.select({ count: count() }).from(schema.chatConversations),
        db.select({ count: count() }).from(schema.chatMessages),
        db.select({ count: count() }).from(schema.aiProviders),
        db.select({ count: count() }).from(schema.promptTemplates),
      ]);

      return {
        path: this.DB_PATH,
        size: sizeFormatted,
        sqliteVersion,
        status: this.db ? 'connected' : 'disconnected',
        tablesCount: 8, // Updated count: ai_providers, chat_conversations, chat_messages, context_items, session_metadata, tool_calls, prompt_templates, ai_usage_logs
        conversationsCount: conversationsResult[0]?.count || 0,
        messagesCount: messagesResult[0]?.count || 0,
        providersCount: providersResult[0]?.count || 0,
        templatesCount: templatesResult[0]?.count || 0,
        createdAt: stats.birthtime.toISOString(),
        lastModified: stats.mtime.toISOString(),
      };
    } catch (error) {
      return {
        path: this.DB_PATH,
        size: 'Unknown',
        sqliteVersion: 'Unknown',
        status: 'error',
        tablesCount: 0,
        conversationsCount: 0,
        messagesCount: 0,
        providersCount: 0,
        templatesCount: 0,
        createdAt: new Date().toISOString(),
        lastModified: new Date().toISOString(),
      };
    }
  }

  // Continue.dev Enhanced Methods

  // Context Items Management
  static async addContextItems(
    messageId: number,
    contextItems: Omit<NewContextItem, 'messageId'>[],
  ): Promise<ContextItem[]> {
    const db = await this.getDatabase();

    try {
      const itemsToInsert = contextItems.map((item) => {
        // Context providers use their own string identifiers. Never persist
        // those into the auto-increment SQLite primary key.
        const contextItem = { ...item };
        delete contextItem.id;
        return {
          ...contextItem,
          messageId,
        };
      });

      const results = await db
        .insert(schema.contextItems)
        .values(itemsToInsert)
        .returning();

      return results;
    } catch (error) {
      throw error;
    }
  }

  static async getContextItems(messageId: number): Promise<ContextItem[]> {
    const db = await this.getDatabase();

    try {
      return await db
        .select()
        .from(schema.contextItems)
        .where(eq(schema.contextItems.messageId, messageId));
    } catch (error) {
      throw error;
    }
  }

  /**
   * The context items of one type that the messages of a conversation
   * still have, oldest first (the text attachments of a chat).
   */
  static async getConversationContextItems(
    conversationId: number,
    type: string,
  ): Promise<ContextItem[]> {
    const db = await this.getDatabase();
    const rows = await db
      .select({ item: schema.contextItems })
      .from(schema.contextItems)
      .innerJoin(
        schema.chatMessages,
        eq(schema.contextItems.messageId, schema.chatMessages.id),
      )
      .where(
        and(
          eq(schema.chatMessages.conversationId, conversationId),
          eq(schema.contextItems.type, type),
        ),
      )
      .orderBy(schema.contextItems.id);
    return rows.map((row: { item: ContextItem }) => row.item);
  }

  /**
   * The finished calls of one tool in a conversation, oldest first (which
   * toolsets a chat switched on).
   */
  static async getConversationToolCalls(
    conversationId: number,
    toolName: string,
  ): Promise<ToolCall[]> {
    const db = await this.getDatabase();
    const rows = await db
      .select({ call: schema.toolCalls })
      .from(schema.toolCalls)
      .innerJoin(
        schema.chatMessages,
        eq(schema.toolCalls.messageId, schema.chatMessages.id),
      )
      .where(
        and(
          eq(schema.chatMessages.conversationId, conversationId),
          eq(schema.toolCalls.toolName, toolName),
          eq(schema.toolCalls.status, 'completed'),
        ),
      )
      .orderBy(schema.toolCalls.id);
    return rows.map((row: { call: ToolCall }) => row.call);
  }

  // Enhanced Message Methods with Context
  static async addMessageWithContext(
    conversationId: number,
    message: Omit<NewChatMessage, 'conversationId'>,
    contextItems?: Omit<NewContextItem, 'messageId'>[],
    toolCalls?: Omit<NewToolCall, 'messageId'>[],
  ): Promise<ChatMessageWithContext> {
    const db = await this.getDatabase();

    try {
      // Insert message
      const messageResults = await db
        .insert(schema.chatMessages)
        .values({
          ...message,
          conversationId,
        })
        .returning();

      const [newMessage] = Array.isArray(messageResults)
        ? messageResults
        : [messageResults];
      if (!newMessage) {
        throw new Error('Failed to insert message');
      }

      // Insert context items if provided
      let contextItemsResult: ContextItem[] = [];
      if (contextItems && contextItems.length > 0) {
        contextItemsResult = await this.addContextItems(
          newMessage.id,
          contextItems,
        );
      }

      // Insert tool calls if provided
      let toolCallsResult: ToolCall[] = [];
      if (toolCalls && toolCalls.length > 0) {
        toolCallsResult = await this.addToolCalls(newMessage.id, toolCalls);
      }

      // Update conversation's updatedAt timestamp
      await db
        .update(schema.chatConversations)
        .set({ updatedAt: new Date().toISOString() })
        .where(eq(schema.chatConversations.id, conversationId));

      return {
        ...newMessage,
        contextItems: contextItemsResult,
        toolCalls: toolCallsResult,
        imageAttachments: [],
      };
    } catch (error) {
      throw error;
    }
  }

  static async createChatImageAttachment(
    attachment: NewChatImageAttachment,
  ): Promise<ChatImageAttachment> {
    const db = await this.getDatabase();
    const rows = await db
      .insert(schema.chatImageAttachments)
      .values(attachment)
      .returning();
    if (!rows[0]) throw new Error('Failed to stage image attachment');
    return rows[0];
  }

  static async bindChatImageAttachments(
    conversationId: number,
    messageId: number,
    attachmentIds: string[],
  ): Promise<ChatImageAttachment[]> {
    if (attachmentIds.length === 0) return [];
    const db = await this.getDatabase();
    const attachments = await db
      .select()
      .from(schema.chatImageAttachments)
      .where(
        and(
          eq(schema.chatImageAttachments.conversationId, conversationId),
          isNull(schema.chatImageAttachments.messageId),
          inArray(schema.chatImageAttachments.id, attachmentIds),
        ),
      );
    if (attachments.length !== attachmentIds.length) {
      throw new Error('One or more image attachments are unavailable.');
    }
    await db
      .update(schema.chatImageAttachments)
      .set({ messageId })
      .where(
        and(
          eq(schema.chatImageAttachments.conversationId, conversationId),
          isNull(schema.chatImageAttachments.messageId),
          inArray(schema.chatImageAttachments.id, attachmentIds),
        ),
      );
    return attachments.map((attachment) => ({ ...attachment, messageId }));
  }

  static async getStagedChatImageAttachments(
    conversationId: number,
    attachmentIds: string[],
  ): Promise<ChatImageAttachment[]> {
    if (attachmentIds.length === 0) return [];
    const db = await this.getDatabase();
    return db
      .select()
      .from(schema.chatImageAttachments)
      .where(
        and(
          eq(schema.chatImageAttachments.conversationId, conversationId),
          isNull(schema.chatImageAttachments.messageId),
          inArray(schema.chatImageAttachments.id, attachmentIds),
        ),
      );
  }

  static async getChatImageAttachments(
    messageId: number,
  ): Promise<ChatImageAttachment[]> {
    const db = await this.getDatabase();
    return db
      .select()
      .from(schema.chatImageAttachments)
      .where(eq(schema.chatImageAttachments.messageId, messageId));
  }

  static async getChatImageAttachmentById(
    id: string,
  ): Promise<(ChatImageAttachment & { storageKey: string }) | null> {
    const db = await this.getDatabase();
    const rows = await db
      .select()
      .from(schema.chatImageAttachments)
      .where(eq(schema.chatImageAttachments.id, id))
      .limit(1);
    return (rows[0] as ChatImageAttachment & { storageKey: string }) ?? null;
  }

  static async releaseStagedChatImageAttachments(
    conversationId: number,
    attachmentIds: string[],
  ): Promise<string[]> {
    if (attachmentIds.length === 0) return [];
    const db = await this.getDatabase();
    const attachments = await db
      .select({
        id: schema.chatImageAttachments.id,
        storageKey: schema.chatImageAttachments.storageKey,
      })
      .from(schema.chatImageAttachments)
      .where(
        and(
          eq(schema.chatImageAttachments.conversationId, conversationId),
          isNull(schema.chatImageAttachments.messageId),
          inArray(schema.chatImageAttachments.id, attachmentIds),
        ),
      );

    if (attachments.length > 0) {
      await db.delete(schema.chatImageAttachments).where(
        and(
          eq(schema.chatImageAttachments.conversationId, conversationId),
          isNull(schema.chatImageAttachments.messageId),
          inArray(
            schema.chatImageAttachments.id,
            attachments.map((attachment) => attachment.id),
          ),
        ),
      );
    }

    return attachments.map((attachment) => attachment.storageKey);
  }

  static async getChatImageStorageKeysForConversation(
    conversationId: number,
  ): Promise<string[]> {
    const db = await this.getDatabase();
    const attachments = await db
      .select({ storageKey: schema.chatImageAttachments.storageKey })
      .from(schema.chatImageAttachments)
      .where(eq(schema.chatImageAttachments.conversationId, conversationId));

    return attachments.map((attachment) => attachment.storageKey);
  }

  static async getMessageWithContext(
    messageId: number,
  ): Promise<ChatMessageWithContext | null> {
    const db = await this.getDatabase();

    try {
      const message = await db
        .select()
        .from(schema.chatMessages)
        .where(eq(schema.chatMessages.id, messageId));

      if (!message[0]) {
        return null;
      }

      const [contextItems, toolCalls, imageAttachments] = await Promise.all([
        this.getContextItems(messageId),
        this.getToolCalls(messageId),
        this.getChatImageAttachments(messageId),
      ]);

      return {
        ...message[0],
        contextItems,
        toolCalls,
        imageAttachments,
      };
    } catch (error) {
      throw error;
    }
  }

  // New method: Get messages with context items
  static async getMessagesWithContext(
    conversationId: number,
    limit?: number,
    offset?: number,
  ): Promise<ChatMessageWithContext[]> {
    try {
      // First get the messages using the existing method
      const messages = await this.getMessages(conversationId, limit, offset);

      // Then get context items and tool calls for each message
      const messagesWithContext = await Promise.all(
        messages.map(async (message) => {
          const [contextItems, toolCalls, imageAttachments] = await Promise.all(
            [
              this.getContextItems(message.id),
              this.getToolCalls(message.id),
              this.getChatImageAttachments(message.id),
            ],
          );

          return {
            ...message,
            contextItems,
            toolCalls,
            imageAttachments,
          };
        }),
      );

      return messagesWithContext;
    } catch (error) {
      throw error;
    }
  }

  // Tool Calls Management
  static async addToolCalls(
    messageId: number,
    toolCalls: Omit<NewToolCall, 'messageId'>[],
  ): Promise<ToolCall[]> {
    const db = await this.getDatabase();

    try {
      const callsToInsert = toolCalls.map((call) => ({
        ...call,
        messageId,
      }));

      const results = await db
        .insert(schema.toolCalls)
        .values(callsToInsert)
        .returning();

      return results;
    } catch (error) {
      throw error;
    }
  }

  static async getToolCalls(messageId: number): Promise<ToolCall[]> {
    const db = await this.getDatabase();

    try {
      return await db
        .select()
        .from(schema.toolCalls)
        .where(eq(schema.toolCalls.messageId, messageId));
    } catch (error) {
      throw error;
    }
  }

  static async updateToolCall(
    id: number,
    updates: Partial<Omit<NewToolCall, 'messageId'>>,
  ): Promise<void> {
    const db = await this.getDatabase();

    try {
      await db
        .update(schema.toolCalls)
        .set(updates)
        .where(eq(schema.toolCalls.id, id));
    } catch (error) {
      throw error;
    }
  }

  // Session Metadata Management
  static async setSessionMetadata(
    conversationId: number,
    key: string,
    value: string,
  ): Promise<void> {
    const db = await this.getDatabase();

    try {
      await db
        .insert(schema.sessionMetadata)
        .values({
          conversationId,
          key,
          value,
          updatedAt: new Date().toISOString(),
        })
        .onConflictDoUpdate({
          target: [
            schema.sessionMetadata.conversationId,
            schema.sessionMetadata.key,
          ],
          set: {
            value,
            updatedAt: new Date().toISOString(),
          },
        });
    } catch (error) {
      throw error;
    }
  }

  static async getSessionMetadata(
    conversationId: number,
    key?: string,
  ): Promise<SessionMetadata[]> {
    const db = await this.getDatabase();

    try {
      if (key) {
        return await db
          .select()
          .from(schema.sessionMetadata)
          .where(
            and(
              eq(schema.sessionMetadata.conversationId, conversationId),
              eq(schema.sessionMetadata.key, key),
            ),
          );
      }

      return await db
        .select()
        .from(schema.sessionMetadata)
        .where(eq(schema.sessionMetadata.conversationId, conversationId));
    } catch (error) {
      throw error;
    }
  }

  static async deleteSessionMetadata(
    conversationId: number,
    key?: string,
  ): Promise<void> {
    const db = await this.getDatabase();

    try {
      if (key) {
        await db
          .delete(schema.sessionMetadata)
          .where(
            and(
              eq(schema.sessionMetadata.conversationId, conversationId),
              eq(schema.sessionMetadata.key, key),
            ),
          );
      } else {
        await db
          .delete(schema.sessionMetadata)
          .where(eq(schema.sessionMetadata.conversationId, conversationId));
      }
    } catch (error) {
      throw error;
    }
  }

  // Enhanced Conversation Methods
  static async getConversationWithContext(
    id: number,
  ): Promise<ChatConversationWithMessages | null> {
    const db = await this.getDatabase();

    try {
      const conversation = await db
        .select()
        .from(schema.chatConversations)
        .where(eq(schema.chatConversations.id, id));

      if (!conversation[0]) {
        return null;
      }

      // Get messages with their context items and tool calls
      const messages: ChatMessage[] = await db
        .select()
        .from(schema.chatMessages)
        .where(eq(schema.chatMessages.conversationId, id))
        .orderBy(schema.chatMessages.createdAt);

      // Get session metadata
      const sessionMetadata = await this.getSessionMetadata(id);

      return {
        ...conversation[0],
        messages,
        messageCount: messages.length,
        lastMessageAt: messages[messages.length - 1]?.createdAt || undefined,
        sessionMetadata,
      };
    } catch (error) {
      throw error;
    }
  }

  // Streaming Message Support
  static async updateMessageStreaming(
    messageId: number,
    isStreaming: boolean,
    content?: string,
  ): Promise<void> {
    const db = await this.getDatabase();

    try {
      const updates: Partial<NewChatMessage> = {
        isStreaming,
        updatedAt: new Date().toISOString(),
      };

      if (content !== undefined) {
        updates.content = content;
      }

      await db
        .update(schema.chatMessages)
        .set(updates)
        .where(eq(schema.chatMessages.id, messageId));
    } catch (error) {
      throw error;
    }
  }

  // Message Regeneration Support
  static async createMessageVariant(
    originalMessageId: number,
    newContent: string,
    metadata?: any,
  ): Promise<ChatMessage> {
    const db = await this.getDatabase();

    try {
      // Get original message
      const originalMessage = await db
        .select()
        .from(schema.chatMessages)
        .where(eq(schema.chatMessages.id, originalMessageId));

      if (!originalMessage[0]) {
        throw new Error('Original message not found');
      }

      // Create new message as variant
      const messageResults = await db
        .insert(schema.chatMessages)
        .values({
          conversationId: originalMessage[0].conversationId,
          role: originalMessage[0].role,
          content: newContent,
          metadata: metadata || originalMessage[0].metadata,
          parentMessageId: originalMessageId,
        })
        .returning();

      const [newMessage] = Array.isArray(messageResults)
        ? messageResults
        : [messageResults];
      if (!newMessage) {
        throw new Error('Failed to create message variant');
      }

      return newMessage;
    } catch (error) {
      throw error;
    }
  }

  // Analytics Pages Management
  static async getAllAnalyticsPages(): Promise<AnalyticsPage[]> {
    const db = await this.getDatabase();
    try {
      const results = await db
        .select()
        .from(schema.analyticsPages)
        .orderBy(desc(schema.analyticsPages.updatedAt));
      return results as AnalyticsPage[];
    } catch (error) {
      throw error;
    }
  }

  static async getAnalyticsPages(
    connectionId: string,
  ): Promise<AnalyticsPage[]> {
    const db = await this.getDatabase();
    try {
      const results = await db
        .select()
        .from(schema.analyticsPages)
        .where(eq(schema.analyticsPages.connectionId, connectionId))
        .orderBy(desc(schema.analyticsPages.updatedAt));
      return results as AnalyticsPage[];
    } catch (error) {
      throw error;
    }
  }

  static async getAnalyticsPage(
    connectionId: string,
    pageId: string,
  ): Promise<AnalyticsPage> {
    const db = await this.getDatabase();
    try {
      const results = await db
        .select()
        .from(schema.analyticsPages)
        .where(
          and(
            eq(schema.analyticsPages.connectionId, connectionId),
            eq(schema.analyticsPages.id, pageId),
          ),
        );
      if (!results[0]) {
        throw new Error(`Analytics page not found: ${pageId}`);
      }
      return results[0] as AnalyticsPage;
    } catch (error) {
      throw error;
    }
  }

  static async importAnalyticsPage(
    data: AnalyticsPage,
  ): Promise<AnalyticsPage> {
    const db = await this.getDatabase();
    try {
      const results = await db
        .insert(schema.analyticsPages)
        .values({
          ...data,
        })
        .returning();

      const [result] = Array.isArray(results) ? results : [results];
      if (!result) {
        throw new Error('Failed to import analytics page');
      }

      return result as AnalyticsPage;
    } catch (error) {
      throw error;
    }
  }

  static async createAnalyticsPage(
    connectionId: string,
    data: NewAnalyticsPage,
  ): Promise<AnalyticsPage> {
    const db = await this.getDatabase();
    try {
      const newPageData = {
        id: crypto.randomUUID(),
        connectionId,
        title: data.title,
        routePath: data.routePath,
        markdownContent: data.markdownContent,
      };

      const results = await db
        .insert(schema.analyticsPages)
        .values(newPageData)
        .returning();

      const [result] = Array.isArray(results) ? results : [results];
      if (!result) {
        throw new Error('Failed to create analytics page');
      }

      return result as AnalyticsPage;
    } catch (error: any) {
      if (
        error.message?.includes('UNIQUE constraint failed') ||
        error.code === 'SQLITE_CONSTRAINT_UNIQUE'
      ) {
        throw new Error(`Route path already exists: ${data.routePath}`);
      }
      throw error;
    }
  }

  static async updateAnalyticsPage(
    connectionId: string,
    pageId: string,
    updates: UpdateAnalyticsPage,
  ): Promise<AnalyticsPage> {
    const db = await this.getDatabase();
    try {
      const results = await db
        .update(schema.analyticsPages)
        .set({
          ...updates,
          updatedAt: new Date().toISOString(),
        })
        .where(
          and(
            eq(schema.analyticsPages.connectionId, connectionId),
            eq(schema.analyticsPages.id, pageId),
          ),
        )
        .returning();

      const [result] = Array.isArray(results) ? results : [results];
      if (!result) {
        throw new Error(`Analytics page not found: ${pageId}`);
      }

      return result as AnalyticsPage;
    } catch (error: any) {
      if (
        error.message?.includes('UNIQUE constraint failed') ||
        error.code === 'SQLITE_CONSTRAINT_UNIQUE'
      ) {
        throw new Error(`Route path already exists: ${updates.routePath}`);
      }
      throw error;
    }
  }

  static async deleteAnalyticsPage(
    connectionId: string,
    pageId: string,
  ): Promise<void> {
    const db = await this.getDatabase();
    try {
      // Check if exists first to match existing error behavior
      await this.getAnalyticsPage(connectionId, pageId);

      await db
        .delete(schema.analyticsPages)
        .where(
          and(
            eq(schema.analyticsPages.connectionId, connectionId),
            eq(schema.analyticsPages.id, pageId),
          ),
        );
    } catch (error) {
      throw error;
    }
  }

  // ─── Static Site State ──────────────────────────────────────────────────

  static async getStaticSiteState(connectionId: string): Promise<{
    connectionId: string;
    lastBuildPath: string;
    lastBuildAt: string;
    lastBuildPageCount: number;
    lastBuildQueryCount: number;
  } | null> {
    if (!this.sqlite) await this.initializeDatabase();
    try {
      const stmt = this.sqlite!.prepare(
        'SELECT connection_id, last_build_path, last_build_at, last_build_page_count, last_build_query_count FROM analytics_static_site_state WHERE connection_id = ?',
      );
      const row = stmt.get(connectionId) as any;
      if (!row) return null;
      return {
        connectionId: row.connection_id,
        lastBuildPath: row.last_build_path,
        lastBuildAt: row.last_build_at,
        lastBuildPageCount: row.last_build_page_count,
        lastBuildQueryCount: row.last_build_query_count,
      };
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[MAIN DATABASE] getStaticSiteState error:', error);
      return null;
    }
  }

  static async upsertStaticSiteState(state: {
    connectionId: string;
    lastBuildPath: string;
    lastBuildAt: string;
    lastBuildPageCount: number;
    lastBuildQueryCount: number;
  }): Promise<void> {
    if (!this.sqlite) await this.initializeDatabase();
    try {
      const stmt = this.sqlite!.prepare(`
        INSERT INTO analytics_static_site_state
          (connection_id, last_build_path, last_build_at, last_build_page_count, last_build_query_count)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(connection_id) DO UPDATE SET
          last_build_path = excluded.last_build_path,
          last_build_at = excluded.last_build_at,
          last_build_page_count = excluded.last_build_page_count,
          last_build_query_count = excluded.last_build_query_count
      `);
      stmt.run(
        state.connectionId,
        state.lastBuildPath,
        state.lastBuildAt,
        state.lastBuildPageCount,
        state.lastBuildQueryCount,
      );
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[MAIN DATABASE] upsertStaticSiteState error:', error);
      throw error;
    }
  }

  static async deleteStaticSiteState(connectionId: string): Promise<void> {
    if (!this.sqlite) await this.initializeDatabase();
    try {
      this.sqlite!.prepare(
        'DELETE FROM analytics_static_site_state WHERE connection_id = ?',
      ).run(connectionId);
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[MAIN DATABASE] deleteStaticSiteState error:', error);
      throw error;
    }
  }

  /**
   * The Rosetta Cloud site a connection's analytics site was published to.
   * Kept apart from the build state, which goes with the local build.
   */
  static async getPublishedSiteId(
    connectionId: string,
  ): Promise<string | null> {
    if (!this.sqlite) await this.initializeDatabase();
    const row = this.sqlite!.prepare(
      'SELECT site_id FROM analytics_published_sites WHERE connection_id = ?',
    ).get(connectionId) as { site_id: string } | undefined;
    return row?.site_id ?? null;
  }

  static async setPublishedSiteId(
    connectionId: string,
    siteId: string,
  ): Promise<void> {
    if (!this.sqlite) await this.initializeDatabase();
    this.sqlite!.prepare(
      `INSERT INTO analytics_published_sites (connection_id, site_id)
       VALUES (?, ?)
       ON CONFLICT(connection_id) DO UPDATE SET site_id = excluded.site_id`,
    ).run(connectionId, siteId);
  }

  private static formatFileSize(bytes: number): string {
    if (bytes === 0) return '0 Bytes';
    const k = 1024;
    const sizes = ['Bytes', 'KB', 'MB', 'GB'];
    const i = Math.floor(Math.log(bytes) / Math.log(k));
    return `${parseFloat((bytes / k ** i).toFixed(2))} ${sizes[i]}`;
  }
}

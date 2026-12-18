/* eslint-disable no-console */
import fs from 'fs-extra';
import path from 'path';
import { IpcMainInvokeEvent, app, BrowserWindow } from 'electron';
import { generateText, type ModelMessage } from 'ai';
import { buildBaseAgentConfig } from './ai/agents/baseAgentConfig';
import { createProjectAgent } from './ai/agents/projectAgent';
import { createStudioAgent } from './ai/agents/studioAgent';
import {
  getScreenAgent,
  getScreenAgentOptions,
} from './ai/agents/screenAgents';
import { EnrichedConnectionMeta } from './ai/agents/agentTypes';
import ConnectorsService from './connectors.service';
import { getVercelModel } from './ai/agentAdapter';
import { buildMCPToolset } from './ai/mcp/mcpToolAdapter';
import { listAvailableSkills } from './ai/skills/availableSkills';
import { buildSkillsPrompt } from './ai/skills/skillsPrompt';
import { listProjectAgentProfileTools } from './ai/agents/projectAgentProfiles';
import { listAiToolsets } from './ai/agents/aiToolsets';
import { filesystemTools } from './ai/tools/filesystem.tools';
import { TerminalConfirmGate } from './ai/tools/terminalConfirmGate';
import {
  estimateTokens,
  estimateContextItemsTokens,
  estimateMessagesTokens,
  getContextWindow,
} from './ai/tokenEstimator';
import MainDatabaseService from './mainDatabase.service';
import ProjectsService from './projects.service';
import { DEFAULT_PROJECT_TYPE, projectTypeOf } from '../../shared/projectTypes';
import SelectedFileContextProvider from './selectedFileContextProvider.service';
import { buildSessionContextBlock } from './ai/sessionContext.service';
import type {
  NewContextItem,
  ChatMessage,
  ChatImageAttachment,
} from '../schemas/mainDatabase.schema';
import type { AISettingsConfig, Project } from '../../types/backend';
import type {
  ChatStreamChunkPayload,
  AgentContextUsagePayload,
  AgentContextCompactedPayload,
} from '../../types/agentEvents';
import {
  STUDIO_CHAT_SCOPE,
  getUserMessageLimitError,
} from '../../types/agentEvents';
import { toError } from '../utils/errorSerializer';
import {
  getToolResultError,
  isToolResultFailure,
} from '../../shared/toolResult';
import SecondBrainService from './ai/secondBrain/secondBrain.service';
import SecondBrainRuntimeService from './ai/secondBrain/secondBrainRuntime.service';
import { createSecondBrainTools } from './ai/tools/studio/secondBrain.tools';
import { readProjectAgentContext } from './ai/projectAgentContext';
import {
  buildProjectToolsetContexts,
  listProjectToolsets,
  projectToolsetReadOnlyNames,
  projectToolsetToolNames,
} from './ai/agents/projectToolsets';
import { STUDIO_KEYSTORE_TOOL_NAMES } from './ai/tools/studio/keystore.tools';
import ChatImageAttachmentService from './ai/chatImageAttachment.service';
import {
  MAX_CHAT_IMAGES_PER_MESSAGE,
  attachmentTextForModel,
  isChatTextAttachment,
} from '../../types/chatAttachments';

// ─── AI Settings ─────────────────────────────────────────────────────────────

export const AI_SETTINGS_DEFAULTS: AISettingsConfig = {
  chat: {
    streamResponses: true,
    autoIncludeFileContext: true,
    showTokenCount: false,
    autoScrollToLatest: true,
  },
  // Only what the user switched off is kept (`name: false`); every other
  // tool is on. The list itself comes from the registries (`listTools`).
  tools: {},
  configuration: {
    allowAIInBackground: true,
    autoExecution: 'allowlist',
    autoContinue: true,
    autoGenerateMemories: true,
  },
  advanced: { maxWorkspaceFileCount: 5000 },
  secondBrain: {
    enabled: false,
    initialized: false,
    maxPromptChars: 6000,
    maxPageBytes: 64 * 1024,
    maxTotalBytes: 10 * 1024 * 1024,
    includeGlobalPages: true,
    inlineSelfLearning: true,
  },
};

const clampInteger = (
  value: unknown,
  fallback: number,
  minimum: number,
  maximum: number,
): number => {
  if (typeof value !== 'number' || !Number.isFinite(value)) return fallback;
  return Math.min(maximum, Math.max(minimum, Math.trunc(value)));
};

export const normalizeAISettings = (raw: unknown): AISettingsConfig => {
  const input =
    raw && typeof raw === 'object'
      ? (raw as Partial<AISettingsConfig>)
      : ({} as Partial<AISettingsConfig>);
  const secondBrain =
    input.secondBrain && typeof input.secondBrain === 'object'
      ? input.secondBrain
      : ({} as Partial<AISettingsConfig['secondBrain']>);
  const maxPageBytes = clampInteger(
    secondBrain.maxPageBytes,
    AI_SETTINGS_DEFAULTS.secondBrain.maxPageBytes,
    1024,
    1024 * 1024,
  );
  const maxTotalBytes = clampInteger(
    secondBrain.maxTotalBytes,
    AI_SETTINGS_DEFAULTS.secondBrain.maxTotalBytes,
    maxPageBytes,
    1024 * 1024 * 1024,
  );

  return {
    chat: { ...AI_SETTINGS_DEFAULTS.chat, ...input.chat },
    tools: { ...AI_SETTINGS_DEFAULTS.tools, ...input.tools },
    configuration: {
      ...AI_SETTINGS_DEFAULTS.configuration,
      ...input.configuration,
    },
    advanced: { ...AI_SETTINGS_DEFAULTS.advanced, ...input.advanced },
    secondBrain: {
      ...AI_SETTINGS_DEFAULTS.secondBrain,
      ...secondBrain,
      enabled:
        typeof secondBrain.enabled === 'boolean'
          ? secondBrain.enabled
          : AI_SETTINGS_DEFAULTS.secondBrain.enabled,
      initialized:
        typeof secondBrain.initialized === 'boolean'
          ? secondBrain.initialized
          : AI_SETTINGS_DEFAULTS.secondBrain.initialized,
      includeGlobalPages:
        typeof secondBrain.includeGlobalPages === 'boolean'
          ? secondBrain.includeGlobalPages
          : AI_SETTINGS_DEFAULTS.secondBrain.includeGlobalPages,
      inlineSelfLearning:
        typeof secondBrain.inlineSelfLearning === 'boolean'
          ? secondBrain.inlineSelfLearning
          : AI_SETTINGS_DEFAULTS.secondBrain.inlineSelfLearning,
      maxPromptChars: clampInteger(
        secondBrain.maxPromptChars,
        AI_SETTINGS_DEFAULTS.secondBrain.maxPromptChars,
        1000,
        50_000,
      ),
      maxPageBytes,
      maxTotalBytes,
    },
  };
};

const aiSettingsFilePath = () =>
  path.join(app.getPath('userData'), 'ai-settings.json');

export const loadAISettings = async (): Promise<AISettingsConfig> => {
  try {
    const fp = aiSettingsFilePath();
    if (!fs.existsSync(fp)) return normalizeAISettings(undefined);
    const raw = await fs.readJson(fp);
    return normalizeAISettings(raw);
  } catch (error) {
    console.error(error);
    return normalizeAISettings(undefined);
  }
};

export const saveAISettings = async (
  config: AISettingsConfig,
): Promise<void> => {
  try {
    await fs.writeJson(aiSettingsFilePath(), normalizeAISettings(config), {
      spaces: 2,
    });
  } catch (error) {
    console.error(error);
    throw error;
  }
};

export const getAISettingsFilePath = (): string => aiSettingsFilePath();

/** The key Autopilot of a conversation is saved under (`session_metadata`). */
const AUTOPILOT_METADATA_KEY = 'autopilot';

// Track active agent executions by conversationId
const activeAgents = new Map<number, AbortController>();
// What to do when Studio is factory reset: code that waits for an answer
// from a window (the notebook and Analytics bridges of the extensions) fails
// what it is waiting for.
const factoryResetListeners = new Set<(error: Error) => void>();

// Per-conversation agent context — replaces the static singleton to prevent
// race conditions when multiple conversations run concurrently (#4)
const agentContexts = new Map<
  number,
  {
    event: IpcMainInvokeEvent;
    conversationId: number;
    /** The scope of the chat: `project`, or the one of a screen. */
    scope: string;
    connectionId?: string;
    notebookId?: string;
    pageId?: string;
    projectPath?: string;
  }
>();

// ─── Tool Categorization ─────────────────────────────────────────────────────

// Studio's own tools. Those of a project type (dbt) come with its profile,
// and those of extensions with their toolsets; each says which only read.
const TOOL_CATEGORIES = {
  analysis: ['listDirectory', 'readFile', 'pathExists'],
  action: ['writeFile', 'studio_keystore_register_placeholder'],
};

export function getToolsForMode(
  mode: 'chat' | 'agent',
  aiSettings: AISettingsConfig,
) {
  const profileTools = listProjectAgentProfileTools();
  const allTools = {
    // The tools of the project types (the dbt tools of dbt projects)
    ...Object.fromEntries(profileTools.map((info) => [info.name, true])),
    ...filesystemTools,
    // The tools extensions gave the project agent (pipelines, dbt Charts)
    ...Object.fromEntries(
      projectToolsetToolNames().map((name) => [name, true]),
    ),
    ...STUDIO_KEYSTORE_TOOL_NAMES,
  };

  if (mode === 'chat') {
    const contributedAnalysisTools = [
      ...profileTools.filter((info) => info.readOnly).map((info) => info.name),
      ...projectToolsetReadOnlyNames(),
    ];
    // Chat Mode: only analysis tools
    return Object.fromEntries(
      Object.entries(allTools).filter(
        ([name]) =>
          (TOOL_CATEGORIES.analysis.includes(name) ||
            contributedAnalysisTools.includes(name)) &&
          aiSettings.tools[name] !== false,
      ),
    );
  }

  // Agent Mode: all enabled tools
  return Object.fromEntries(
    Object.entries(allTools).filter(
      ([name]) => aiSettings.tools[name] !== false,
    ),
  );
}

/**
 * Request payload for agent execution
 */
export interface AgentRunRequest {
  conversationId: number;
  content: string;
  imageAttachmentIds?: string[];
  contextItems?: Omit<NewContextItem, 'messageId'>[];
  requestedModel?: string;
  /**
   * The saved AI provider the conversation chose for itself (the model
   * picker of the AI workspace). Without it the active provider is used.
   */
  providerId?: number;
  /** The effort level the conversation chose for its model. */
  effort?: string;
  projectPath?: string;
  toolMode?: 'chat' | 'agent';
  scope?: import('../../types/agentEvents').AgentScope;
  connectionId?: string;
  notebookId?: string;
  pageId?: string; // Analytics: currently open page ID
  includeProjectAiContext?: boolean;
}

export type AgentContextOverheadRequest = Omit<
  AgentRunRequest,
  'content' | 'contextItems'
>;

export interface AgentContextOverhead {
  skills: number;
  mcpTools: number;
  secondBrain: number;
  contextWindow: number;
}

/**
 * Tool information
 */
export interface AgentTool {
  name: string;
  description: string;
  /** Where it is from: `files`, `project`, or the id of a toolset. */
  category: string;
  /** A tool that only reads; those are the ones Ask mode offers. */
  readOnly: boolean;
}

/** Studio's own file tools, as Settings > AI lists them. */
const STUDIO_FILE_TOOLS = [
  {
    name: 'listDirectory',
    description:
      'List files and directories in the project (recursive optional)',
    readOnly: true,
  },
  {
    name: 'readFile',
    description: 'Read the contents of any text file within the project',
    readOnly: true,
  },
  {
    name: 'writeFile',
    description: 'Write content to any text file — creates or overwrites',
    readOnly: false,
  },
  {
    name: 'pathExists',
    description: 'Check if a file or directory exists at a given path',
    readOnly: true,
  },
];

/**
 * Context usage breakdown emitted to the UI before each agent turn
 */
export interface ContextUsageBreakdown {
  conversation: number;
  userFiles: number;
  skills: number;
  mcpTools: number;
  secondBrain: number;
  total: number;
  contextWindow: number;
  percentUsed: number;
}

export const sanitizeWikiToolCallForPersistence = (
  toolName: string,
  input: unknown,
  output: unknown,
): { input: unknown; output: unknown } => {
  if (!toolName.startsWith('wiki_')) return { input, output };

  let persistedInput = input;
  if (
    toolName === 'wiki_update' &&
    input &&
    typeof input === 'object' &&
    'operation' in input
  ) {
    const typedInput = input as Record<string, any>;
    const operation = typedInput.operation as Record<string, any> | undefined;
    persistedInput = {
      ...typedInput,
      operation: operation
        ? {
            type: operation.type,
            headingChars:
              typeof operation.heading === 'string'
                ? operation.heading.length
                : 0,
            headingOmitted: typeof operation.heading === 'string',
            searchQueryChars:
              typeof operation.searchQuery === 'string'
                ? operation.searchQuery.length
                : 0,
            searchQueryOmitted: typeof operation.searchQuery === 'string',
            contentChars:
              typeof operation.content === 'string'
                ? operation.content.length
                : 0,
            contentOmitted: true,
          }
        : undefined,
      sourceRefsCount: Array.isArray(typedInput.sourceRefs)
        ? typedInput.sourceRefs.length
        : 0,
      sourceRefsOmitted: Array.isArray(typedInput.sourceRefs),
      rationaleChars:
        typeof typedInput.rationale === 'string'
          ? typedInput.rationale.length
          : 0,
      rationaleOmitted: typeof typedInput.rationale === 'string',
    };
    delete (persistedInput as Record<string, any>).sourceRefs;
    delete (persistedInput as Record<string, any>).rationale;
  } else if (
    toolName === 'wiki_archive' &&
    input &&
    typeof input === 'object'
  ) {
    const typedInput = input as Record<string, any>;
    persistedInput = {
      ...typedInput,
      rationaleChars:
        typeof typedInput.rationale === 'string'
          ? typedInput.rationale.length
          : 0,
      rationaleOmitted: typeof typedInput.rationale === 'string',
    };
    delete (persistedInput as Record<string, any>).rationale;
  }

  let persistedOutput = output;
  if (toolName === 'wiki_read' && output && typeof output === 'object') {
    const typedOutput = output as Record<string, any>;
    persistedOutput = {
      ok: typedOutput.ok,
      pageId: typedOutput.pageId,
      title: typedOutput.title,
      hash: typedOutput.hash,
      modifiedAt: typedOutput.modifiedAt,
      links: typedOutput.links,
      bodyChars:
        typeof typedOutput.body === 'string' ? typedOutput.body.length : 0,
      bodyOmitted: true,
      error: typedOutput.error,
    };
  }
  return { input: persistedInput, output: persistedOutput };
};

export const getToolFailureMessage = (value: unknown): string | undefined => {
  if (!value || typeof value !== 'object') return undefined;
  const result = value as Record<string, any>;
  if (result.ok !== false) return undefined;
  const { error } = result;
  if (typeof error === 'string') return error;
  if (error && typeof error.message === 'string') return error.message;
  return 'Tool returned an unsuccessful result.';
};

/** Tracks which conversations are actively compacting (prevent duplicate calls) */
const activeCompactions = new Set<number>();

/**
 * Converts ChatMessage[] into the CoreMessage format expected by the Vercel AI SDK.
 */
type ChatMessageWithImages = ChatMessage & {
  imageAttachments?: Array<ChatImageAttachment & { dataUrl: string | null }>;
  contextItems?: Array<{ type: string; name: string; content: string }>;
};

/**
 * What a user message says to the model: its text, then the files attached
 * to it as text (the start of each; `readAttachment` reads on).
 */
const userTextForModel = (message: ChatMessageWithImages): string => {
  const attached = (message.contextItems ?? []).filter(isChatTextAttachment);
  if (attached.length === 0) return message.content;
  return [message.content, ...attached.map(attachmentTextForModel)]
    .filter((part) => part.trim())
    .join('\n\n');
};

async function buildCoreMessages(
  messages: ChatMessageWithImages[],
): Promise<ModelMessage[]> {
  return Promise.all(
    messages
      .filter(
        (m) =>
          m.role === 'user' || m.role === 'assistant' || m.role === 'system',
      )
      .map(async (message): Promise<ModelMessage> => {
        const availableImages = message.imageAttachments?.filter(
          (attachment: ChatImageAttachment & { dataUrl: string | null }) =>
            ChatImageAttachmentService.isAvailable(attachment),
        );
        if (message.role !== 'user') {
          return {
            role: message.role as 'assistant' | 'system',
            content: message.content,
          } as ModelMessage;
        }
        const text = userTextForModel(message);
        if (!availableImages?.length) {
          return { role: 'user', content: text };
        }
        const images = await Promise.all(
          availableImages.map(async (attachment: ChatImageAttachment) => ({
            type: 'image' as const,
            image: await ChatImageAttachmentService.readForModel(attachment),
            mediaType: attachment.mediaType,
          })),
        );
        return {
          role: 'user',
          content: [
            ...(text.trim() ? [{ type: 'text' as const, text }] : []),
            ...images,
          ],
        };
      }),
  );
}

/**
 * Agent Service - handles all agent-related business logic
 */
class AgentService {
  /**
   * Returns the agent context for a specific conversation.
   * Tools call this instead of reading the old static singleton.
   */
  public static getAgentContext(conversationId: number) {
    return agentContexts.get(conversationId) ?? null;
  }

  /**
   * @deprecated Use getAgentContext(conversationId) instead.
   * Kept temporarily so existing tool code that reads currentAgentContext
   * still compiles. Will be removed once tools are updated.
   */
  public static get currentAgentContext() {
    // Return the most recently registered context as a best-effort fallback
    const entries = [...agentContexts.values()];
    return entries.length > 0 ? entries[entries.length - 1] : null;
  }

  // ─── Context Compaction ──────────────────────────────────────────────────────

  private static truncateText(text: string, maxTokens: number): string {
    if (estimateTokens(text) <= maxTokens) {
      return text;
    }

    let left = 0;
    let right = text.length;
    let bestLength = 0;

    while (left <= right) {
      const mid = Math.floor((left + right) / 2);
      const substring = text.substring(0, mid);
      const tokenCount = estimateTokens(substring);

      if (tokenCount <= maxTokens) {
        bestLength = mid;
        left = mid + 1;
      } else {
        right = mid - 1;
      }
    }

    return text.substring(0, bestLength);
  }

  /**
   * Generates a concise LLM summary of older messages for compaction.
   * The returned text is hard-capped to maxTokens.
   */
  private static async generateSummary(
    messages: ChatMessage[],
    previousSummary: string | undefined,
    maxTokens: number,
    providerId?: number,
  ): Promise<string> {
    // The provider the conversation chose writes its summary too; without
    // a choice it is the active one, as before.
    const model = await getVercelModel(undefined, { providerId });
    const conversationText = messages
      .map((m) => `${m.role === 'user' ? 'User' : 'Assistant'}: ${m.content}`)
      .join('\n\n');

    const { text } = await generateText({
      model: model as any,
      prompt: `Summarize this dbt Studio conversation for an AI coding assistant.
Preserve exactly:
- Every file read, created, or modified (with full paths)
- Every dbt command run and its outcome (success/failure)
- Every error encountered and how it was resolved
- Current task state and what has been completed
- Any user decisions or preferences expressed
- Any code snippets still relevant to the current task

Be concise but complete. Use bullet points.
The summary must fit within approximately ${maxTokens} tokens.

${previousSummary ? `PREVIOUS SUMMARY TO INTEGRATE:\n${previousSummary}\n\n` : ''}NEW CONVERSATION TO SUMMARIZE:
${conversationText}

COMBINED SUMMARY:`,
    });
    return this.truncateText(text, maxTokens);
  }

  /**
   * Auto-compacts conversation history using percentage budgets:
   * - Trigger happens outside this method.
   * - Keep newest 20% tokens unchanged.
   * - Summarize older messages from scratch.
   * - Summary is capped to 10% of the summarized 50% block (5% of full window).
   */
  private static async autoCompact(
    conversationId: number,
    activeMessages: any[],
    latestSummary: any | null,
    event: IpcMainInvokeEvent,
    contextWindow: number,
    providerId?: number,
  ): Promise<ModelMessage[]> {
    const tailTokenBudget = Math.floor(contextWindow * 0.2);
    const summaryMaxTokens = Math.floor(contextWindow * 0.05);

    const systemSummaryMessage = latestSummary
      ? {
          role: 'system' as const,
          content: `## Earlier Conversation (summarized)\n\n${latestSummary.content}`,
        }
      : null;

    if (activeCompactions.has(conversationId)) {
      const core = await buildCoreMessages(activeMessages);
      return systemSummaryMessage ? [systemSummaryMessage, ...core] : core;
    }
    activeCompactions.add(conversationId);

    try {
      let usedTailTokens = 0;
      const tailMessages: ChatMessage[] = [];
      const olderMessages: ChatMessage[] = [];

      for (let i = activeMessages.length - 1; i >= 0; i -= 1) {
        const msg = activeMessages[i];
        // Calculate tokens accurately including tools if they were included
        const msgTokens = estimateMessagesTokens([msg]);
        const canFitTail =
          usedTailTokens + msgTokens <= tailTokenBudget ||
          tailMessages.length === 0;
        if (canFitTail) {
          tailMessages.push(msg);
          usedTailTokens += msgTokens;
        } else {
          olderMessages.unshift(msg);
        }
      }

      if (olderMessages.length === 0) {
        const core = await buildCoreMessages(activeMessages);
        return systemSummaryMessage ? [systemSummaryMessage, ...core] : core;
      }

      const summaryText = await this.generateSummary(
        olderMessages,
        latestSummary?.content,
        summaryMaxTokens,
        providerId,
      );

      const coversUpToMessageId = olderMessages[olderMessages.length - 1].id;

      await MainDatabaseService.saveCompactionSummary(
        conversationId,
        coversUpToMessageId,
        summaryText,
      );

      const compactedPayload: AgentContextCompactedPayload = {
        conversationId,
        messagesSummarized: olderMessages.length,
        coversUpToMessageId,
      };
      event.sender.send('agent:context-compacted', compactedPayload);

      return [
        {
          role: 'system',
          content: `## Earlier Conversation (summarized)\n\n${summaryText}`,
        },
        ...(await buildCoreMessages(tailMessages.reverse())),
      ];
    } finally {
      activeCompactions.delete(conversationId);
    }
  }

  /**
   * Builds turn messages with percentage-based compaction:
   * - Trigger at 70% total prompt usage.
   * - Keep 20% newest history tokens unchanged.
   * - Summarize the remaining history from scratch.
   */
  private static async buildTurnMessages(
    conversationId: number,
    newContent: string,
    contextItems: Omit<NewContextItem, 'messageId'>[] | undefined,
    modelId: string,
    event: IpcMainInvokeEvent,
    fixedOverheadTokens: {
      skills: number;
      mcpTools: number;
      secondBrain?: number;
    },
    modelProvider?: string,
    providerId?: number,
  ): Promise<{
    messages: ModelMessage[];
    breakdown: ContextUsageBreakdown;
  }> {
    const allMessages =
      await MainDatabaseService.getMessagesWithContext(conversationId);
    const latestSummary =
      await MainDatabaseService.getLatestCompactionSummary(conversationId);

    let activeMessages = allMessages;
    let systemSummaryMessage: {
      role: 'system';
      content: string;
    } | null = null;

    if (latestSummary && latestSummary.coversUpToMessageId) {
      activeMessages = allMessages.filter(
        (m) => m.id > latestSummary.coversUpToMessageId!,
      );
      systemSummaryMessage = {
        role: 'system',
        content: `## Earlier Conversation (summarized)\n\n${latestSummary.content}`,
      };
    }

    const coreHistory = await buildCoreMessages(activeMessages);
    const fullHistory = systemSummaryMessage
      ? [systemSummaryMessage, ...coreHistory]
      : coreHistory;
    const fullEnrichedHistory = systemSummaryMessage
      ? [systemSummaryMessage, ...activeMessages]
      : activeMessages;

    const contextWindow = getContextWindow(modelId, modelProvider);
    const compactThreshold = contextWindow * 0.7;
    const newMsgTokens = estimateTokens(newContent);
    const ctxItemTokens = estimateContextItemsTokens(contextItems);
    const historyTokens = estimateMessagesTokens(fullEnrichedHistory);

    const totalBeforeCompaction =
      historyTokens +
      newMsgTokens +
      ctxItemTokens +
      fixedOverheadTokens.skills +
      fixedOverheadTokens.mcpTools +
      (fixedOverheadTokens.secondBrain ?? 0);

    const breakdown: ContextUsageBreakdown = {
      conversation: historyTokens,
      userFiles: ctxItemTokens,
      skills: fixedOverheadTokens.skills,
      mcpTools: fixedOverheadTokens.mcpTools,
      secondBrain: fixedOverheadTokens.secondBrain ?? 0,
      total: totalBeforeCompaction,
      contextWindow,
      percentUsed: Math.min(100, (totalBeforeCompaction / contextWindow) * 100),
    };

    if (totalBeforeCompaction >= compactThreshold) {
      const compactedMessages = await this.autoCompact(
        conversationId,
        activeMessages,
        latestSummary,
        event,
        contextWindow,
        providerId,
      );
      const compactedHistoryTokens = estimateMessagesTokens(compactedMessages);
      const totalAfterCompaction =
        compactedHistoryTokens +
        newMsgTokens +
        ctxItemTokens +
        fixedOverheadTokens.skills +
        fixedOverheadTokens.mcpTools +
        (fixedOverheadTokens.secondBrain ?? 0);

      return {
        messages: compactedMessages,
        breakdown: {
          ...breakdown,
          conversation: compactedHistoryTokens,
          total: totalAfterCompaction,
          percentUsed: Math.min(
            100,
            (totalAfterCompaction / contextWindow) * 100,
          ),
        },
      };
    }

    return { messages: fullHistory as ModelMessage[], breakdown };
  }

  /**
   * Run the agent with streaming
   */

  private static assertUserMessageWithinLimit(
    content: string,
    contextWindow: number,
  ): void {
    const error = getUserMessageLimitError(content, contextWindow);
    if (error) {
      throw new Error(error);
    }
  }

  private static async buildFixedPromptContext(
    request: AgentContextOverheadRequest,
    aiSettings: AISettingsConfig,
    projectPath?: string,
  ): Promise<{
    secondBrainContext: string;
    secondBrainTools: Record<string, any>;
    fixedOverheadTokens: Omit<AgentContextOverhead, 'contextWindow'>;
  }> {
    let secondBrainContext = '';
    let secondBrainTools: Record<string, any> = {};
    let secondBrainTokens = 0;
    if (aiSettings.secondBrain.enabled) {
      try {
        const secondBrain = new SecondBrainService({
          maxPageBytes: aiSettings.secondBrain.maxPageBytes,
          maxTotalBytes: aiSettings.secondBrain.maxTotalBytes,
        });
        const status = await secondBrain.getStatus();
        if (status.initialized) {
          const secondBrainRuntime = new SecondBrainRuntimeService(secondBrain);
          const scope = await secondBrainRuntime.resolveScope(
            request.conversationId,
            {
              chatScope: request.scope ?? 'project',
              connectionId: request.connectionId,
              notebookId: request.notebookId,
              pageId: request.pageId,
              projectPath,
            },
          );
          const contextResult = await secondBrainRuntime.buildContext(
            scope,
            aiSettings.secondBrain,
          );
          secondBrainContext = contextResult.context;
          secondBrainTokens = estimateTokens(secondBrainContext);
          secondBrainTools = createSecondBrainTools({
            secondBrain,
            runtime: secondBrainRuntime,
            scope,
            settings: aiSettings.secondBrain,
            toolMode: request.toolMode ?? 'agent',
          });
        }
      } catch (error) {
        console.warn(
          '[SecondBrain] Memory disabled for this context:',
          error instanceof Error ? error.message : error,
        );
      }
    }

    const mcpTools = await buildMCPToolset();
    const skills = await listAvailableSkills(request.scope ?? 'project');
    const skillsPrompt = buildSkillsPrompt(skills);
    return {
      secondBrainContext,
      secondBrainTools,
      fixedOverheadTokens: {
        skills: estimateTokens(skillsPrompt),
        mcpTools: estimateTokens(Object.keys(mcpTools || {}).join(' ')),
        secondBrain: secondBrainTokens,
      },
    };
  }

  public static async getContextOverhead(
    request: AgentContextOverheadRequest,
  ): Promise<AgentContextOverhead> {
    let { projectPath } = request;
    const conversationProject =
      request.scope === STUDIO_CHAT_SCOPE
        ? await this.resolveConversationProject(request.conversationId)
        : undefined;
    if (conversationProject) {
      projectPath = conversationProject.path;
    } else if (!projectPath) {
      const selectedProject = await ProjectsService.getSelectedProject();
      projectPath = selectedProject?.path;
    }
    const aiSettings = await loadAISettings();
    const model = await getVercelModel(request.requestedModel, {
      providerId: request.providerId,
    });
    const modelId: string =
      (model as any).modelId ||
      (model as any).model ||
      request.requestedModel ||
      'default';
    const { fixedOverheadTokens } = await this.buildFixedPromptContext(
      request,
      aiSettings,
      projectPath,
    );
    return {
      ...fixedOverheadTokens,
      contextWindow: getContextWindow(modelId, (model as any).provider),
    };
  }

  /**
   * The project a conversation of the AI workspace belongs to: the one that
   * was selected when it was started, or the one it created or selected
   * since. Undefined when the conversation has none, or its project is gone;
   * the run then works on the project that is selected in Studio.
   */
  static async resolveConversationProject(
    conversationId: number,
  ): Promise<Project | undefined> {
    try {
      const conversation =
        await MainDatabaseService.getConversationScope(conversationId);
      if (
        conversation?.projectId === null ||
        conversation?.projectId === undefined
      ) {
        return undefined;
      }
      const projects = await ProjectsService.loadProjects();
      return projects.find(
        (project) => Number(project.id) === conversation.projectId,
      );
    } catch (error) {
      console.warn(
        '[AgentService] Could not resolve the project of the conversation:',
        error,
      );
      return undefined;
    }
  }

  /** Whether Autopilot is on for a conversation (saved with it). */
  static async getAutopilot(conversationId: number): Promise<boolean> {
    const rows = await MainDatabaseService.getSessionMetadata(
      conversationId,
      AUTOPILOT_METADATA_KEY,
    );
    return rows[0]?.value === 'true';
  }

  /**
   * Switches Autopilot of a conversation on or off and saves the choice
   * with it. Switching it on also allows what is waiting for an answer in
   * that conversation right now.
   */
  static async setAutopilot(
    conversationId: number,
    enabled: boolean,
  ): Promise<{ success: boolean; enabled: boolean }> {
    if (enabled) {
      await MainDatabaseService.setSessionMetadata(
        conversationId,
        AUTOPILOT_METADATA_KEY,
        'true',
      );
    } else {
      await MainDatabaseService.deleteSessionMetadata(
        conversationId,
        AUTOPILOT_METADATA_KEY,
      );
    }
    TerminalConfirmGate.setAutopilot(conversationId, enabled);
    return { success: true, enabled };
  }

  static async resolveEnrichedConnectionMeta(
    connectionId?: string,
  ): Promise<EnrichedConnectionMeta> {
    const base = { name: 'unknown', type: 'unknown' };
    if (!connectionId) return base;
    try {
      let meta: typeof base & { database?: string; schema?: string } = base;
      if (connectionId.startsWith('ducklake-')) {
        const instanceId = connectionId.replace(/^ducklake-/, '');
        const { default: DuckLakeService } = await import('./duckLake.service');
        const instance = await DuckLakeService.getInstance(instanceId);
        if (instance) {
          meta = {
            name: instance.name || 'DuckLake Instance',
            type: 'ducklake',
          };
        }
      } else {
        const conn = await ConnectorsService.getConnectionById(connectionId);
        if (conn?.connection) {
          meta = {
            name: conn.connection.name,
            type: conn.connection.type,
            database: (conn.connection as any).database,
            schema: (conn.connection as any).schema,
          };
        }
      }

      // Detect if this connection backs a dbt project
      let linkedDbtProject: {
        id: string;
        name: string;
        path: string;
      } | null = null;
      try {
        const projects = await ProjectsService.loadProjects();
        const linked = projects.find((p) => p.connectionId === connectionId);
        if (linked) {
          linkedDbtProject = {
            id: linked.id,
            name: linked.name,
            path: linked.path,
          };
        }
      } catch {
        // non-fatal — linkedDbtProject stays null
      }
      return { ...meta, linkedDbtProject };
    } catch {
      return base;
    }
  }

  static async runAgent(
    event: IpcMainInvokeEvent,
    request: AgentRunRequest,
  ): Promise<{ success: boolean }> {
    const {
      conversationId,
      content,
      contextItems,
      requestedModel,
      imageAttachmentIds = [],
    } = request;

    // From here to the saved answer is what "Worked for ..." shows.
    const runStartedAt = Date.now();

    // Resolve projectPath and connectionId from selected project if not provided.
    // The full-window chat (`studio`) works on the project its conversation
    // belongs to, and on the selected project when it has none.
    let { projectPath, connectionId } = request;
    const scope = request.scope ?? 'project';
    const isStudioChat = scope === STUDIO_CHAT_SCOPE;
    // The record of the project the run works on, when it was looked up.
    let selectedProjectRecord: Project | undefined;
    const conversationProject = isStudioChat
      ? await AgentService.resolveConversationProject(conversationId)
      : undefined;
    if (conversationProject) {
      selectedProjectRecord = conversationProject;
      projectPath = conversationProject.path;
      connectionId = connectionId ?? conversationProject.connectionId;
    } else if (
      (scope === 'project' || isStudioChat) &&
      (!projectPath || !connectionId)
    ) {
      selectedProjectRecord = await ProjectsService.getSelectedProject();
      projectPath = projectPath ?? selectedProjectRecord?.path;
      connectionId = connectionId ?? selectedProjectRecord?.connectionId;
    }

    try {
      // Autopilot is saved with the conversation: the gate has to know it
      // before the first tool of this run asks. In Ask mode nothing is
      // allowed by itself.
      TerminalConfirmGate.setAutopilot(
        conversationId,
        request.toolMode !== 'chat' &&
          (await AgentService.getAutopilot(conversationId).catch(() => false)),
      );

      // Register per-conversation context (fixes race condition on concurrent runs)
      agentContexts.set(conversationId, {
        event,
        conversationId,
        scope,
        connectionId,
        notebookId: request.notebookId,
        pageId: request.pageId,
        projectPath,
      });

      // Typed helper to send stream chunks — ensures both sides use the same payload shape
      const sendChunk = (payload: ChatStreamChunkPayload) =>
        event.sender.send('chat:message:stream-chunk', payload);

      // 1. Load AI settings
      const aiSettings = await loadAISettings();

      // 2. Resolve model and enforce single-message limits before DB write.
      const model = await getVercelModel(requestedModel, {
        providerId: request.providerId,
        effort: request.effort,
      });
      // Extract modelId safely — prefer the SDK's own property, fall back to
      // the requested model string, then 'default'. Never silently use 32K.
      const modelId: string =
        (model as any).modelId ||
        (model as any).model ||
        requestedModel ||
        'default';
      if (
        !content.trim() &&
        imageAttachmentIds.length === 0 &&
        !contextItems?.some(isChatTextAttachment)
      ) {
        throw new Error('Enter a message or attach at least one file.');
      }
      if (imageAttachmentIds.length > MAX_CHAT_IMAGES_PER_MESSAGE) {
        throw new Error(
          `Attach at most ${MAX_CHAT_IMAGES_PER_MESSAGE} images per message.`,
        );
      }
      const stagedImages =
        await MainDatabaseService.getStagedChatImageAttachments(
          conversationId,
          imageAttachmentIds,
        );
      if (stagedImages.length !== imageAttachmentIds.length) {
        throw new Error('One or more image attachments are unavailable.');
      }
      await Promise.all(
        stagedImages.map((attachment) =>
          ChatImageAttachmentService.readForModel(attachment),
        ),
      );
      const modelProvider: string | undefined = (model as any).provider;
      this.assertUserMessageWithinLimit(
        content,
        getContextWindow(modelId, modelProvider),
      );

      // 3. Persist user message
      const userMessage = await MainDatabaseService.addMessageWithContext(
        conversationId,
        { role: 'user', content },
        contextItems,
      );
      await MainDatabaseService.bindChatImageAttachments(
        conversationId,
        userMessage.id,
        imageAttachmentIds,
      );

      // 4. Load & potentially compact conversation history
      const toolMode = request.toolMode || 'agent';

      const { secondBrainContext, secondBrainTools, fixedOverheadTokens } =
        await this.buildFixedPromptContext(
          { ...request, projectPath, toolMode },
          aiSettings,
          projectPath,
        );
      const secondBrainTokens = fixedOverheadTokens.secondBrain;

      const { messages, breakdown } = await this.buildTurnMessages(
        conversationId,
        content,
        contextItems,
        modelId,
        event,
        fixedOverheadTokens,
        modelProvider,
        request.providerId,
      );

      // 4. Filter tools by enabled settings
      const enabledTools = getToolsForMode(toolMode, aiSettings);

      // Emit context usage breakdown to UI
      const contextUsagePayload: AgentContextUsagePayload = {
        conversationId,
        breakdown,
      };
      event.sender.send('agent:context-usage', contextUsagePayload);

      // 5. Respect autoContinue (handled in baseAgentConfig)

      // 6. Create agent
      const mainWindow =
        BrowserWindow.fromWebContents(event.sender) || undefined;

      // Resolve enriched connection meta
      const connectionMeta = await AgentService.resolveEnrichedConnectionMeta(
        request.connectionId,
      );

      const base = await buildBaseAgentConfig({
        requestedModel,
        providerId: request.providerId,
        effort: request.effort,
        conversationId,
        aiSettings,
        scope: request.scope ?? 'project',
        event,
        mainWindow,
        secondBrainContext,
        secondBrainTools,
        secondBrainTokens,
      });

      let projectConnectionMeta: {
        name?: string;
        type?: string;
        database?: string;
        schema?: string;
      } = {};

      if (scope === 'project') {
        try {
          if (connectionId) {
            const conn =
              await ConnectorsService.getConnectionById(connectionId);
            if (conn?.connection) {
              projectConnectionMeta = {
                name: conn.connection.name,
                type: conn.connection.type,
                database: (conn.connection as any).database,
                schema: (conn.connection as any).schema,
              };
            }
          } else {
            // Fallback for older projects where connection might be nested
            const selectedProject = await ProjectsService.getSelectedProject();
            if (selectedProject?.dbtConnection) {
              projectConnectionMeta = {
                name: selectedProject.name,
                type: (selectedProject.dbtConnection as any).type,
                database: (selectedProject.dbtConnection as any).database,
                schema: (selectedProject.dbtConnection as any).schema,
              };
            }
          }
        } catch (err) {
          console.warn(
            '[AgentService] Could not resolve project connection meta:',
            err,
          );
        }
      }

      let projectHasDbt = true;
      let projectTypeUnknown = false;
      // Decides the toolsets of extensions the project agent gets.
      let projectTypeId: string | undefined = DEFAULT_PROJECT_TYPE;
      if (scope === 'project' && projectPath) {
        try {
          const project =
            selectedProjectRecord?.path === projectPath
              ? selectedProjectRecord
              : (await ProjectsService.loadProjects()).find(
                  (p) => p.path === projectPath,
                );
          if (project) {
            projectHasDbt = projectTypeOf(project).capabilities.dbt;
            projectTypeId = projectTypeOf(project).id;
          } else {
            projectHasDbt = false;
            projectTypeUnknown = true;
            projectTypeId = undefined;
          }
        } catch (err) {
          projectHasDbt = false;
          projectTypeUnknown = true;
          projectTypeId = undefined;
          console.warn(
            '[AgentService] Could not resolve the project type:',
            err,
          );
        }
      }

      let sessionContextBlock = '';
      let projectToolsetContexts: Array<{ tag: string; text: string }> = [];
      const projectAiContext =
        scope === 'project' && request.includeProjectAiContext
          ? await readProjectAgentContext(projectPath)
          : undefined;
      if (scope === 'project' && projectPath) {
        projectToolsetContexts = await buildProjectToolsetContexts(
          projectPath,
          { hasDbt: projectHasDbt || projectTypeUnknown, type: projectTypeId },
        );
        try {
          // Derive the selected file path from contextItems (type 'file' entries)
          // The file path is stored in the metadata JSON field as { path: string }
          const fileContextItem = contextItems?.find(
            (ci) => ci.type === 'file',
          );
          const selectedFilePath =
            fileContextItem && (fileContextItem.metadata as any)?.path
              ? ((fileContextItem.metadata as any).path as string)
              : undefined;
          sessionContextBlock = await buildSessionContextBlock(
            projectPath,
            selectedFilePath,
          );
        } catch (err) {
          console.warn(
            '[AgentService] Failed to build session context block:',
            err,
          );
        }
      }

      let agent: any;
      const isProjectAgent = scope === 'project';

      // SQL, Notebooks, and Analytics agents should only have read access to the project
      const agentEnabledTools = { ...enabledTools };
      if (!isProjectAgent) {
        listProjectAgentProfileTools()
          .filter((info) => !info.readOnly)
          .forEach((info) => {
            delete agentEnabledTools[info.name];
          });
        delete agentEnabledTools.writeFile;
        projectToolsetToolNames().forEach((name) => {
          delete agentEnabledTools[name];
        });
        delete agentEnabledTools.studio_keystore_register_placeholder;
      }

      if (isStudioChat) {
        // The full-window chat: every tool, most of them as toolsets the
        // model switches on. The user's tool switches are applied through
        // `base.disabledTools`.
        const studioConnection = connectionId
          ? await AgentService.resolveEnrichedConnectionMeta(connectionId)
          : undefined;
        const known = (value?: string) =>
          value && value !== 'unknown' ? value : undefined;
        // A conversation keeps its project while another one is selected
        // in Studio's screens: the model is told, because the project list
        // marks the selected one.
        const selectedInStudio = conversationProject
          ? await ProjectsService.getSelectedProject().catch(() => undefined)
          : undefined;
        agent = await createStudioAgent(base, {
          conversationId,
          toolMode: request.toolMode || 'agent',
          skills: base.skillsPrompt,
          project: projectPath
            ? {
                path: projectPath,
                name:
                  selectedProjectRecord?.path === projectPath
                    ? selectedProjectRecord.name
                    : undefined,
                type:
                  selectedProjectRecord?.path === projectPath
                    ? projectTypeOf(selectedProjectRecord).id
                    : undefined,
                otherProjectSelected:
                  !!conversationProject &&
                  selectedInStudio?.id !== conversationProject.id,
              }
            : undefined,
          connection: connectionId
            ? {
                id: connectionId,
                name: known(studioConnection?.name),
                type: known(studioConnection?.type),
              }
            : undefined,
          notebookId: request.notebookId,
          pageId: request.pageId,
        });
      } else if (isProjectAgent) {
        agent = await createProjectAgent(base, {
          projectPath,
          enabledTools,
          skills: base.skillsPrompt,
          conversationId,
          toolMode: request.toolMode || 'agent',
          projectAiContext,
          toolsetContexts: projectToolsetContexts,
          sessionContextBlock,
          connectionMeta: projectConnectionMeta,
          hasDbt: projectHasDbt,
          projectTypeUnknown,
          projectType: projectTypeId,
        });
      } else {
        // The agent of every other screen comes from the extension that
        // owns the screen (SQL Editor, Notebooks, Analytics).
        const createScreenAgent = getScreenAgent(scope);
        if (!createScreenAgent) {
          throw new Error(
            `The AI assistant of this screen is not available (${scope}).`,
          );
        }
        agent = await createScreenAgent(base, {
          conversationId,
          toolMode: request.toolMode || 'agent',
          connectionMeta,
          connectionId: request.connectionId,
          notebookId: request.notebookId,
          pageId: request.pageId,
          enabledTools: agentEnabledTools,
          disabledTools: base.disabledTools,
          skills: base.skillsPrompt,
        });
      }

      const abortController = new AbortController();
      activeAgents.set(conversationId, abortController);

      let fullContent = '';
      let thinkingContent = '';
      let finalUsage:
        | {
            promptTokens: number;
            completionTokens: number;
            totalTokens: number;
          }
        | undefined;

      // Collect all tool calls across steps for persistence after the run
      const collectedToolCalls: Array<{
        toolName: string;
        toolCallId: string;
        input: unknown;
        output: unknown;
        stepNumber: number;
        status: 'done' | 'error';
        error?: string;
      }> = [];
      const collectedParts: any[] = [];

      try {
        if (aiSettings.chat.streamResponses) {
          // ── Streaming path ──────────────────────────────────────────────
          // Wrap with a timeout to prevent indefinite hangs (e.g. openai.responses stalls)
          const STREAM_TIMEOUT_MS = 60_000; // 60s
          const timeoutId = setTimeout(async () => {
            console.warn(
              `[AgentService.runAgent] Stream timeout after ${STREAM_TIMEOUT_MS}ms — aborting`,
            );
            const timeoutMsg =
              '⚠️ The request timed out. The AI provider did not respond within 60 seconds. Please try again or switch to a different model.';
            // Persist the timeout message so it appears in chat history
            try {
              await MainDatabaseService.addMessageWithContext(
                conversationId,
                { role: 'assistant', content: timeoutMsg },
                undefined,
              );
            } catch (persistErr) {
              // eslint-disable-next-line no-console
              console.error(
                '[AgentService] Failed to persist timeout message:',
                persistErr,
              );
            }
            // Send to renderer then close the stream
            sendChunk({ conversationId, chunk: timeoutMsg, done: false });
            sendChunk({ conversationId, chunk: '', done: true });
            abortController.abort();
          }, STREAM_TIMEOUT_MS);

          try {
            const result = await agent.stream({
              messages,
              abortSignal: abortController.signal,
            });

            // Prevent unhandled promise rejections from background resolution
            let backgroundError: unknown = null;
            result.text.catch((err: unknown) => {
              backgroundError = err;
            });
            if (result.toolCalls) {
              result.toolCalls.catch(() => {});
            }

            let currentStepNumber = -1;

            /* eslint-disable no-restricted-syntax */
            for await (const chunk of result.fullStream) {
              if (abortController.signal.aborted) break;
              // Reset timeout on each received chunk — stream is alive
              clearTimeout(timeoutId);

              // Track current step number
              if (chunk.type === 'start-step') {
                currentStepNumber += 1;
                event.sender.send('agent:step-start', {
                  conversationId,
                  stepNumber: currentStepNumber,
                });
              }

              // Forward the native TextStreamPart chunk to the renderer for real-time tool arguments
              event.sender.send('chat:message:stream-chunk', {
                conversationId,
                chunk,
                done: false,
              });

              // Process chunks for backend persistence state
              switch (chunk.type) {
                case 'text-delta': {
                  fullContent += chunk.text;
                  const lastPart = collectedParts[collectedParts.length - 1];
                  if (lastPart?.type === 'text') {
                    lastPart.text += chunk.text;
                  } else {
                    collectedParts.push({ type: 'text', text: chunk.text });
                  }
                  break;
                }
                case 'reasoning-delta': {
                  const delta = (chunk as any).text || '';
                  if (delta) {
                    thinkingContent += delta;
                  }
                  break;
                }
                case 'tool-call':
                  {
                    const persisted = sanitizeWikiToolCallForPersistence(
                      chunk.toolName,
                      (chunk as any).input ?? {},
                      undefined,
                    );
                    collectedParts.push({
                      type: 'tool-call',
                      toolCallId: chunk.toolCallId,
                      toolName: chunk.toolName,
                      args: persisted.input,
                      status: 'running',
                    });
                  }
                  break;
                case 'tool-result': {
                  const toolOutput =
                    (chunk as any).output ?? (chunk as any).result;
                  const toolFailed = isToolResultFailure(toolOutput);
                  collectedToolCalls.push({
                    toolName: chunk.toolName,
                    toolCallId: chunk.toolCallId,
                    input: (chunk as any).input ?? (chunk as any).args,
                    output: toolOutput,
                    stepNumber: currentStepNumber >= 0 ? currentStepNumber : 0,
                    status: toolFailed ? 'error' : 'done',
                  });
                  const part = collectedParts.find(
                    (p) =>
                      p.type === 'tool-call' &&
                      p.toolCallId === chunk.toolCallId,
                  );
                  if (part) {
                    part.result = toolOutput;
                    part.error = toolFailed
                      ? getToolResultError(toolOutput)
                      : undefined;
                    part.status = toolFailed ? 'error' : 'done';
                  }
                  break;
                }
                case 'finish':
                  finalUsage = {
                    promptTokens: chunk.totalUsage?.inputTokens ?? 0,
                    completionTokens: chunk.totalUsage?.outputTokens ?? 0,
                    totalTokens: chunk.totalUsage?.totalTokens ?? 0,
                  };
                  break;
                case 'error': {
                  // Extract error from the chunk and throw it so the stream fails correctly
                  throw toError((chunk as any).error);
                }
                default:
                  // Handle any other chunk types silently
                  break;
              }
            }
            /* eslint-enable no-restricted-syntax */

            collectedParts.forEach((part) => {
              if (part.type !== 'tool-call' || part.status !== 'running')
                return;
              const errorMessage =
                'Tool call ended without a result. Check the tool arguments and try again.';
              part.status = 'error';
              part.error = errorMessage;
              if (
                !collectedToolCalls.some(
                  (toolCall) => toolCall.toolCallId === part.toolCallId,
                )
              ) {
                collectedToolCalls.push({
                  toolName: part.toolName,
                  toolCallId: part.toolCallId,
                  input: part.args,
                  output: { ok: false, error: { message: errorMessage } },
                  stepNumber: currentStepNumber >= 0 ? currentStepNumber : 0,
                  status: 'error',
                  error: errorMessage,
                });
              }
            });

            clearTimeout(timeoutId);

            // If the stream ended without yielding an error chunk but a background promise failed,
            // throw it now so the agent doesn't silently "succeed".
            if (backgroundError) {
              throw backgroundError;
            }

            // Always send done:true so the frontend exits streaming state
            sendChunk({
              conversationId,
              chunk: '',
              done: true,
              usage: aiSettings.chat.showTokenCount ? finalUsage : undefined,
            });
          } catch (streamErr) {
            clearTimeout(timeoutId);
            sendChunk({ conversationId, chunk: '', done: true });
            throw streamErr;
          }
        } else {
          // ── Non-streaming path ──────────────────────────────────────────
          const result = await agent.generate({
            messages,
            abortSignal: abortController.signal,
          });
          fullContent = result.text;
          const totalToks = result.usage?.totalTokens ?? 0;
          finalUsage = {
            promptTokens: result.usage?.inputTokens ?? 0,
            completionTokens: result.usage?.outputTokens ?? 0,
            totalTokens: totalToks,
          };

          thinkingContent =
            result.reasoningText ??
            result.reasoning?.map((p: any) => p.text).join('') ??
            '';

          // Collect tool calls from steps for persistence
          result.steps?.forEach((step: any, idx: number) => {
            step.toolResults?.forEach((tr: any) => {
              const toolOutput = (tr as any).output ?? (tr as any).result;
              const toolFailed = isToolResultFailure(toolOutput);
              // Shown as they are while streaming: the chat lists the tool,
              // and the sidebar marks the screens it worked in.
              event.sender.send('chat:message:stream-chunk', {
                conversationId,
                chunk: {
                  type: 'tool-call',
                  toolCallId: tr.toolCallId,
                  toolName: tr.toolName,
                  input: (tr as any).input ?? (tr as any).args,
                },
                done: false,
              });
              event.sender.send('chat:message:stream-chunk', {
                conversationId,
                chunk: {
                  type: 'tool-result',
                  toolCallId: tr.toolCallId,
                  toolName: tr.toolName,
                  output: toolOutput,
                },
                done: false,
              });
              collectedToolCalls.push({
                toolName: tr.toolName,
                toolCallId: tr.toolCallId,
                input: (tr as any).input ?? (tr as any).args,
                output: toolOutput,
                stepNumber: idx,
                status: toolFailed ? 'error' : 'done',
              });
              collectedParts.push({
                type: 'tool-call',
                toolCallId: tr.toolCallId,
                toolName: tr.toolName,
                args: (tr as any).input ?? (tr as any).args,
                result: toolOutput,
                error: toolFailed ? getToolResultError(toolOutput) : undefined,
                status: toolFailed ? 'error' : 'done',
              });
            });
          });
          // The answer comes after its tools, as it is shown.
          if (fullContent) {
            collectedParts.push({ type: 'text', text: fullContent });
          }

          sendChunk({ conversationId, chunk: fullContent, done: false });
          sendChunk({
            conversationId,
            chunk: '',
            done: true,
            usage: aiSettings.chat.showTokenCount ? finalUsage : undefined,
          });
        }

        // Guard against empty responses (e.g. Gemini Flash Lite silent failures)
        if (!fullContent.trim()) {
          // The screen's agent may know something better to say (the
          // Notebooks one describes the notebook it inspected).
          const screenFallback =
            getScreenAgentOptions(scope)?.emptyAnswerFallback?.(
              collectedToolCalls,
            ) ?? null;
          const fallback =
            screenFallback ||
            "I wasn't able to generate a response. Please try rephrasing your message or switching to a different model.";
          fullContent = fallback;
          sendChunk({ conversationId, chunk: fallback, done: false });
          sendChunk({ conversationId, chunk: '', done: true });
        }
      } finally {
        activeAgents.delete(conversationId);
        agentContexts.delete(conversationId); // clean up per-conversation context
      }

      // Persist assistant response with all tool calls from this run
      const toolCallsToSave: Omit<
        import('../schemas/mainDatabase.schema').NewToolCall,
        'messageId'
      >[] = collectedToolCalls.map((tc) => ({
        toolName: tc.toolName,
        toolInput: {
          ...((tc.input as object) || {}),
          stepNum: tc.stepNumber,
          tcId: tc.toolCallId,
        },
        toolOutput: tc.output ?? null,
        status: tc.status === 'done' ? 'completed' : 'failed',
        startedAt: new Date().toISOString(),
        completedAt: new Date().toISOString(),
        errorMessage:
          tc.status === 'error'
            ? getToolResultError(tc.output) || 'Tool execution failed'
            : null,
      }));

      await MainDatabaseService.addMessageWithContext(
        conversationId,
        {
          role: 'assistant',
          content: fullContent,
          thinkingContent: thinkingContent || undefined,
          metadata: {
            ...(finalUsage
              ? {
                  promptTokens: finalUsage.promptTokens,
                  completionTokens: finalUsage.completionTokens,
                  totalTokens: finalUsage.totalTokens,
                }
              : {}),
            orderedParts:
              collectedParts.length > 0 ? collectedParts : undefined,
            // How long the run took, for "Worked for ..." under the answer.
            durationMs: Date.now() - runStartedAt,
          },
        },
        undefined,
        toolCallsToSave.length > 0 ? toolCallsToSave : undefined,
      );
      return { success: true };
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[AgentService.runAgent] Error:', error);
      // eslint-disable-next-line no-console
      console.error('[AgentService.runAgent] Error details:', {
        conversationId,
        errorMessage: error instanceof Error ? error.message : 'Unknown error',
        errorStack: error instanceof Error ? error.stack : undefined,
      });
      throw error;
    } finally {
      agentContexts.delete(conversationId);
    }
  }

  /**
   * Cancel an active agent execution
   */
  static async cancelAgent(conversationId: number): Promise<{
    success: boolean;
    message: string;
  }> {
    const controller = activeAgents.get(conversationId);
    if (controller) {
      TerminalConfirmGate.abortForConversation(conversationId);
      controller.abort();
      activeAgents.delete(conversationId);
      agentContexts.delete(conversationId);
      return { success: true, message: 'Agent execution cancelled' };
    }

    return { success: false, message: 'No active agent execution found' };
  }

  /**
   * Runs `listener` when Studio is factory reset, with the error to fail
   * pending work with. Returns the function that removes it.
   */
  static onFactoryReset(listener: (error: Error) => void): () => void {
    factoryResetListeners.add(listener);
    return () => {
      factoryResetListeners.delete(listener);
    };
  }

  static cancelAllForFactoryReset(): void {
    TerminalConfirmGate.abortAll();
    activeAgents.forEach((controller) => controller.abort());
    activeAgents.clear();
    agentContexts.clear();
    activeCompactions.clear();

    const resetError = new Error('Factory reset is in progress');
    factoryResetListeners.forEach((listener) => listener(resetError));
  }

  /**
   * List available agent tools
   */
  /**
   * Every tool the user can switch off under Settings > AI: Studio's own
   * file tools, the tools of the project types, and the toolsets extensions
   * registered. A tool that is switched off is given to no agent.
   */
  static async listTools(): Promise<{
    success: boolean;
    tools: AgentTool[];
    error?: string;
  }> {
    try {
      const tools: AgentTool[] = [];
      const seen = new Set<string>();
      const add = (
        category: string,
        info: {
          name: string;
          description: string;
          listDescription?: string;
          readOnly: boolean;
        },
      ) => {
        if (seen.has(info.name)) return;
        seen.add(info.name);
        tools.push({
          name: info.name,
          description: info.listDescription ?? info.description,
          category,
          readOnly: info.readOnly,
        });
      };

      // The tools of the project types (the dbt tools of dbt projects)
      listProjectAgentProfileTools().forEach((info) => add('project', info));
      STUDIO_FILE_TOOLS.forEach((info) => add('files', info));
      // The tools extensions gave the project agent (pipelines, dbt Charts)
      listProjectToolsets().forEach((toolset) =>
        toolset.tools.forEach((info) => add(toolset.id, info)),
      );
      add('project', {
        name: 'studio_keystore_register_placeholder',
        description:
          'Register a placeholder keystore entry for a required env var',
        readOnly: false,
      });
      // The toolsets of the screens (SQL editor, notebooks, Analytics)
      listAiToolsets().forEach((toolset) =>
        toolset.tools.forEach((info) => add(toolset.id, info)),
      );

      return { success: true, tools };
    } catch (error) {
      console.error('[AgentService.listTools] Error:', error);
      return { success: false, tools: [], error: 'Failed to list tools' };
    }
  }

  // ─── Context Resolution (ported from ChatService) ──────────────────────────

  static async getMessages(
    payload:
      | {
          conversationId?: number;
          sessionId?: number;
          limit?: number;
          offset?: number;
        }
      | number,
    maybeLimit?: number,
    maybeOffset?: number,
  ) {
    if (typeof payload === 'number') {
      return MainDatabaseService.getMessages(payload, maybeLimit, maybeOffset);
    }
    const { conversationId, sessionId, limit, offset } = payload || {};
    const id = conversationId ?? sessionId;
    if (typeof id !== 'number') {
      throw new Error(
        "getMessages requires 'conversationId' or 'sessionId' in payload",
      );
    }
    return MainDatabaseService.getMessages(id, limit, offset);
  }

  static async getMessagesWithContext(
    payload:
      | {
          conversationId?: number;
          sessionId?: number;
          limit?: number;
          offset?: number;
        }
      | number,
    maybeLimit?: number,
    maybeOffset?: number,
  ) {
    const id =
      typeof payload === 'number'
        ? payload
        : (payload.conversationId ?? payload.sessionId);
    if (typeof id !== 'number') {
      throw new Error(
        "getMessagesWithContext requires 'conversationId' or 'sessionId'",
      );
    }
    const limit =
      typeof payload === 'number' ? maybeLimit : (payload as any).limit;
    const offset =
      typeof payload === 'number' ? maybeOffset : (payload as any).offset;
    return MainDatabaseService.getMessagesWithContext(id, limit, offset);
  }

  static async resolveFileContext(filePath: string) {
    try {
      const content = fs.readFileSync(filePath, 'utf8');
      const name = path.basename(filePath);
      return {
        type: 'file',
        name,
        path: filePath,
        content,
        language: filePath.split('.').pop() ?? 'text',
        fileType: 'file',
      };
    } catch (error) {
      throw new Error(
        `Failed to resolve file context: ${(error as Error).message}`,
      );
    }
  }

  static async resolveSelectedFileContext(
    filePath: string,
    projectPath?: string,
  ) {
    if (projectPath) {
      return SelectedFileContextProvider.resolveSelectedFileContext(
        filePath,
        projectPath,
      );
    }
    return AgentService.resolveFileContext(filePath);
  }

  static async getFileMetadata(filePath: string) {
    try {
      const stat = fs.statSync(filePath);
      const name = path.basename(filePath);
      const ext = filePath.split('.').pop() ?? '';
      return {
        path: filePath,
        name,
        size: stat.size,
        lastModified: stat.mtime.toISOString(),
        language: ext,
        fileType: 'file',
      };
    } catch (error) {
      throw new Error(
        `Failed to get file metadata: ${(error as Error).message}`,
      );
    }
  }

  static async resolveFolderContext(folderPath: string) {
    try {
      const entries = fs.readdirSync(folderPath);
      return {
        type: 'folder',
        name: path.basename(folderPath),
        path: folderPath,
        content: entries.join('\n'),
        fileType: 'folder',
      };
    } catch (error) {
      throw new Error(
        `Failed to resolve folder context: ${(error as Error).message}`,
      );
    }
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  static async searchCodebase(_query: string) {
    // Lightweight stub — returns empty; full implementation can be added later
    return [];
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  static async resolveUrl(_url: string) {
    throw new Error('URL context resolution is not supported in agent mode');
  }

  // ─── Tool Call Management (delegated to MainDatabaseService) ───────────────

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  static async executeToolCall(_toolCallId: number) {
    // Tool calls are executed inline by the agent — this is a no-op compatibility shim
    return {
      success: false,
      message: 'Tool calls are executed autonomously by the agent',
    };
  }

  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  static async cancelToolCall(_toolCallId: number) {
    return {
      success: false,
      message: 'Tool call cancellation not supported in agent mode',
    };
  }
}

export default AgentService;

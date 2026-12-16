import type { LanguageModel } from 'ai';
import type { IpcMainInvokeEvent, BrowserWindow } from 'electron';
import type { AISettingsConfig } from '../../../../types/backend';
import { getVercelModel } from '../agentAdapter';
import {
  buildMCPToolsetsByServer,
  mergeMCPToolsets,
} from '../mcp/mcpToolAdapter';
import { listAvailableSkills } from '../skills/availableSkills';
import { buildSkillsPrompt } from '../skills/skillsPrompt';
import {
  createLoadSkillTool,
  createReadSkillFileTool,
} from '../skills/loadSkillTool';
import { createAttachmentTools } from '../attachments/readAttachmentTool';
import { truncateToolResult } from '../tokenEstimator';

export interface BaseAgentConfig {
  model: LanguageModel;
  mcpTools: Record<string, any>;
  /** The same tools by MCP server, for an agent that defers them. */
  mcpToolsByServer: Record<string, Record<string, any>>;
  skillsPrompt: string;
  loadSkillTool: any;
  /** `readSkillFile`, when the chat is offered a skill. */
  skillFileTools: Record<string, any>;
  /** `readAttachment`, when the chat has files attached as text. */
  attachmentTools: Record<string, any>;
  /** The tools the user switched off under Settings > AI. */
  disabledTools: string[];
  secondBrainContext: string;
  secondBrainTools: Record<string, any>;
  secondBrainTokens: number;
  maxSteps: number;
  mainWindow?: BrowserWindow;
  onStepFinish: (args: {
    stepNumber: number;
    toolCalls?: Array<{
      toolName: string;
      toolCallId: string;
      input?: unknown;
    }>;
    toolResults?: Array<{
      toolName: string;
      toolCallId: string;
      output: unknown;
    }>;
    usage?: { totalTokens?: number };
  }) => Promise<void>;
  prepareStep: (args: { messages: any[] }) => Promise<{ messages: any[] }>;
}

export async function buildBaseAgentConfig(options: {
  requestedModel?: string;
  /** The saved provider the conversation chose, instead of the active one. */
  providerId?: number;
  /** The effort level the conversation chose for its model. */
  effort?: string;
  conversationId: number;
  aiSettings: AISettingsConfig;
  /** The scope of the chat: which skills it is offered. */
  scope?: string;
  event: IpcMainInvokeEvent;
  mainWindow?: BrowserWindow;
  secondBrainContext?: string;
  secondBrainTools?: Record<string, any>;
  secondBrainTokens?: number;
}): Promise<BaseAgentConfig> {
  const {
    requestedModel,
    providerId,
    effort,
    conversationId,
    aiSettings,
    scope,
    mainWindow,
    secondBrainContext = '',
    secondBrainTools = {},
    secondBrainTokens = 0,
  } = options;

  const model = await getVercelModel(requestedModel, { providerId, effort });
  const mcpToolsByServer = await buildMCPToolsetsByServer();
  const mcpTools = mergeMCPToolsets(mcpToolsByServer);
  const skills = await listAvailableSkills(scope ?? 'project');
  const skillsPrompt = buildSkillsPrompt(skills);
  const loadSkillTool = createLoadSkillTool(skills);
  const skillFileTools: Record<string, any> =
    skills.length > 0 ? { readSkillFile: createReadSkillFileTool(skills) } : {};
  const attachmentTools = await createAttachmentTools(conversationId);
  // 80 steps for autoContinue: bulk SQL tasks (e.g. copying 23 tables) need
  // ~2 steps per item (studio_sql_query + studio_sql_get_agent_run_result) plus
  // schema reads and verification, so 20 was too low and would abort mid-task.
  const maxSteps = aiSettings.configuration.autoContinue ? 80 : 1;
  const MAX_TOOL_RESULT_TOKENS = 3_000;

  const prepareStep = async ({ messages }: { messages: any[] }) => {
    const compressed = messages.map((msg: any) => {
      if (msg.role === 'tool' && Array.isArray(msg.content)) {
        const newContent = msg.content.map((part: any) => {
          if (part?.type === 'tool-result' && part.result !== undefined) {
            const str =
              typeof part.result === 'string'
                ? part.result
                : JSON.stringify(part.result);
            const truncated = truncateToolResult(str, MAX_TOOL_RESULT_TOKENS);
            if (truncated !== str) return { ...part, result: truncated };
          }
          return part;
        });
        return { ...msg, content: newContent };
      }
      return msg;
    });
    return { messages: compressed };
  };

  // Gap Fix 7: onStepFinish MUST be a no-op here.
  // The real agent:step-start and agent:tool-call IPC events are emitted
  // by the AgentService.runAgent fullStream loop.
  // Duplicating the logic here would cause double-emit on every step.
  const onStepFinish = async () => {
    // Intentional no-op — IPC events are fired by the AgentService streaming loop.
  };

  return {
    model: model as LanguageModel,
    mcpTools,
    mcpToolsByServer,
    skillsPrompt,
    loadSkillTool,
    skillFileTools,
    attachmentTools,
    disabledTools: Object.entries(aiSettings.tools ?? {})
      .filter(([, enabled]) => enabled === false)
      .map(([name]) => name),
    secondBrainContext,
    secondBrainTools,
    secondBrainTokens,
    maxSteps,
    mainWindow,
    onStepFinish,
    prepareStep,
  };
}

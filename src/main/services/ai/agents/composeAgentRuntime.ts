import { tool } from 'ai';
import { z } from 'zod';
import type { BaseAgentConfig } from './baseAgentConfig';

/** How an agent's own tools are given in Ask (read-only) mode. */
export interface AskModeOptions {
  /** `chat` is Ask mode; in `agent` (Code) mode nothing changes. */
  toolMode: 'chat' | 'agent';
  /** Names of the tools that only read. They stay as they are. */
  readOnlyTools: ReadonlyArray<string>;
  /**
   * What the user needs Code mode for on this screen, as it reads after
   * "To ...": `execute queries or modify the editor`.
   */
  codeModeFor: string;
}

/**
 * Stands in for a tool that is not offered in Ask mode. The model can still
 * call it and gets an immediate, clear refusal instead of a call that hangs.
 */
const askModeStub = (toolName: string, codeModeFor: string): any =>
  tool({
    description: `[ASK MODE] ${toolName} is not available. Inform the user to switch to Code mode.`,
    inputSchema: z.object({}),
    execute: async () => ({
      error: `"${toolName}" is not available in Ask mode. To ${codeModeFor}, please switch to Code mode using the mode selector at the bottom of the chat.`,
    }),
  } as any);

/**
 * Puts an agent's instructions and tools together with what every agent
 * gets (MCP tools, `loadSkill`, `readSkillFile`, `readAttachment`, the
 * second brain), and leaves out the tools the user switched off. With
 * `askMode`, in Ask mode every tool of the agent that is not read-only is
 * replaced by a stub that tells the model to ask for Code mode.
 */
export const composeAgentRuntime = (
  base: BaseAgentConfig,
  instructions: string,
  agentTools: Record<string, any>,
  askMode?: AskModeOptions,
): { instructions: string; tools: Record<string, any> } => {
  const composedInstructions = [instructions, base.secondBrainContext]
    .filter(Boolean)
    .join('\n\n');

  // A tool the user switched off under Settings > AI is given to no agent.
  const enabledTools = Object.fromEntries(
    Object.entries(agentTools).filter(
      ([name]) => !base.disabledTools.includes(name),
    ),
  );

  const ownTools =
    askMode?.toolMode === 'chat'
      ? Object.fromEntries(
          Object.entries(enabledTools).map(([name, definition]) => [
            name,
            askMode.readOnlyTools.includes(name)
              ? definition
              : askModeStub(name, askMode.codeModeFor),
          ]),
        )
      : enabledTools;

  return {
    instructions: composedInstructions,
    tools: {
      ...ownTools,
      ...base.mcpTools,
      loadSkill: base.loadSkillTool,
      ...base.skillFileTools,
      ...base.attachmentTools,
      ...base.secondBrainTools,
    },
  };
};

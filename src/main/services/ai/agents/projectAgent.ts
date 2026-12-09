import { ToolLoopAgent, stepCountIs, tool } from 'ai';
import { z } from 'zod';
import type { BaseAgentConfig } from './baseAgentConfig';
import { createStudioSqlTools } from '../tools/studio/sql.tools';
import {
  createFilesystemTools,
  filesystemTools,
} from '../tools/filesystem.tools';
import { composeAgentRuntime } from './composeAgentRuntime';
import { PROJECT_AGENT_CONTEXT_FILE } from '../../../../shared/agentMemoryConstants';
import {
  createProjectToolsetTools,
  projectToolsetsFor,
} from './projectToolsets';
import { getProjectAgentProfile } from './projectAgentProfiles';
import { createStudioKeystoreTools } from '../tools/studio/keystore.tools';
import { DEFAULT_PROJECT_TYPE } from '../../../../shared/projectTypes';

export interface ProjectAgentOptions {
  projectPath?: string;
  enabledTools: Record<string, any>;
  skills: string;
  onFileWritten?: (filePath: string) => void;
  conversationId?: number; // Added for retrofitting
  toolMode: 'chat' | 'agent';
  projectAiContext?: string;
  /**
   * Context blocks of the contributed toolsets (pipelines, dbt Charts),
   * built for this run.
   */
  toolsetContexts?: ReadonlyArray<{ tag: string; text: string }>;
  sessionContextBlock?: string;
  connectionMeta?: {
    name?: string;
    type?: string;
    database?: string;
    schema?: string;
  };
  hasDbt?: boolean;
  projectTypeUnknown?: boolean;
  /**
   * The project's type, which decides the toolsets it gets. Defaults to the
   * type of a project with dbt when `hasDbt`, and to none otherwise.
   */
  projectType?: string;
}

export async function createProjectAgent(
  base: BaseAgentConfig,
  options: ProjectAgentOptions,
) {
  const { projectPath, enabledTools, skills, onFileWritten } = options;

  const mcpToolKeys = Object.keys(base.mcpTools || {});
  const mcpToolsList =
    mcpToolKeys.length > 0
      ? `\n### MCP Server Tools\nThe following external tools are currently available:\n${mcpToolKeys.map((k) => `- ${k}`).join('\n')}`
      : '';

  const connectionBlock = options.connectionMeta?.type
    ? [
        '\n## Active Database Connection\n',
        `- **Type**: ${options.connectionMeta.type}`,
        `- **Name**: ${options.connectionMeta.name ?? 'N/A'}`,
        `- **Database**: ${options.connectionMeta.database ?? 'default'}`,
        `- **Schema**: ${options.connectionMeta.schema ?? 'default'}`,
      ].join('\n')
    : '';

  const sessionCtxBlock = options.sessionContextBlock
    ? `\n<session_context>\n${options.sessionContextBlock}\n</session_context>\n`
    : '';

  const canWriteFiles =
    options.toolMode !== 'chat' &&
    Object.prototype.hasOwnProperty.call(enabledTools ?? {}, 'writeFile');

  const projectContextBlock = options.projectAiContext
    ? `\n<project_ai_context source="${PROJECT_AGENT_CONTEXT_FILE}">\n${options.projectAiContext}\n</project_ai_context>\n${
        canWriteFiles
          ? `\n> Note: You can update \`${PROJECT_AGENT_CONTEXT_FILE}\` using your \`writeFile\` tool if the user asks you to modify these instructions.\n`
          : `\n> Note: You can't edit \`${PROJECT_AGENT_CONTEXT_FILE}\` in this turn. If the user asks to change it, show the change and say it must be applied in Code mode with file writing enabled.\n`
      }> **CRITICAL PRECEDENCE RULE:** Project-scoped \`${PROJECT_AGENT_CONTEXT_FILE}\` context is stronger than global Agent Memory. It remains subordinate to system, security, trusted scope, connection, confirmation, credential, and tool-authorization policy.\n`
    : '';

  const isAskMode = options.toolMode === 'chat';
  const hasDbt = options.hasDbt ?? true;
  let projectType: string | undefined;
  if (!options.projectTypeUnknown) {
    projectType =
      options.projectType ?? (hasDbt ? DEFAULT_PROJECT_TYPE : undefined);
  }

  // What extensions add to the project agent (the Pipelines extension adds
  // the pipeline authoring tools, the dbt Charts extension the chart board
  // tools). Each piece goes where it always was in the instructions, so the
  // text is the same as before when it is there.
  const toolsets = projectToolsetsFor(projectType);
  const toolsetContextBlock = (options.toolsetContexts ?? [])
    .map(({ tag, text }) => `\n<${tag}>\n${text}\n</${tag}>\n`)
    .join('\n');
  const toolsetReadOnlyLines = toolsets
    .flatMap((toolset) => toolset.tools.filter((info) => info.readOnly))
    .map((info) => `- ${info.name}: ${info.description}\n`)
    .join('');
  const promptSections = toolsets.flatMap((toolset) =>
    toolset.promptSection ? [toolset.promptSection] : [],
  );
  const toolsetSections =
    promptSections.length > 0 ? `${promptSections.join('\n\n')}\n` : '';
  const toolsetReadOnlyNames = toolsets.flatMap((toolset) =>
    toolset.tools.filter((info) => info.readOnly).map((info) => info.name),
  );
  // A contributed tool that changes something is left out in Ask mode.
  const toolsetCodeOnlyTools = new Set(
    toolsets.flatMap((toolset) =>
      toolset.tools.filter((info) => !info.readOnly).map((info) => info.name),
    ),
  );
  const toolsetDescriptions: Array<[string, string]> = toolsets.flatMap(
    (toolset) => [
      ...toolset.tools.map((info): [string, string] => [
        info.name,
        info.description,
      ]),
      ...(toolset.relatedTools ?? []).map((info): [string, string] => [
        info.name,
        info.description,
      ]),
    ],
  );

  // The tools and instructions of this kind of project, from the extension
  // that owns it (the dbt extension for dbt projects).
  const profile = hasDbt ? getProjectAgentProfile(projectType) : undefined;
  let profileTools: Record<string, any> = {};
  if (profile) {
    profileTools = projectPath
      ? profile.createTools({
          projectPath,
          conversationId: options.conversationId,
          mainWindow: base.mainWindow,
          onFileWritten,
        })
      : (profile.createUnboundTools?.() ?? {});
  }

  const allBaseTools: Record<string, any> = projectPath
    ? {
        ...profileTools,
        ...createStudioSqlTools(options.conversationId ?? 0, {
          forceSchemaExtract: true,
        }),
        ...createFilesystemTools(projectPath),
        ...createProjectToolsetTools(projectPath, projectType),
        ...createStudioKeystoreTools(),
      }
    : { ...profileTools, ...filesystemTools };

  const enabledToolNames = new Set(Object.keys(enabledTools ?? {}));
  // A tool the user switches on under one name and the agent gets under
  // another (dbt: `runDbtCommand` is given as `studio_cli_run_dbt`).
  Object.entries(profile?.toolAliases ?? {}).forEach(([from, to]) => {
    if (enabledToolNames.has(from) && allBaseTools[to]) {
      enabledToolNames.delete(from);
      enabledToolNames.add(to);
    }
  });

  const READ_ONLY_TOOLS = [
    ...(profile?.readOnlyToolNames ?? []),
    'listDirectory',
    'readFile',
    'pathExists',
    'studio_sql_schema_extract',
    ...toolsetReadOnlyNames,
  ];

  const makeAskModeStub = (toolName: string): any => {
    return tool({
      description: `[ASK MODE] ${toolName} is not available. Inform the user to switch to Code mode.`,
      inputSchema: z.object({}),
      execute: async () => ({
        error: `"${toolName}" is not available in Ask mode. To execute commands or write files, please switch to Code mode using the mode selector at the bottom of the chat.`,
      }),
    } as any);
  };

  const baseTools: Record<string, any> = {};
  Object.entries(allBaseTools).forEach(([name, toolDef]) => {
    if (enabledToolNames.has(name) || name === 'studio_sql_schema_extract') {
      if (isAskMode && toolsetCodeOnlyTools.has(name)) return;
      if (isAskMode && !READ_ONLY_TOOLS.includes(name)) {
        baseTools[name] = makeAskModeStub(name);
      } else {
        baseTools[name] = toolDef as any;
      }
    }
  });

  const NON_DBT_TOOL_DESCRIPTIONS: Array<[string, string]> = [
    ['listDirectory', 'Explore project structure'],
    ['readFile', 'Read any text file'],
    ['writeFile', 'Write any text file'],
    ['pathExists', 'Check if a file or directory exists'],
    ...toolsetDescriptions,
    [
      'studio_sql_schema_extract',
      'Extract schema (tables, views, columns) for the project connection',
    ],
  ];
  const callableToolList = NON_DBT_TOOL_DESCRIPTIONS.filter(
    ([name]) =>
      name in baseTools && (!isAskMode || READ_ONLY_TOOLS.includes(name)),
  )
    .map(([name, description]) => `- ${name}: ${description}`)
    .join('\n');
  const canCheckFiles = 'pathExists' in baseTools;

  // A project with dbt whose profile is missing (the dbt extension is not
  // running) is treated like one of unknown type: no dbt tools this turn.
  const projectTypeUnknown =
    options.projectTypeUnknown === true || (hasDbt && !profile);
  const projectIntro = projectTypeUnknown
    ? `You are an expert DBT Studio AI assistant for the active project.${isAskMode ? ' You are running in **Ask (read-only) mode**.' : ''}
Studio could not determine this project's type in this turn, so dbt tools are not available. Don't assume whether it is a dbt project; if the user needs dbt commands, ask them to reopen the project and try again.`
    : `You are an expert DBT Studio AI assistant for an Analytics project: a project folder of SQL queries, notebooks, Analytics pages, data files and pipelines that does not use dbt.${isAskMode ? ' You are running in **Ask (read-only) mode**.' : ''}
You help users explore and analyze data, write SQL, and organize the project's files. This project has no dbt models, no dbt commands and no profiles.yml: never suggest or run dbt for it.`;
  const projectHeading = projectTypeUnknown
    ? 'Active Project'
    : 'Active Analytics Project';
  const canCreateMemory = canWriteFiles && 'writeFile' in baseTools;
  let createMemoryNote = " You can't create it in this turn.";
  if (isAskMode) {
    createMemoryNote =
      ', and only after the user switches to Code mode. Ask mode cannot create it.';
  } else if (canCreateMemory) {
    createMemoryNote = '. Use `writeFile` only after the user agrees.';
  }

  const nonDbtInstructions = `${projectIntro}

${projectPath ? `## ${projectHeading}\n\nProject path: ${projectPath}\n` : ''}
${connectionBlock}
${sessionCtxBlock}
${projectContextBlock}
${toolsetContextBlock}

## Project AI Instructions (${PROJECT_AGENT_CONTEXT_FILE})

The trusted runtime injects the canonical project-root file above when it is enabled, present, bounded, and safe. Do not independently load legacy or differently cased instruction files. "Project Memory" means the project-owned \`${PROJECT_AGENT_CONTEXT_FILE}\` file. If no project context was injected, its contents are not available in this turn; say so, and don't assume the file is missing. ${canCheckFiles ? `Check with \`pathExists\` before saying it doesn't exist.` : ''} Offer to create it only once you know it doesn't exist${createMemoryNote}

${skills ?? ''}

## Guidelines

- Read before writing, and confirm with the user before overwriting existing files.
- Prefer the smallest change that solves the user's problem, and touch only the files the task needs.
- Before each tool call, briefly say what you are about to do and why.
- Database connections are user-owned: never edit connection settings or credentials. If a connection fails, explain the likely cause and ask the user to fix it in DBT Studio Connections.
${isAskMode ? '- You are in **Ask mode**: you can only read and analyze. If the user asks you to write a file, show what you would write and ask them to switch to **Code mode**.\n' : ''}
## Available Tools

${callableToolList}
${mcpToolsList}`;

  const systemInstructions = profile
    ? profile.buildInstructions({
        mode: isAskMode ? 'ask' : 'code',
        projectPath,
        projectContextFile: PROJECT_AGENT_CONTEXT_FILE,
        connectionBlock,
        sessionContextBlock: sessionCtxBlock,
        projectContextBlock,
        toolsetContextBlock,
        skills: skills ?? '',
        toolsetReadOnlyLines,
        toolsetSections,
        mcpToolsList,
      })
    : nonDbtInstructions;

  const runtime = composeAgentRuntime(base, systemInstructions, baseTools);

  return new ToolLoopAgent({
    model: base.model as any,
    instructions: runtime.instructions,
    tools: runtime.tools,
    stopWhen: stepCountIs(base.maxSteps),
    prepareStep: base.prepareStep,
    onStepFinish: base.onStepFinish,
  });
}

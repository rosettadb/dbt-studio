/**
 * The agent of the full-window chat (scope `studio`): a conversation that
 * can use every capability of Studio.
 *
 * It is given every tool there is: Studio's own, those of the project of
 * the conversation and its type, the toolsets extensions registered and the tools of
 * the connected MCP servers. The model is shown only a small core of them
 * and an index of the rest as toolsets, which it switches on when a request
 * needs them (see toolDiscovery).
 */
import { ToolLoopAgent, stepCountIs } from 'ai';
import type { BaseAgentConfig } from './baseAgentConfig';
import { composeAgentRuntime } from './composeAgentRuntime';
import { listAiToolsets, readOnlyToolNames } from './aiToolsets';
import { getProjectAgentProfile } from './projectAgentProfiles';
import { projectToolsetsFor } from './projectToolsets';
import {
  USE_TOOLS,
  createToolDiscovery,
  deferAiToolsets,
  guidesOfActive,
  withToolDiscovery,
  type DeferredToolset,
} from '../discovery/toolDiscovery';
import {
  createSqlResultInspectorTools,
  createStudioSqlTools,
} from '../tools/studio/sql.tools';
import { createStudioDuckLakeTools } from '../tools/studio/ducklake.tools';
import { createStudioCloudTools } from '../tools/studio/cloud.tools';
import { createStudioConnectionsTools } from '../tools/studio/connections.tools';
import { createStudioKeystoreTools } from '../tools/studio/keystore.tools';
import {
  PROJECTS_CHANGED_CHANNEL,
  createStudioProjectsTools,
} from '../tools/studio/projects.tools';
import { createFilesystemTools } from '../tools/filesystem.tools';
import { MCPConfigService } from '../mcp/mcpConfig.service';
import MainDatabaseService from '../../mainDatabase.service';

export interface StudioAgentProject {
  path: string;
  name?: string;
  /** The id of its project type (`dbt`, `analytics`), when it is known. */
  type?: string;
  /**
   * True when the conversation works on this project while another one is
   * selected in Studio's screens.
   */
  otherProjectSelected?: boolean;
}

export interface StudioAgentOptions {
  conversationId: number;
  toolMode: 'chat' | 'agent';
  /** The skills text of the run (names and one line each). */
  skills: string;
  /**
   * The project the conversation works on, when there is one: the project
   * it belongs to, or the one that is selected in Studio.
   */
  project?: StudioAgentProject;
  /** The connection SQL runs on when a call names none. */
  connection?: { id?: string; name?: string; type?: string };
  notebookId?: string;
  pageId?: string;
}

/** Studio's own tools that only read, for Ask mode. */
const STUDIO_READ_ONLY_TOOLS = [
  'studio_connections_list',
  'studio_projects_list',
  'studio_sql_schema_extract',
  'studio_sql_get_query_results',
  'studio_sql_get_agent_run_result',
  'studio_ducklake_schema_extract',
  'studio_cloud_list_objects',
  'studio_cloud_preview_data',
  'listDirectory',
  'readFile',
  'pathExists',
];

/** The longest description of a toolset that is built from its tools. */
const MAX_SUMMARY_CHARS = 300;

/** The file tools the model always has for the selected project. */
const PROJECT_READ_TOOLS = ['listDirectory', 'readFile', 'pathExists'];

/** One line about a set of tools, from what each of them does. */
const summaryOf = (tools: ReadonlyArray<{ description: string }>): string => {
  const text = tools
    .map((info) => info.description.trim().replace(/[.;]+$/, ''))
    .filter(Boolean)
    .join('; ');
  return text.length > MAX_SUMMARY_CHARS
    ? `${text.slice(0, MAX_SUMMARY_CHARS).trimEnd()}…`
    : `${text}.`;
};

const pick = (
  tools: Record<string, any>,
  names: ReadonlyArray<string>,
): Record<string, any> =>
  Object.fromEntries(
    names.filter((name) => name in tools).map((name) => [name, tools[name]]),
  );

const omit = (
  tools: Record<string, any>,
  names: ReadonlyArray<string>,
): Record<string, any> =>
  Object.fromEntries(
    Object.entries(tools).filter(([name]) => !names.includes(name)),
  );

/**
 * The toolsets a conversation switched on in its earlier turns: what its
 * finished `useTools` calls asked for.
 */
export async function switchedOnToolsets(
  conversationId: number,
): Promise<string[]> {
  try {
    const calls = await MainDatabaseService.getConversationToolCalls(
      conversationId,
      USE_TOOLS,
    );
    return Array.from(
      new Set(
        calls.flatMap((call) => {
          const asked = (call.toolInput as { toolsets?: unknown } | null)
            ?.toolsets;
          return Array.isArray(asked)
            ? asked.filter((id): id is string => typeof id === 'string')
            : [];
        }),
      ),
    );
  } catch {
    // Not knowing costs one more `useTools` call, nothing else.
    return [];
  }
}

/** The MCP servers as toolsets, named and described as in the settings. */
async function mcpToolsets(
  byServer: Record<string, Record<string, any>>,
): Promise<DeferredToolset[]> {
  const serverIds = Object.keys(byServer);
  if (serverIds.length === 0) return [];
  const config = await MCPConfigService.load().catch(() => undefined);
  return serverIds.map((serverId) => {
    const entry = config?.mcpServers[serverId];
    return {
      id: `mcp.${serverId}`,
      title: entry?.name || serverId,
      description:
        [entry?.name, entry?.description].filter(Boolean).join(': ') ||
        `The tools of the MCP server ${serverId}.`,
      tools: byServer[serverId],
    };
  });
}

const instructionsOf = (
  options: StudioAgentOptions,
  toolsetIndex: string,
): string => {
  const isAskMode = options.toolMode === 'chat';
  const { project, connection } = options;

  const projectBlock = project
    ? `## Selected project

${project.name ? `Name: ${project.name}\n` : ''}Path: ${project.path}${project.type ? `\nType: ${project.type}` : ''}
The file tools work inside this folder. \`studio_projects_list\` shows the other projects; the \`studio.projects\` toolset creates a new one and selects another one.${
        project.otherProjectSelected
          ? `\nThis conversation belongs to this project and keeps working on it. Another project is selected in Studio's screens right now (\`studio_projects_list\` marks that one as selected), which does not change the project of this conversation. Selecting a project with the \`studio.projects\` toolset moves this conversation to it.`
          : ''
      }`
    : `## Selected project

No project is selected, so the tools that work on project files are not there in this answer. \`studio_projects_list\` shows the projects; the \`studio.projects\` toolset creates one and selects one.`;

  const connectionBlock = connection?.id
    ? `## Default connection

${connection.name ? `Name: ${connection.name}\n` : ''}Id: ${connection.id}${connection.type ? `\nType: ${connection.type}` : ''}
SQL tools use it when a call names no \`connectionId\`. \`studio_connections_list\` shows every connection with its id.`
    : `## Connections

No connection is selected. \`studio_connections_list\` shows the connections with their ids; pass the \`connectionId\` of the one you work on.`;

  const modeBlock = isAskMode
    ? `## Ask mode

You are in **Ask (read-only) mode**: you can read and analyze, and you cannot write files, run statements or change anything. When the user asks for a change, show what you would do and say that it needs **Code mode** (the mode selector under the message input).`
    : `## Changes

Statements that change data, commands and installs ask the user for approval by themselves: call the tool, do not ask in the chat first. Read before you write, and prefer the smallest change that solves the request.`;

  return [
    `You are the AI assistant of DBT Studio, in its full-window chat. This one conversation reaches everything Studio does: database connections and SQL, the files of the selected project and what its type adds (dbt models and commands), notebooks, Analytics pages, pipelines, cloud storage and data lakes.

## How to work here

- The user sees this conversation, not an editor or a screen. Put what matters into your answer: results as short Markdown tables, SQL and code in fenced blocks with their language. Results of tools are also shown to the user as they arrive, so do not repeat long outputs in full.
- Things are named by ids (\`connectionId\`, \`notebookId\`, \`pageId\`). Find them with the list tools, and ask when the request could mean more than one.
- Before a tool call, or a short batch of related ones, say in a few words what you are about to do.
- Keep it brief. Do not offer follow-up work the user did not ask for.`,
    projectBlock,
    connectionBlock,
    modeBlock,
    toolsetIndex,
    options.skills?.trim() ?? '',
  ]
    .filter(Boolean)
    .join('\n\n');
};

export async function createStudioAgent(
  base: BaseAgentConfig,
  options: StudioAgentOptions,
) {
  const { conversationId, project } = options;
  const off = (name: string) => base.disabledTools.includes(name);
  const enabled = (tools: Record<string, any>): Record<string, any> =>
    Object.fromEntries(Object.entries(tools).filter(([name]) => !off(name)));

  // Studio's own tools and those of the selected project.
  const connectionsTools = createStudioConnectionsTools();
  // Creating or selecting a project is told to the window, which shows
  // the projects and the selected one.
  const projectsTools = createStudioProjectsTools({
    onChanged: () =>
      base.mainWindow?.webContents.send(PROJECTS_CHANGED_CHANNEL),
    // The conversation goes with the project it selects: its next message
    // works on that project, also when another one is selected in Studio
    // by then.
    onSelected: async (selected) => {
      const projectId = Number(selected.id);
      if (!Number.isFinite(projectId)) return;
      await MainDatabaseService.updateConversation(conversationId, {
        projectId,
      });
    },
  });
  const fileTools = project ? createFilesystemTools(project.path) : {};
  const profile = project ? getProjectAgentProfile(project.type) : undefined;
  const profileTools =
    project && profile
      ? profile.createTools({
          projectPath: project.path,
          conversationId,
          mainWindow: base.mainWindow,
          studioAgent: true,
        })
      : {};
  const projectToolsets = project ? projectToolsetsFor(project.type) : [];

  const core: Record<string, any> = enabled({
    ...pick(connectionsTools, ['studio_connections_list']),
    ...pick(projectsTools, ['studio_projects_list']),
    ...pick(fileTools, PROJECT_READ_TOOLS),
  });

  const ownSets: DeferredToolset[] = [
    {
      id: 'studio.sql',
      title: 'SQL',
      description:
        'Read the schema of a database connection, run SQL on it and read the results.',
      tools: {
        ...createStudioSqlTools(conversationId, { forceSchemaExtract: true }),
        ...createSqlResultInspectorTools(conversationId),
      },
    },
    {
      id: 'studio.projects',
      title: 'Projects',
      description:
        'Create a new project in Studio, and select the project to work on.',
      tools: omit(projectsTools, ['studio_projects_list']),
    },
    {
      id: 'studio.connections',
      title: 'Connections',
      description: 'Test database and cloud storage connections.',
      tools: omit(connectionsTools, ['studio_connections_list']),
    },
    {
      id: 'studio.ducklake',
      title: 'DuckLake',
      description:
        'Read the schema of a DuckLake data lake instance and run SQL on it.',
      tools: createStudioDuckLakeTools(conversationId),
    },
    {
      id: 'studio.cloud',
      title: 'Cloud storage',
      description:
        'List and preview the files of cloud storage (S3, Azure Blob, GCS).',
      tools: createStudioCloudTools(),
    },
    ...(project
      ? [
          {
            id: 'project.files',
            title: 'Project files',
            description:
              'Write files of the selected project, and register placeholders for secrets it needs.',
            tools: {
              ...omit(fileTools, PROJECT_READ_TOOLS),
              ...createStudioKeystoreTools(),
            },
          },
        ]
      : []),
    ...(project && profile
      ? [
          {
            id: `project.${project.type}`,
            title: `${project.type} project`,
            description: `The ${project.type} tools of the selected project: ${summaryOf(profile.tools)}`,
            tools: profileTools,
          },
        ]
      : []),
    // A project toolset (pipelines, ...) brings its guidance and its
    // project context, as the project agent has them in its instructions;
    // the Studio agent gets them when it switches the set on.
    ...projectToolsets.map((toolset) => ({
      id: toolset.id,
      description: summaryOf(toolset.tools),
      tools: toolset.createTools(project!.path),
      // The toolset's own text and context, the ones the project agent
      // gets: one source for the pipeline rules (the YAML format, the
      // plugins), kept by the extension that owns them.
      guide: async () => {
        const context = toolset.context
          ? await toolset.context.build(project!.path, {
              hasDbt: !project!.type || project!.type === 'dbt',
            })
          : undefined;
        return [
          toolset.promptSection ?? '',
          context && toolset.context
            ? `<${toolset.context.tag}>\n${context}\n</${toolset.context.tag}>`
            : '',
        ]
          .filter((part) => part.trim())
          .join('\n\n');
      },
    })),
    ...(await deferAiToolsets(listAiToolsets(), {
      studioAgent: true,
      conversationId,
      connectionId: options.connection?.id,
      notebookId: options.notebookId,
      pageId: options.pageId,
    })),
  ].map((toolset) => ({ ...toolset, tools: enabled(toolset.tools) }));

  const ownTools: Record<string, any> = {
    ...Object.assign({}, ...ownSets.map((toolset) => toolset.tools)),
    ...core,
  };

  // Ask mode stand-ins for the tools that change something, and what every
  // agent gets (skills, attachments, the memory, MCP tools).
  const runtime = composeAgentRuntime(base, '', ownTools, {
    toolMode: options.toolMode,
    readOnlyTools: [
      ...STUDIO_READ_ONLY_TOOLS,
      ...(profile?.readOnlyToolNames ?? []),
      ...projectToolsets.flatMap((toolset) =>
        toolset.tools.filter((info) => info.readOnly).map((info) => info.name),
      ),
      ...listAiToolsets().flatMap(readOnlyToolNames),
    ],
    codeModeFor: 'run statements, write files or change anything',
  });

  // The final tools, sorted into the ones the model always has and the
  // sets it switches on. A name belongs to the first set that has it.
  const mcpSets = await mcpToolsets(base.mcpToolsByServer);
  const claimed = new Set<string>(Object.keys(core));
  const deferred = [...ownSets, ...mcpSets].map((toolset) => {
    const names = Object.keys(toolset.tools).filter(
      (name) => name in runtime.tools && !claimed.has(name),
    );
    names.forEach((name) => claimed.add(name));
    return { ...toolset, tools: pick(runtime.tools, names) };
  });
  const deferredNames = deferred.flatMap((toolset) =>
    Object.keys(toolset.tools),
  );

  const discovery = createToolDiscovery({
    alwaysOn: omit(runtime.tools, deferredNames),
    deferred,
    initiallyActive: await switchedOnToolsets(conversationId),
  });
  const activeGuides = await guidesOfActive(deferred, discovery);

  return new ToolLoopAgent({
    model: base.model as any,
    // `runtime.instructions` is what every agent gets after its own text
    // (the memory).
    instructions: [
      instructionsOf(options, discovery.instructions),
      activeGuides,
      runtime.instructions,
    ]
      .filter(Boolean)
      .join('\n\n'),
    tools: discovery.tools,
    stopWhen: stepCountIs(base.maxSteps),
    prepareStep: withToolDiscovery(discovery, base.prepareStep) as any,
    onStepFinish: base.onStepFinish,
  });
}

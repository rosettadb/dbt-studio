import {
  createStudioAgent,
  switchedOnToolsets,
} from '../../../../../src/main/services/ai/agents/studioAgent';
import { registerAiToolset } from '../../../../../src/main/services/ai/agents/aiToolsets';
import { registerProjectToolset } from '../../../../../src/main/services/ai/agents/projectToolsets';
import MainDatabaseService from '../../../../../src/main/services/mainDatabase.service';
import { MCPConfigService } from '../../../../../src/main/services/ai/mcp/mcpConfig.service';

const mockCreated: Array<{
  instructions: string;
  tools: Record<string, any>;
  prepareStep: (args: unknown) => Promise<{ activeTools?: string[] }>;
}> = [];

jest.mock('ai', () => ({
  ToolLoopAgent: jest.fn().mockImplementation((config) => {
    mockCreated.push(config);
    return config;
  }),
  stepCountIs: jest.fn(),
  tool: jest.fn((definition) => definition),
}));

const mockTools = (...names: string[]) =>
  Object.fromEntries(names.map((name) => [name, { description: name }]));

jest.mock('../../../../../src/main/services/ai/tools/studio/sql.tools', () => ({
  createStudioSqlTools: () =>
    mockTools('studio_sql_schema_extract', 'studio_sql_query'),
  createSqlResultInspectorTools: () =>
    mockTools('studio_sql_get_agent_run_result'),
}));
jest.mock(
  '../../../../../src/main/services/ai/tools/studio/ducklake.tools',
  () => ({
    createStudioDuckLakeTools: () => mockTools('studio_ducklake_query'),
  }),
);
jest.mock(
  '../../../../../src/main/services/ai/tools/studio/cloud.tools',
  () => ({
    createStudioCloudTools: () => mockTools('studio_cloud_list_objects'),
  }),
);
jest.mock(
  '../../../../../src/main/services/ai/tools/studio/connections.tools',
  () => ({
    createStudioConnectionsTools: () =>
      mockTools('studio_connections_list', 'studio_connections_test'),
  }),
);
jest.mock(
  '../../../../../src/main/services/ai/tools/studio/keystore.tools',
  () => ({
    createStudioKeystoreTools: () =>
      mockTools('studio_keystore_register_placeholder'),
  }),
);
let mockProjectsOptions: { onChanged?: () => void } | undefined;
jest.mock(
  '../../../../../src/main/services/ai/tools/studio/projects.tools',
  () => ({
    PROJECTS_CHANGED_CHANNEL: 'projects:changed',
    createStudioProjectsTools: (options: { onChanged?: () => void }) => {
      mockProjectsOptions = options;
      return mockTools(
        'studio_projects_list',
        'studio_projects_create',
        'studio_projects_select',
      );
    },
  }),
);
jest.mock('../../../../../src/main/services/ai/tools/filesystem.tools', () => ({
  createFilesystemTools: () =>
    mockTools('listDirectory', 'readFile', 'pathExists', 'writeFile'),
}));
jest.mock('../../../../../src/main/services/mainDatabase.service', () => ({
  __esModule: true,
  default: { getConversationToolCalls: jest.fn() },
}));
jest.mock('../../../../../src/main/services/ai/mcp/mcpConfig.service', () => ({
  MCPConfigService: { load: jest.fn() },
}));

const baseOf = (overrides: Record<string, unknown> = {}) =>
  ({
    model: {},
    mcpTools: {},
    mcpToolsByServer: {},
    skillsPrompt: '',
    loadSkillTool: { description: 'loadSkill' },
    skillFileTools: {},
    attachmentTools: {},
    disabledTools: [],
    secondBrainContext: '',
    secondBrainTools: {},
    secondBrainTokens: 0,
    maxSteps: 5,
    prepareStep: jest.fn(async () => ({})),
    onStepFinish: jest.fn(),
    ...overrides,
  }) as any;

const options = {
  conversationId: 7,
  toolMode: 'agent' as const,
  skills: '',
};

const project = { path: '/projects/shop', name: 'Shop', type: 'analytics' };

const lastAgent = () => mockCreated[mockCreated.length - 1];
const activeToolsOf = async () =>
  (await lastAgent().prepareStep({})).activeTools ?? [];

describe('studio agent (the full-window chat)', () => {
  beforeEach(() => {
    mockCreated.length = 0;
    (
      MainDatabaseService.getConversationToolCalls as jest.Mock
    ).mockResolvedValue([]);
    (MCPConfigService.load as jest.Mock).mockResolvedValue({ mcpServers: {} });
  });

  it('has every tool, and shows the model a small core with the rest as toolsets', async () => {
    await createStudioAgent(baseOf(), { ...options, project });
    const agent = lastAgent();

    // Everything can be called once its set is on...
    expect(Object.keys(agent.tools)).toEqual(
      expect.arrayContaining([
        'studio_connections_list',
        'readFile',
        'writeFile',
        'studio_sql_query',
        'studio_sql_get_agent_run_result',
        'studio_ducklake_query',
        'studio_cloud_list_objects',
        'loadSkill',
        'useTools',
      ]),
    );
    // ...and a step only gets the core.
    const active = await activeToolsOf();
    expect(active).toEqual(
      expect.arrayContaining([
        'studio_connections_list',
        'listDirectory',
        'readFile',
        'pathExists',
        'loadSkill',
        'useTools',
      ]),
    );
    expect(active).not.toContain('studio_sql_query');
    expect(active).not.toContain('writeFile');

    expect(agent.instructions).toContain('## Toolsets');
    expect(agent.instructions).toContain('- studio.sql: ');
    expect(agent.instructions).toContain('- project.files: ');
    expect(agent.instructions).toContain('Path: /projects/shop');
  });

  it('can list the projects at any time, and creates or selects one from a toolset', async () => {
    const send = jest.fn();
    await createStudioAgent(
      baseOf({ mainWindow: { webContents: { send } } }),
      options,
    );

    const active = await activeToolsOf();
    expect(active).toContain('studio_projects_list');
    expect(active).not.toContain('studio_projects_create');
    expect(lastAgent().instructions).toContain(
      '- studio.projects: Create a new project in Studio, and select the project to work on. Tools: studio_projects_create, studio_projects_select',
    );

    await lastAgent().tools.useTools.execute({ toolsets: ['studio.projects'] });
    expect(await activeToolsOf()).toEqual(
      expect.arrayContaining([
        'studio_projects_create',
        'studio_projects_select',
      ]),
    );

    // A change of project is told to the window.
    mockProjectsOptions?.onChanged?.();
    expect(send).toHaveBeenCalledWith('projects:changed');
  });

  it('in Ask mode lists projects and stands in for creating and selecting one', async () => {
    await createStudioAgent(baseOf(), { ...options, toolMode: 'chat' });
    const { tools } = lastAgent();

    expect(tools.studio_projects_list.description).toBe('studio_projects_list');
    expect(tools.studio_projects_create.description).toContain('[ASK MODE]');
    expect(tools.studio_projects_select.description).toContain('[ASK MODE]');
  });

  it('without a selected project has no file tools and says so', async () => {
    await createStudioAgent(baseOf(), options);
    const agent = lastAgent();

    expect(agent.tools.readFile).toBeUndefined();
    expect(agent.tools.writeFile).toBeUndefined();
    expect(agent.instructions).toContain('No project is selected');
    expect(agent.instructions).not.toContain('project.files');
  });

  it('keeps on the toolsets the conversation switched on in earlier turns', async () => {
    (
      MainDatabaseService.getConversationToolCalls as jest.Mock
    ).mockResolvedValue([
      { toolInput: { toolsets: ['studio.sql'], stepNum: 1 } },
      { toolInput: { toolsets: ['studio.sql', 'gone.set'], stepNum: 4 } },
    ]);

    await createStudioAgent(baseOf(), options);

    expect(MainDatabaseService.getConversationToolCalls).toHaveBeenCalledWith(
      7,
      'useTools',
    );
    expect(await activeToolsOf()).toContain('studio_sql_query');
    expect(lastAgent().instructions).toContain('- studio.sql (on): ');
  });

  it('switches a set on for the next step when the model asks for it', async () => {
    await createStudioAgent(baseOf(), options);
    expect(await activeToolsOf()).not.toContain('studio_cloud_list_objects');

    const result = await lastAgent().tools.useTools.execute({
      toolsets: ['studio.cloud'],
    });

    expect(result.switchedOn).toEqual([
      {
        id: 'studio.cloud',
        title: 'Cloud storage',
        tools: ['studio_cloud_list_objects'],
      },
    ]);
    expect(await activeToolsOf()).toContain('studio_cloud_list_objects');
  });

  it('leaves out a tool the user switched off', async () => {
    await createStudioAgent(baseOf({ disabledTools: ['studio_sql_query'] }), {
      ...options,
      project,
    });

    expect(lastAgent().tools.studio_sql_query).toBeUndefined();
    expect(lastAgent().instructions).not.toContain('studio_sql_query');
    expect(lastAgent().tools.studio_sql_schema_extract).toBeDefined();
  });

  it('in Ask mode keeps the reading tools and stands in for the rest', async () => {
    await createStudioAgent(baseOf(), {
      ...options,
      project,
      toolMode: 'chat',
    });
    const { tools, instructions } = lastAgent();

    expect(tools.readFile.description).toBe('readFile');
    expect(tools.studio_sql_schema_extract.description).toBe(
      'studio_sql_schema_extract',
    );
    expect(tools.writeFile.description).toContain('[ASK MODE]');
    expect(tools.studio_sql_query.description).toContain('[ASK MODE]');
    expect(instructions).toContain('Ask (read-only) mode');
  });

  it('lists each MCP server as a toolset, named as in the settings', async () => {
    const githubTools = mockTools('gh_search');
    (MCPConfigService.load as jest.Mock).mockResolvedValue({
      mcpServers: { github: { name: 'GitHub', description: 'Issues and PRs' } },
    });

    await createStudioAgent(
      baseOf({
        mcpTools: githubTools,
        mcpToolsByServer: { github: githubTools },
      }),
      options,
    );

    expect(lastAgent().instructions).toContain(
      '- mcp.github: GitHub: Issues and PRs Tools: gh_search',
    );
    expect(await activeToolsOf()).not.toContain('gh_search');
    await lastAgent().tools.useTools.execute({ toolsets: ['mcp.github'] });
    expect(await activeToolsOf()).toContain('gh_search');
  });

  it('takes the toolsets extensions registered, for any agent and for the project', async () => {
    const removeAiToolset = registerAiToolset({
      id: 'acme.reports',
      description: 'Build reports.',
      tools: [
        {
          name: 'acme_report_read',
          description: 'Read a report',
          readOnly: true,
        },
      ],
      createTools: (context) => ({
        acme_report_read: {
          description: `report of ${context.conversationId}`,
        },
      }),
    });
    const removeProjectToolset = registerProjectToolset({
      id: 'acme.charts',
      tools: [
        { name: 'acme_chart', description: 'Draw a chart.', readOnly: false },
      ],
      createTools: (projectPath) => ({
        acme_chart: { description: `chart in ${projectPath}` },
      }),
    });

    try {
      await createStudioAgent(baseOf(), { ...options, project });
      const { tools, instructions } = lastAgent();

      expect(tools.acme_report_read.description).toBe('report of 7');
      expect(tools.acme_chart.description).toBe('chart in /projects/shop');
      expect(instructions).toContain(
        '- acme.reports: Build reports. Tools: acme_report_read',
      );
      expect(instructions).toContain(
        '- acme.charts: Draw a chart. Tools: acme_chart',
      );
      expect(await activeToolsOf()).not.toContain('acme_chart');
    } finally {
      removeAiToolset();
      removeProjectToolset();
    }
  });

  it('starts with nothing switched on when the earlier calls cannot be read', async () => {
    (
      MainDatabaseService.getConversationToolCalls as jest.Mock
    ).mockRejectedValue(new Error('database is closed'));

    await expect(switchedOnToolsets(7)).resolves.toEqual([]);
  });
});

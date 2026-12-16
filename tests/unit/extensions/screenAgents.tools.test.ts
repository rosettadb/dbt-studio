import { createSqlAgent } from '../../../src/extensions/sql/main/sqlAgent';
import { createNotebooksAgent } from '../../../src/extensions/notebooks/main/notebooksAgent';
import { createAnalyticsAgent } from '../../../src/extensions/analytics/main/analyticsAgent';

// Which tools the agents of the SQL Editor, Notebooks and Analytics screens
// hand to the model, in Code mode and in Ask mode. The tools themselves are
// stand-ins named after what they are.

// Function declarations: the mock factories below run before any `const`
// of this file is set.
function mockNamed(
  ...names: string[]
): Record<string, { description: string }> {
  return Object.fromEntries(
    names.map((name) => [name, { description: `real ${name}` }]),
  );
}

// The tools of the dbt project a connection belongs to (the dbt extension's)
function mockDbtTools() {
  return {
    bindDbtTools: jest.fn(),
    createDbtTools: () =>
      mockNamed('readDbtModel', 'writeDbtModel', 'listDbtModels', 'getDbtLogs'),
  };
}

jest.mock('ai', () => ({
  ToolLoopAgent: class {
    config: unknown;

    constructor(config: unknown) {
      this.config = config;
    }
  },
  stepCountIs: (steps: number) => steps,
  tool: (definition: unknown) => definition,
}));

// Studio's tool sets
jest.mock(
  '../../../src/main/services/ai/tools/studio/connections.tools',
  () => ({
    createStudioConnectionsTools: () =>
      mockNamed('studio_connections_list', 'studio_connections_test'),
  }),
);
jest.mock('../../../src/main/services/ai/tools/studio/cloud.tools', () => ({
  createStudioCloudTools: () =>
    mockNamed('studio_cloud_list_objects', 'studio_cloud_preview_data'),
}));
jest.mock('../../../src/main/services/ai/tools/studio/ducklake.tools', () => ({
  createStudioDuckLakeTools: () =>
    mockNamed('studio_ducklake_schema_extract', 'studio_ducklake_query'),
}));
jest.mock('../../../src/main/services/ai/tools/studio/sql.tools', () => ({
  createStudioSqlTools: () =>
    mockNamed('studio_sql_schema_extract', 'studio_sql_query'),
  createSqlResultInspectorTools: () =>
    mockNamed(
      'studio_sql_get_query_results',
      'studio_sql_get_agent_run_result',
    ),
}));
jest.mock('../../../src/main/services/ai/tools/filesystem.tools', () => ({
  createFilesystemTools: () =>
    mockNamed('listDirectory', 'readFile', 'writeFile', 'pathExists'),
}));
jest.mock('../../../src/connections/registry.main', () => ({
  agentHintFor: () => '',
}));

jest.mock('../../../src/extensions/sql/main/dbtTools', () => mockDbtTools());
jest.mock('../../../src/extensions/notebooks/main/dbtTools', () =>
  mockDbtTools(),
);
jest.mock('../../../src/extensions/analytics/main/dbtTools', () =>
  mockDbtTools(),
);

// The extensions' own tools
jest.mock('../../../src/extensions/sql/main/monaco.tools', () => ({
  createStudioMonacoTools: () =>
    mockNamed('studio_monaco_read', 'studio_monaco_update'),
}));
jest.mock('../../../src/extensions/notebooks/main/notebooks.tools', () => ({
  createStudioNotebooksTools: () =>
    mockNamed(
      'notebooks_get_state',
      'notebooks_cell_read',
      'notebooks_cell_add',
      'notebooks_cell_update',
      'notebooks_cell_run',
      'notebooks_cell_result',
    ),
}));
jest.mock(
  '../../../src/extensions/notebooks/main/pythonNotebook.tools',
  () => ({
    createPythonNotebookTools: () =>
      mockNamed(
        'notebooks_get_state',
        'notebooks_cell_read',
        'notebooks_cell_result',
        'notebooks_variables',
        'notebooks_packages_list',
        'notebooks_cell_add',
        'notebooks_cell_update',
        'notebooks_cell_run',
        'notebooks_packages_install',
      ),
  }),
);
jest.mock(
  '../../../src/extensions/notebooks/main/notebookLibrary.tools',
  () => ({
    createNotebookLibraryTools: () =>
      mockNamed('notebooks_list', 'notebooks_create'),
  }),
);
jest.mock(
  '../../../src/extensions/analytics/main/analyticsPages.tools',
  () => ({
    createStudioAnalyticsPagesTools: () =>
      mockNamed(
        'analytics_active_page_read',
        'analytics_active_page_write',
        'analytics_active_page_run',
        'analytics_active_page_get_results',
        'analytics_pages_list',
        'analytics_page_db_read',
      ),
  }),
);

// Studio's agent runtime (the context of a running chat), which the
// notebook tools read to find the notebook of the chat; its own tests cover it.
jest.mock('../../../src/main/services/agent.service', () => ({
  __esModule: true,
  default: { getAgentContext: jest.fn(() => null) },
}));

// What the agents read to describe the open notebook or page
jest.mock('../../../src/extensions/notebooks/main/notebooks.service', () => ({
  NotebooksService: { getNotebook: jest.fn(async () => null) },
}));
jest.mock(
  '../../../src/extensions/notebooks/main/pythonNotebooks.service',
  () => ({
    __esModule: true,
    // Python notebooks are the ones whose id starts with `py-` here.
    default: {
      notebookExists: jest.fn(async (_connectionId: string, id: string) =>
        id.startsWith('py-'),
      ),
      getNotebook: jest.fn(async (_connectionId: string, id: string) => ({
        id,
        name: 'Python notebook',
        cells: [],
      })),
    },
  }),
);
jest.mock(
  '../../../src/extensions/notebooks/main/notebookKernel.service',
  () => ({
    __esModule: true,
    default: { getStatus: () => ({ status: 'stopped' }) },
  }),
);
jest.mock(
  '../../../src/extensions/analytics/main/analyticsPages.service',
  () => ({ AnalyticsPagesService: { get: jest.fn(async () => null) } }),
);

const base: any = {
  model: 'the model',
  mcpTools: { docs_search: 'real docs_search' },
  loadSkillTool: 'real loadSkill',
  skillFileTools: {},
  attachmentTools: {},
  disabledTools: [],
  secondBrainContext: '',
  secondBrainTools: {},
  maxSteps: 80,
};

const connectionMeta = {
  name: 'warehouse',
  type: 'postgres',
  linkedDbtProject: { id: '1', name: 'shop', path: '/projects/shop' },
};

// The project tools the user allows, without the ones that write: what the
// agent service hands the agent of a screen.
const enabledTools = {
  readDbtModel: true,
  listDbtModels: true,
  getDbtLogs: true,
  listDirectory: true,
  readFile: true,
  pathExists: true,
};

/** The tools of a built agent: which are the real ones, which the stubs. */
const toolsOf = (agent: any) => {
  const real: string[] = [];
  const stubbed: Record<string, string> = {};
  Object.entries<any>(agent.config.tools).forEach(([name, definition]) => {
    // A stand-in is told by its description, so one an extension wrapped
    // (the notebook tools, which follow the kind of the notebook a call
    // names) still counts as the real tool.
    const label =
      typeof definition === 'string' ? definition : definition.description;
    if (label === `real ${name}`) real.push(name);
    else stubbed[name] = label;
  });
  return { real: real.sort(), stubbed };
};

const stubOf = (name: string) =>
  `[ASK MODE] ${name} is not available. Inform the user to switch to Code mode.`;

const SHARED = ['docs_search', 'loadSkill'];
const PROJECT_READS = [
  'getDbtLogs',
  'listDbtModels',
  'listDirectory',
  'pathExists',
  'readDbtModel',
  'readFile',
];

describe('the tools of the SQL Editor agent', () => {
  const build = (toolMode: 'chat' | 'agent', enabled: any = enabledTools) =>
    createSqlAgent(base, {
      connectionMeta,
      enabledTools: enabled,
      skills: '',
      conversationId: 7,
      toolMode,
    });

  it('are all real in Code mode, with the linked project read-only', async () => {
    expect(toolsOf(await build('agent'))).toEqual({
      real: [
        ...SHARED,
        ...PROJECT_READS,
        'studio_cloud_list_objects',
        'studio_cloud_preview_data',
        'studio_connections_list',
        'studio_connections_test',
        'studio_monaco_read',
        'studio_monaco_update',
        'studio_sql_get_agent_run_result',
        'studio_sql_get_query_results',
        'studio_sql_query',
        'studio_sql_schema_extract',
      ].sort(),
      stubbed: {},
    });
  });

  it('keep the ones that read and answer for the others in Ask mode', async () => {
    const agent: any = await build('chat');

    expect(toolsOf(agent)).toEqual({
      real: [
        ...SHARED,
        ...PROJECT_READS,
        'studio_cloud_list_objects',
        'studio_cloud_preview_data',
        'studio_connections_list',
        'studio_monaco_read',
        'studio_sql_get_agent_run_result',
        'studio_sql_get_query_results',
        'studio_sql_schema_extract',
      ].sort(),
      stubbed: {
        studio_connections_test: stubOf('studio_connections_test'),
        studio_monaco_update: stubOf('studio_monaco_update'),
        studio_sql_query: stubOf('studio_sql_query'),
      },
    });
    await expect(
      agent.config.tools.studio_monaco_update.execute({}, {}),
    ).resolves.toEqual({
      error:
        '"studio_monaco_update" is not available in Ask mode. To execute queries or modify the editor, please switch to Code mode using the mode selector at the bottom of the chat.',
    });
  });

  it('leave out a tool the user switched off', async () => {
    const { real } = toolsOf(
      await build('agent', { ...enabledTools, studio_sql_query: false }),
    );

    expect(real).not.toContain('studio_sql_query');
    expect(real).toContain('studio_monaco_update');
  });
});

describe('the tools of the Notebooks agent', () => {
  const build = (
    toolMode: 'chat' | 'agent',
    notebookId: string,
    disabledTools: string[] = [],
  ) =>
    createNotebooksAgent(base, {
      connectionMeta,
      connectionId: 'c1',
      notebookId,
      enabledTools,
      disabledTools,
      skills: '',
      conversationId: 5,
      toolMode,
    });

  it('are the cell tools of a SQL notebook, read-only ones only in Ask mode', async () => {
    expect(toolsOf(await build('agent', 'nb1')).stubbed).toEqual({});
    expect(toolsOf(await build('chat', 'nb1'))).toEqual({
      real: [
        ...SHARED,
        ...PROJECT_READS,
        'notebooks_cell_read',
        'notebooks_cell_result',
        'notebooks_get_state',
        'notebooks_list',
        'studio_cloud_list_objects',
        'studio_cloud_preview_data',
        'studio_connections_list',
        'studio_sql_schema_extract',
      ].sort(),
      stubbed: {
        notebooks_cell_add: stubOf('notebooks_cell_add'),
        notebooks_cell_run: stubOf('notebooks_cell_run'),
        notebooks_cell_update: stubOf('notebooks_cell_update'),
        // Creating a notebook changes Studio: Code mode only.
        notebooks_create: stubOf('notebooks_create'),
        studio_connections_test: stubOf('studio_connections_test'),
      },
    });
  });

  it('are the kernel and package tools too in a Python notebook', async () => {
    const agent: any = await build('chat', 'py-1');

    expect(toolsOf(agent)).toEqual({
      real: [
        ...SHARED,
        ...PROJECT_READS,
        'notebooks_cell_read',
        'notebooks_cell_result',
        'notebooks_get_state',
        'notebooks_list',
        'notebooks_packages_list',
        'notebooks_variables',
        'studio_cloud_list_objects',
        'studio_cloud_preview_data',
        'studio_connections_list',
        'studio_sql_schema_extract',
      ].sort(),
      stubbed: {
        notebooks_cell_add: stubOf('notebooks_cell_add'),
        notebooks_cell_run: stubOf('notebooks_cell_run'),
        notebooks_cell_update: stubOf('notebooks_cell_update'),
        notebooks_create: stubOf('notebooks_create'),
        notebooks_packages_install: stubOf('notebooks_packages_install'),
        studio_connections_test: stubOf('studio_connections_test'),
      },
    });
    await expect(
      agent.config.tools.notebooks_cell_run.execute({}, {}),
    ).resolves.toEqual({
      error:
        '"notebooks_cell_run" is not available in Ask mode. To execute queries or modify the notebook, please switch to Code mode using the mode selector at the bottom of the chat.',
    });
  });

  it('leave out a tool the user switched off', async () => {
    const { real, stubbed } = toolsOf(
      await build('chat', 'py-1', ['notebooks_cell_run', 'readFile']),
    );

    expect(real).not.toContain('readFile');
    expect(stubbed).not.toHaveProperty('notebooks_cell_run');
  });
});

describe('the tools of the Analytics agent', () => {
  const build = (toolMode: 'chat' | 'agent') =>
    createAnalyticsAgent(base, {
      connectionMeta,
      connectionId: 'c1',
      pageId: 'p1',
      enabledTools,
      skills: '',
      conversationId: 3,
      toolMode,
    });

  it('are all real in Code mode', async () => {
    expect(toolsOf(await build('agent')).stubbed).toEqual({});
  });

  it('keep the ones that read and answer for the others in Ask mode', async () => {
    const agent: any = await build('chat');

    expect(toolsOf(agent)).toEqual({
      real: [
        ...SHARED,
        ...PROJECT_READS,
        'analytics_active_page_get_results',
        'analytics_active_page_read',
        'analytics_page_db_read',
        'analytics_pages_list',
        'studio_connections_list',
        'studio_sql_get_agent_run_result',
        'studio_sql_get_query_results',
        'studio_sql_schema_extract',
      ].sort(),
      stubbed: {
        analytics_active_page_run: stubOf('analytics_active_page_run'),
        analytics_active_page_write: stubOf('analytics_active_page_write'),
        studio_connections_test: stubOf('studio_connections_test'),
        studio_sql_query: stubOf('studio_sql_query'),
      },
    });
    await expect(
      agent.config.tools.analytics_active_page_write.execute({}, {}),
    ).resolves.toEqual({
      error:
        '"analytics_active_page_write" is not available in Ask mode. To modify analytics pages or execute queries, please switch to Code mode using the mode selector at the bottom of the chat.',
    });
  });
});

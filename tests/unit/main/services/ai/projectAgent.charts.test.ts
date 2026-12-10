import { createProjectAgent } from '../../../../../src/main/services/ai/agents/projectAgent';
import { registerProjectToolset } from '../../../../../src/main/services/ai/agents/projectToolsets';
import { createChartsToolset } from '../../../../../src/extensions/dbt-charts/main/chartsToolset';
import { registerProjectAgentProfile } from '../../../../../src/main/services/ai/agents/projectAgentProfiles';
import { dbtAgentProfile } from '../../../../../src/extensions/dbt/main/agent/dbtAgentProfile';

const created: Array<{ instructions: string; tools: Record<string, unknown> }> =
  [];

jest.mock('ai', () => ({
  ToolLoopAgent: jest.fn().mockImplementation((config) => {
    created.push(config);
    return config;
  }),
  stepCountIs: jest.fn(),
  tool: jest.fn((definition) => definition),
}));

jest.mock(
  '../../../../../src/main/services/ai/agents/composeAgentRuntime',
  () => ({
    composeAgentRuntime: (
      _base: unknown,
      instructions: string,
      tools: any,
    ) => ({
      instructions,
      tools,
    }),
  }),
);

const fakeTool = (name: string) => ({ description: name });

jest.mock('../../../../../src/extensions/dbt/main/agent/dbt.tools', () => ({
  createDbtTools: () => ({}),
  dbtTools: {},
}));
jest.mock('../../../../../src/extensions/dbt/main/agent/cli.tools', () => ({
  createStudioCliTools: () => ({}),
}));
jest.mock('../../../../../src/main/services/ai/tools/studio/sql.tools', () => ({
  createStudioSqlTools: () => ({}),
}));
jest.mock('../../../../../src/main/services/ai/tools/filesystem.tools', () => ({
  createFilesystemTools: () => ({}),
  filesystemTools: {},
}));
jest.mock('../../../../../src/extensions/pipeline/main/pipeline.tools', () => ({
  createStudioPipelineTools: () => ({}),
}));
jest.mock(
  '../../../../../src/main/services/ai/tools/studio/keystore.tools',
  () => ({
    createStudioKeystoreTools: () => ({}),
  }),
);
jest.mock('../../../../../src/extensions/dbt-charts/main/charts.tools', () => ({
  buildProjectChartsContext: jest.fn(),
  createStudioChartsTools: () => ({
    studio_charts_validate: { description: 'studio_charts_validate' },
    studio_charts_refresh_preview: {
      description: 'studio_charts_refresh_preview',
    },
  }),
}));

const base = {
  model: {},
  mcpTools: {},
  skillsPrompt: '',
  loadSkillTool: null,
  skillFileTools: {},
  attachmentTools: {},
  disabledTools: [],
  secondBrainContext: '',
  secondBrainTools: {},
  secondBrainTokens: 0,
  maxSteps: 5,
  onStepFinish: jest.fn(),
} as any;

const enabledTools = {
  studio_charts_validate: true,
  studio_charts_refresh_preview: true,
};

// The chart tools reach the project agent as the toolset the dbt Charts
// extension adds.
let removeToolset: () => void;
let removeProfile: () => void;
beforeAll(() => {
  // The dbt instructions come from the dbt extension's profile.
  removeProfile = registerProjectAgentProfile('dbt', dbtAgentProfile);
  removeToolset = registerProjectToolset(
    createChartsToolset({ info: jest.fn(), warn: jest.fn(), error: jest.fn() }),
  );
});
afterAll(() => {
  removeToolset();
  removeProfile();
});

const chartsContext = {
  tag: 'dbt_charts_authoring_context',
  text: '## Project facts\n- dbt Charts: installed 0.11.1',
};

describe('project agent and dbt Charts', () => {
  beforeEach(() => {
    created.length = 0;
  });

  it('gives Code mode both charts tools and the context block', async () => {
    await createProjectAgent(base, {
      projectPath: '/projects/shop',
      enabledTools,
      skills: '',
      toolMode: 'agent',
      toolsetContexts: [chartsContext],
    });
    const [agent] = created;
    expect(Object.keys(agent.tools)).toEqual(
      expect.arrayContaining([
        'studio_charts_validate',
        'studio_charts_refresh_preview',
      ]),
    );
    expect(agent.instructions).toContain('<dbt_charts_authoring_context>');
    expect(agent.instructions).toContain('installed 0.11.1');
    expect(agent.instructions).toContain('### dbt Charts Tools');
    // The section sits where it always was: right before the database tools.
    expect(agent.instructions).toContain(
      `### dbt Charts Tools
- studio_charts_validate: Validate a dbt Charts board YAML file under charts/ (offline)
- studio_charts_refresh_preview: Reload the open dbt Charts preview for a board

Write boards with writeFile under charts/. Validate after every write and fix
every error. Refresh the preview once validation passes.


### Database Tools`,
    );
  });

  it('gives Ask mode the validate tool only', async () => {
    await createProjectAgent(base, {
      projectPath: '/projects/shop',
      enabledTools,
      skills: '',
      toolMode: 'chat',
    });
    const [agent] = created;
    expect(agent.tools.studio_charts_validate).toEqual(
      fakeTool('studio_charts_validate'),
    );
    expect(agent.tools).not.toHaveProperty('studio_charts_refresh_preview');
    expect(agent.instructions).not.toContain('<dbt_charts_authoring_context>');
    expect(agent.instructions).toContain(
      `- pathExists: Check if a file or directory exists
- studio_charts_validate: Validate a dbt Charts board YAML file under charts/
`,
    );
  });

  it('is for dbt projects only', async () => {
    await createProjectAgent(base, {
      projectPath: '/projects/notes',
      enabledTools,
      skills: '',
      toolMode: 'agent',
      hasDbt: false,
      projectType: 'analytics',
    });
    const [agent] = created;
    expect(agent.tools).not.toHaveProperty('studio_charts_validate');
    expect(agent.tools).not.toHaveProperty('studio_charts_refresh_preview');
    expect(agent.instructions).not.toContain('studio_charts_validate');
  });

  it('leaves the tools out when they are not enabled', async () => {
    await createProjectAgent(base, {
      projectPath: '/projects/shop',
      enabledTools: {},
      skills: '',
      toolMode: 'agent',
    });
    const [agent] = created;
    expect(agent.tools).not.toHaveProperty('studio_charts_validate');
  });
});

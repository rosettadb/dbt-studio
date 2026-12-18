import AgentService, {
  AI_SETTINGS_DEFAULTS,
  getToolFailureMessage,
  getToolsForMode,
  normalizeAISettings,
  sanitizeWikiToolCallForPersistence,
} from '../../../../src/main/services/agent.service';
import type { AISettingsConfig } from '../../../../src/types/backend';
import type { ChatMessage } from '../../../../src/main/schemas/mainDatabase.schema';
import { estimateMessagesTokens } from '../../../../src/main/services/ai/tokenEstimator';
import MainDatabaseService from '../../../../src/main/services/mainDatabase.service';
import { getVercelModel } from '../../../../src/main/services/ai/agentAdapter';
import { registerProjectToolset } from '../../../../src/main/services/ai/agents/projectToolsets';
import { pipelineToolset } from '../../../../src/extensions/pipeline/main/pipelineToolset';
import { registerProjectAgentProfile } from '../../../../src/main/services/ai/agents/projectAgentProfiles';
import { registerAiToolset } from '../../../../src/main/services/ai/agents/aiToolsets';
import { dbtAgentProfile } from '../../../../src/extensions/dbt/main/agent/dbtAgentProfile';
import ProjectsService from '../../../../src/main/services/projects.service';
import { TerminalConfirmGate } from '../../../../src/main/services/ai/tools/terminalConfirmGate';

// The pipeline tools reach the project agent the way the Pipelines extension
// gives them, and the dbt tools the way the dbt extension does.
registerProjectToolset(pipelineToolset);
registerProjectAgentProfile('dbt', dbtAgentProfile);

// Mock everything agent.service imports
jest.mock('fs-extra', () => ({
  existsSync: jest.fn(),
  readJson: jest.fn(),
  writeJson: jest.fn(),
}));

jest.mock('electron', () => ({
  app: {
    getPath: jest.fn().mockReturnValue('/mock/path'),
    getName: jest.fn().mockReturnValue('dbt-studio-test'),
    getVersion: jest.fn().mockReturnValue('0.0.0-test'),
  },
  BrowserWindow: { fromWebContents: jest.fn() },
}));

jest.mock('../../../../src/main/services/ai/agentAdapter', () => ({
  getVercelModel: jest.fn(),
}));

jest.mock('ai', () => ({
  generateText: jest.fn().mockResolvedValue({ text: 'summarized history' }),
}));

jest.mock('../../../../src/main/services/ai/agents/baseAgentConfig', () => ({
  buildBaseAgentConfig: jest.fn(),
}));

jest.mock('../../../../src/main/services/ai/agents/projectAgent', () => ({
  createProjectAgent: jest.fn(),
}));

// The agent of the full-window chat brings every tool of Studio with it.
jest.mock('../../../../src/main/services/ai/agents/studioAgent', () => ({
  createStudioAgent: jest.fn(),
}));

jest.mock('../../../../src/extensions/sql/main/sqlAgent', () => ({
  createSqlAgent: jest.fn(),
}));

jest.mock('../../../../src/extensions/notebooks/main/notebooksAgent', () => ({
  createNotebooksAgent: jest.fn(),
}));

jest.mock('../../../../src/extensions/analytics/main/analyticsAgent', () => ({
  createAnalyticsAgent: jest.fn(),
}));

jest.mock('../../../../src/main/services/ai/mcp/mcpToolAdapter', () => ({
  buildMCPToolset: jest.fn(),
}));

jest.mock('../../../../src/main/services/connectors.service', () => ({
  __esModule: true,
  default: {
    getConnectionById: jest.fn(),
  },
}));

jest.mock('../../../../src/main/services/ai/skills/skillsDiscovery', () => ({
  discoverSkills: jest.fn(),
}));

jest.mock('../../../../src/main/services/ai/skills/skillsPrompt', () => ({
  buildSkillsPrompt: jest.fn(),
}));

jest.mock('../../../../src/main/services/ai/skills/loadSkillTool', () => ({
  createLoadSkillTool: jest.fn(),
}));

jest.mock('../../../../src/extensions/dbt/main/agent/dbt.tools', () => ({
  dbtTools: {
    readDbtModel: {},
    writeDbtModel: {},
    runDbtCommand: {},
    listDbtModels: {},
    getDbtLogs: {},
  },
}));

jest.mock('../../../../src/main/services/ai/tools/filesystem.tools', () => ({
  filesystemTools: {
    listDirectory: {},
    readFile: {},
    writeFile: {},
    pathExists: {},
  },
}));

jest.mock('../../../../src/extensions/pipeline/main/pipeline.tools', () => ({
  PROJECT_PIPELINE_TOOL_NAMES: {
    studio_pipeline_list: true,
    studio_pipeline_read: true,
    studio_pipeline_generate: true,
    studio_pipeline_update: true,
  },
  buildProjectPipelineContext: jest
    .fn()
    .mockResolvedValue('## Project Pipelines\n\n- Existing pipelines: none'),
  createStudioPipelineTools: jest.fn(() => ({})),
  isProtectedPipelineWritePath: jest.fn(() => false),
}));

jest.mock('../../../../src/main/services/ai/tokenEstimator', () => ({
  estimateTokens: jest.fn().mockReturnValue(10),
  estimateContextItemsTokens: jest.fn().mockReturnValue(10),
  estimateMessagesTokens: jest.fn().mockReturnValue(50),
  getContextWindow: jest.fn().mockReturnValue(100000),
}));

jest.mock('../../../../src/main/services/mainDatabase.service', () => ({
  __esModule: true,
  default: {
    getMessages: jest.fn(),
    getMessagesWithContext: jest.fn(),
    getLatestCompactionSummary: jest.fn().mockResolvedValue(null),
    saveCompactionSummary: jest.fn(),
    addMessageWithContext: jest.fn(),
    compactConversationMessages: jest.fn(),
    getSessionMetadata: jest.fn(),
    setSessionMetadata: jest.fn(),
    deleteSessionMetadata: jest.fn(),
    getConversationScope: jest.fn(),
    bindChatImageAttachments: jest.fn(),
    getStagedChatImageAttachments: jest.fn().mockResolvedValue([]),
  },
}));

jest.mock('../../../../src/main/services/projects.service', () => ({
  __esModule: true,
  default: {
    getSelectedProject: jest.fn(),
    loadProjects: jest.fn(),
  },
}));

jest.mock(
  '../../../../src/main/services/selectedFileContextProvider.service',
  () => ({
    __esModule: true,
    default: {
      resolveSelectedFileContext: jest.fn(),
    },
  }),
);

describe('AgentService (Phase 1)', () => {
  describe('AI settings migration', () => {
    it('adds disabled Second Brain defaults to legacy settings', () => {
      const normalized = normalizeAISettings({
        configuration: { autoGenerateMemories: true },
      });

      expect(normalized.secondBrain).toEqual(AI_SETTINGS_DEFAULTS.secondBrain);
      expect(normalized.secondBrain.enabled).toBe(false);
      expect(normalized.configuration.autoGenerateMemories).toBe(true);
    });

    it('clamps Second Brain byte and prompt budgets', () => {
      const normalized = normalizeAISettings({
        secondBrain: {
          enabled: true,
          maxPromptChars: Number.POSITIVE_INFINITY,
          maxPageBytes: 100,
          maxTotalBytes: 500,
        },
      });

      expect(normalized.secondBrain.enabled).toBe(true);
      expect(normalized.secondBrain.maxPromptChars).toBe(6000);
      expect(normalized.secondBrain.maxPageBytes).toBe(1024);
      expect(normalized.secondBrain.maxTotalBytes).toBe(1024);
    });
  });

  describe('Second Brain persistence redaction', () => {
    it('omits wiki page bodies and update content from persisted tool metadata', () => {
      const read = sanitizeWikiToolCallForPersistence(
        'wiki_read',
        { pageId: 'MEMORY.md' },
        {
          ok: true,
          pageId: 'MEMORY.md',
          title: 'Second Brain',
          body: 'private durable page body',
          hash: 'a'.repeat(64),
        },
      );
      const update = sanitizeWikiToolCallForPersistence(
        'wiki_update',
        {
          pageId: 'MEMORY.md',
          rationale: 'private rationale',
          sourceRefs: ['private source reference'],
          operation: {
            type: 'create',
            heading: 'private heading',
            searchQuery: 'private search query',
            content: 'new private fact',
          },
        },
        { ok: true },
      );
      const archive = sanitizeWikiToolCallForPersistence(
        'wiki_archive',
        {
          pageId: 'topics/private.md',
          expectedHash: 'a'.repeat(64),
          rationale: 'private archive rationale',
        },
        { ok: true },
      );

      expect(read.output).toMatchObject({
        bodyOmitted: true,
        bodyChars: 25,
      });
      expect(JSON.stringify(read.output)).not.toContain('private durable');
      expect(update.input).toMatchObject({
        operation: {
          contentOmitted: true,
          contentChars: 16,
          headingOmitted: true,
          searchQueryOmitted: true,
        },
        sourceRefsCount: 1,
        sourceRefsOmitted: true,
        rationaleOmitted: true,
      });
      expect(JSON.stringify(update.input)).not.toContain('new private fact');
      expect(JSON.stringify(update.input)).not.toContain('private heading');
      expect(JSON.stringify(update.input)).not.toContain(
        'private search query',
      );
      expect(JSON.stringify(update.input)).not.toContain('private source');
      expect(JSON.stringify(update.input)).not.toContain('private rationale');
      expect(archive.input).toMatchObject({
        pageId: 'topics/private.md',
        rationaleChars: 25,
        rationaleOmitted: true,
      });
      expect(JSON.stringify(archive.input)).not.toContain(
        'private archive rationale',
      );
    });
  });

  describe('Tool terminal states', () => {
    it('recognizes structured tool failures as errors', () => {
      expect(
        getToolFailureMessage({
          ok: false,
          error: { code: 'OUT_OF_SCOPE', message: 'Page is out of scope.' },
        }),
      ).toBe('Page is out of scope.');
      expect(getToolFailureMessage({ ok: true })).toBeUndefined();
    });
  });

  describe('getToolsForMode', () => {
    const aiSettingsMock: AISettingsConfig = {
      chat: {
        streamResponses: true,
        autoIncludeFileContext: true,
        showTokenCount: false,
        autoScrollToLatest: true,
      },
      tools: {
        readDbtModel: true,
        writeDbtModel: true,
        runDbtCommand: true,
        listDbtModels: true,
        getDbtLogs: true,
        listDirectory: true,
        readFile: true,
        writeFile: true,
        pathExists: true,
        studio_pipeline_list: true,
        studio_pipeline_read: true,
        studio_pipeline_generate: true,
        studio_pipeline_update: true,
      },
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

    it('returns only analysis tools in chat mode', () => {
      const tools = getToolsForMode('chat', aiSettingsMock);
      expect(Object.keys(tools)).toEqual(
        expect.arrayContaining([
          'readDbtModel',
          'listDbtModels',
          'getDbtLogs',
          'listDirectory',
          'readFile',
          'pathExists',
          'studio_pipeline_list',
          'studio_pipeline_read',
        ]),
      );
      expect(Object.keys(tools)).not.toContain('writeDbtModel');
      expect(Object.keys(tools)).not.toContain('runDbtCommand');
      expect(Object.keys(tools)).not.toContain('writeFile');
      expect(Object.keys(tools)).not.toContain('studio_pipeline_generate');
      expect(Object.keys(tools)).not.toContain('studio_pipeline_update');
    });

    it('returns all enabled tools in agent mode', () => {
      const tools = getToolsForMode('agent', aiSettingsMock);
      expect(Object.keys(tools)).toEqual(
        expect.arrayContaining([
          'readDbtModel',
          'writeDbtModel',
          'runDbtCommand',
          'listDbtModels',
          'getDbtLogs',
          'listDirectory',
          'readFile',
          'writeFile',
          'pathExists',
          'studio_pipeline_list',
          'studio_pipeline_read',
          'studio_pipeline_generate',
          'studio_pipeline_update',
        ]),
      );
    });

    it('respects user tool toggles in agent mode', () => {
      const customSettings = JSON.parse(JSON.stringify(aiSettingsMock));
      customSettings.tools.writeDbtModel = false;
      const tools = getToolsForMode('agent', customSettings);
      expect(Object.keys(tools)).not.toContain('writeDbtModel');
    });
  });

  describe('Context Compaction Logic', () => {
    const makeMessage = (id: number): ChatMessage => ({
      id,
      role: id % 2 === 0 ? 'assistant' : 'user',
      content: `message-${id}`,
      conversationId: 1,
      createdAt: new Date(Date.now() + id * 1000).toISOString(),
    });

    beforeEach(() => {
      jest.clearAllMocks();
    });

    it('autoCompact keeps newest 20% token tail and prepends system summary', async () => {
      const messages = Array.from({ length: 10 }, (_, i) => makeMessage(i + 1));
      const event = { sender: { send: jest.fn() } } as any;

      const compacted = await (AgentService as any).autoCompact(
        1,
        messages,
        null,
        event,
        100,
      );

      expect(compacted[0].role).toBe('system');
      // With estimateTokens mocked to 10 and context window 100,
      // tail budget is 20 so only the newest 2 messages remain unchanged.
      expect(compacted.length).toBeGreaterThan(1);
      expect(event.sender.send).toHaveBeenCalledWith(
        'agent:context-compacted',
        expect.objectContaining({ conversationId: 1 }),
      );
    });

    it('buildTurnMessages triggers compaction at >=70% total prompt usage', async () => {
      const messages = Array.from({ length: 6 }, (_, i) => makeMessage(i + 1));
      (
        MainDatabaseService.getMessagesWithContext as jest.Mock
      ).mockResolvedValue(messages);
      (estimateMessagesTokens as jest.Mock).mockReturnValue(70000);
      const autoCompactSpy = jest
        .spyOn(AgentService as any, 'autoCompact')
        .mockResolvedValue([{ role: 'system', content: 'summary' }]);

      const result = await (AgentService as any).buildTurnMessages(
        1,
        'new user message',
        [],
        'test-model',
        { sender: { send: jest.fn() } } as any,
        { skills: 0, mcpTools: 0 },
      );

      expect(autoCompactSpy).toHaveBeenCalled();
      expect(result.messages[0].role).toBe('system');
      autoCompactSpy.mockRestore();
    });

    it('buildTurnMessages skips compaction below 70% total prompt usage', async () => {
      const messages = Array.from({ length: 4 }, (_, i) => makeMessage(i + 1));
      (
        MainDatabaseService.getMessagesWithContext as jest.Mock
      ).mockResolvedValue(messages);
      (estimateMessagesTokens as jest.Mock).mockReturnValue(10000);
      const autoCompactSpy = jest.spyOn(AgentService as any, 'autoCompact');

      const result = await (AgentService as any).buildTurnMessages(
        1,
        'new user message',
        [],
        'test-model',
        { sender: { send: jest.fn() } } as any,
        { skills: 0, mcpTools: 0, secondBrain: 200 },
      );

      expect(autoCompactSpy).not.toHaveBeenCalled();
      expect(result.messages[0].role).toBe(messages[0].role);
      expect(result.breakdown.secondBrain).toBe(200);
      expect(result.breakdown.total).toBe(10_220);
      autoCompactSpy.mockRestore();
    });
  });

  describe('Files attached as text', () => {
    it('sends the text of an attachment with the message it is on', async () => {
      (
        MainDatabaseService.getMessagesWithContext as jest.Mock
      ).mockResolvedValue([
        {
          id: 1,
          role: 'user',
          content: 'Summarize this.',
          conversationId: 1,
          contextItems: [
            { type: 'attachment', name: 'report.pdf', content: 'The report.' },
            // A project file added as context is not sent as text.
            { type: 'file', name: 'orders.sql', content: 'select 1' },
          ],
        },
        { id: 2, role: 'assistant', content: 'Done.', conversationId: 1 },
        {
          id: 3,
          role: 'user',
          content: '',
          conversationId: 1,
          contextItems: [
            { type: 'attachment', name: 'only.pdf', content: 'Only a file.' },
          ],
        },
        { id: 4, role: 'user', content: 'Plain.', conversationId: 1 },
      ]);
      (estimateMessagesTokens as jest.Mock).mockReturnValue(100);

      const result = await (AgentService as any).buildTurnMessages(
        1,
        'Plain.',
        [],
        'test-model',
        { sender: { send: jest.fn() } } as any,
        { skills: 0, mcpTools: 0 },
      );

      expect(result.messages).toEqual([
        {
          role: 'user',
          content:
            'Summarize this.\n\n<attachment name="report.pdf" characters="11">\nThe report.\n</attachment>',
        },
        { role: 'assistant', content: 'Done.' },
        {
          role: 'user',
          content:
            '<attachment name="only.pdf" characters="12">\nOnly a file.\n</attachment>',
        },
        { role: 'user', content: 'Plain.' },
      ]);
    });
  });

  describe('The tools Settings > AI lists', () => {
    it('come from what Studio and the extensions registered', async () => {
      const removeToolset = registerAiToolset({
        id: 'acme.things',
        tools: [
          {
            name: 'acme_read',
            description: 'Read a thing for the agent',
            listDescription: 'Read a thing',
            readOnly: true,
          },
          // A name Studio already lists is listed once.
          { name: 'readFile', description: 'Another readFile', readOnly: true },
        ],
        createTools: () => ({}),
      });

      const { success, tools } = await AgentService.listTools();
      removeToolset();

      expect(success).toBe(true);
      const byName = new Map(tools.map((tool) => [tool.name, tool]));
      expect(byName.size).toBe(tools.length);
      // Studio's own file tools
      expect(byName.get('readFile')).toEqual({
        name: 'readFile',
        description: 'Read the contents of any text file within the project',
        category: 'files',
        readOnly: true,
      });
      expect(byName.get('writeFile')?.readOnly).toBe(false);
      // The tools of a project type (the dbt extension's profile)
      expect(byName.get('readDbtModel')?.category).toBe('project');
      // A toolset an extension gave the project agent
      expect(byName.get('studio_pipeline_list')?.category).toBe(
        pipelineToolset.id,
      );
      // A toolset of a screen
      expect(byName.get('acme_read')).toEqual({
        name: 'acme_read',
        description: 'Read a thing',
        category: 'acme.things',
        readOnly: true,
      });
      // Taken out with its extension
      const after = await AgentService.listTools();
      expect(after.tools.map((tool) => tool.name)).not.toContain('acme_read');
    });

    it('has every tool on unless the user switched it off', () => {
      expect(AI_SETTINGS_DEFAULTS.tools).toEqual({});
      const settings = normalizeAISettings({
        tools: { writeFile: false },
      } as any);

      const tools = getToolsForMode('agent', settings);

      expect(Object.keys(tools)).toContain('readFile');
      expect(Object.keys(tools)).not.toContain('writeFile');
    });
  });

  describe('Resumed session context overhead', () => {
    it('returns fixed prompt categories without running an agent turn', async () => {
      (getVercelModel as jest.Mock).mockResolvedValue({
        modelId: 'gemini-3.1-flash-lite',
      });
      const overheadSpy = jest
        .spyOn(AgentService as any, 'buildFixedPromptContext')
        .mockResolvedValue({
          secondBrainContext: 'memory context',
          secondBrainTools: {},
          fixedOverheadTokens: {
            skills: 595,
            mcpTools: 0,
            secondBrain: 401,
          },
        });

      await expect(
        AgentService.getContextOverhead({
          conversationId: 7,
          projectPath: '/project',
          scope: 'project',
          toolMode: 'agent',
        }),
      ).resolves.toEqual({
        skills: 595,
        mcpTools: 0,
        secondBrain: 401,
        contextWindow: 100_000,
      });

      overheadSpy.mockRestore();
    });
  });

  describe('User Message Limits', () => {
    it('allows a message within the per-message token limit', () => {
      expect(() =>
        (AgentService as any).assertUserMessageWithinLimit('hello', 32000),
      ).not.toThrow();
    });

    it('rejects a message above 25% of the model context window', () => {
      const largeMessage = 'x'.repeat(30_003);

      expect(() =>
        (AgentService as any).assertUserMessageWithinLimit(
          largeMessage,
          32_000,
        ),
      ).toThrow(/Message is too large/);
    });

    it('applies the 20k character cap before token limits', () => {
      const largeMessage = 'x'.repeat(24_003);

      expect(() =>
        (AgentService as any).assertUserMessageWithinLimit(
          largeMessage,
          1_000_000,
        ),
      ).toThrow(/20,000 characters/);
    });
  });

  // A run that stops where the model is asked for: everything a run settles
  // before that (its project, Autopilot, the model it asks for) is seen.
  const runUntilTheModel = async (request: Record<string, unknown>) => {
    (getVercelModel as jest.Mock).mockRejectedValueOnce(
      new Error('stopped at the model'),
    );
    await expect(
      AgentService.runAgent(
        { sender: { send: jest.fn() } } as any,
        {
          conversationId: 5,
          content: 'hello',
          ...request,
        } as any,
      ),
    ).rejects.toThrow('stopped at the model');
  };

  describe('Autopilot of a conversation', () => {
    const db = MainDatabaseService as unknown as {
      getSessionMetadata: jest.Mock;
      setSessionMetadata: jest.Mock;
      deleteSessionMetadata: jest.Mock;
      getConversationScope: jest.Mock;
    };

    beforeEach(() => {
      jest.clearAllMocks();
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      db.getSessionMetadata.mockResolvedValue([]);
      db.setSessionMetadata.mockResolvedValue(undefined);
      db.deleteSessionMetadata.mockResolvedValue(undefined);
      db.getConversationScope.mockResolvedValue(null);
    });
    afterEach(() => {
      TerminalConfirmGate.abortAll();
      jest.restoreAllMocks();
    });

    it('is off for a conversation it was never switched on for', async () => {
      await expect(AgentService.getAutopilot(5)).resolves.toBe(false);

      expect(db.getSessionMetadata).toHaveBeenCalledWith(5, 'autopilot');
    });

    it('is on for a conversation it was saved on for, and only then', async () => {
      db.getSessionMetadata.mockResolvedValue([{ value: 'true' }]);
      await expect(AgentService.getAutopilot(5)).resolves.toBe(true);

      db.getSessionMetadata.mockResolvedValue([{ value: 'yes' }]);
      await expect(AgentService.getAutopilot(5)).resolves.toBe(false);
    });

    it('is saved with the conversation when switched on, and holds for what runs right now', async () => {
      await expect(AgentService.setAutopilot(5, true)).resolves.toEqual({
        success: true,
        enabled: true,
      });

      expect(db.setSessionMetadata).toHaveBeenCalledWith(
        5,
        'autopilot',
        'true',
      );
      expect(TerminalConfirmGate.isAutopilot(5)).toBe(true);
      // Of this conversation only
      expect(TerminalConfirmGate.isAutopilot(6)).toBe(false);
    });

    it('is taken away again when switched off', async () => {
      await AgentService.setAutopilot(5, true);

      await expect(AgentService.setAutopilot(5, false)).resolves.toEqual({
        success: true,
        enabled: false,
      });

      expect(db.deleteSessionMetadata).toHaveBeenCalledWith(5, 'autopilot');
      expect(TerminalConfirmGate.isAutopilot(5)).toBe(false);
    });

    it('is not switched on when it could not be saved', async () => {
      db.setSessionMetadata.mockRejectedValue(new Error('database is locked'));

      await expect(AgentService.setAutopilot(5, true)).rejects.toThrow(
        'database is locked',
      );

      expect(TerminalConfirmGate.isAutopilot(5)).toBe(false);
    });

    it('is known to a run from its start: what was saved for the conversation', async () => {
      db.getSessionMetadata.mockResolvedValue([{ value: 'true' }]);
      await runUntilTheModel({});
      expect(TerminalConfirmGate.isAutopilot(5)).toBe(true);

      // Switched off since (in another window, or before Studio restarted)
      db.getSessionMetadata.mockResolvedValue([]);
      await runUntilTheModel({});
      expect(TerminalConfirmGate.isAutopilot(5)).toBe(false);
    });

    it('is off for a run when what was saved cannot be read', async () => {
      await AgentService.setAutopilot(5, true);
      db.getSessionMetadata.mockRejectedValue(new Error('database is locked'));

      await runUntilTheModel({});

      expect(TerminalConfirmGate.isAutopilot(5)).toBe(false);
    });
  });

  describe('The project of a conversation of the AI workspace', () => {
    const db = MainDatabaseService as unknown as {
      getSessionMetadata: jest.Mock;
      getConversationScope: jest.Mock;
    };
    const projects = ProjectsService as unknown as {
      getSelectedProject: jest.Mock;
      loadProjects: jest.Mock;
    };
    const shop = { id: '1', name: 'shop', path: '/projects/shop' };
    const lake = {
      id: '2',
      name: 'lake',
      path: '/projects/lake',
      connectionId: 'warehouse',
    };

    beforeEach(() => {
      jest.clearAllMocks();
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      db.getSessionMetadata.mockResolvedValue([]);
      projects.loadProjects.mockResolvedValue([shop, lake]);
      projects.getSelectedProject.mockResolvedValue(shop);
    });
    afterEach(() => {
      TerminalConfirmGate.abortAll();
      jest.restoreAllMocks();
    });

    it('is the project the conversation was started in', async () => {
      db.getConversationScope.mockResolvedValue({
        scope: 'studio',
        projectId: 2,
      });

      await expect(AgentService.resolveConversationProject(5)).resolves.toBe(
        lake,
      );
      expect(db.getConversationScope).toHaveBeenCalledWith(5);
    });

    it('is none for a conversation without a project, or whose project is gone', async () => {
      db.getConversationScope.mockResolvedValue({
        scope: 'studio',
        projectId: null,
      });
      await expect(
        AgentService.resolveConversationProject(5),
      ).resolves.toBeUndefined();
      expect(projects.loadProjects).not.toHaveBeenCalled();

      db.getConversationScope.mockResolvedValue(null);
      await expect(
        AgentService.resolveConversationProject(5),
      ).resolves.toBeUndefined();

      db.getConversationScope.mockResolvedValue({
        scope: 'studio',
        projectId: 42,
      });
      await expect(
        AgentService.resolveConversationProject(5),
      ).resolves.toBeUndefined();
    });

    it('is none when it cannot be looked up', async () => {
      db.getConversationScope.mockRejectedValue(
        new Error('database is locked'),
      );

      await expect(
        AgentService.resolveConversationProject(5),
      ).resolves.toBeUndefined();
    });

    it('is what a run of the AI workspace works on, whatever is selected in Studio', async () => {
      db.getConversationScope.mockResolvedValue({
        scope: 'studio',
        projectId: 2,
      });

      await runUntilTheModel({ scope: 'studio' });

      expect(db.getConversationScope).toHaveBeenCalledWith(5);
      // The selected project is not asked for: the conversation has its own
      expect(projects.getSelectedProject).not.toHaveBeenCalled();
    });

    it('falls back to the project selected in Studio for a conversation without one', async () => {
      db.getConversationScope.mockResolvedValue({
        scope: 'studio',
        projectId: null,
      });

      await runUntilTheModel({ scope: 'studio' });

      expect(projects.getSelectedProject).toHaveBeenCalledTimes(1);
    });

    it('is not looked at for the chats of the IDE', async () => {
      await runUntilTheModel({ scope: 'sql', connectionId: 'warehouse' });
      await runUntilTheModel({ scope: 'project' });
      await runUntilTheModel({});

      expect(db.getConversationScope).not.toHaveBeenCalled();
    });
  });

  describe('An answer that is not streamed', () => {
    const db = MainDatabaseService as unknown as {
      getSessionMetadata: jest.Mock;
      getConversationScope: jest.Mock;
      addMessageWithContext: jest.Mock;
    };

    beforeEach(() => {
      jest.clearAllMocks();
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      db.getSessionMetadata.mockResolvedValue([]);
      db.getConversationScope.mockResolvedValue(null);
      db.addMessageWithContext.mockResolvedValue({ id: 1 });
      (ProjectsService.getSelectedProject as jest.Mock).mockResolvedValue(
        undefined,
      );
      // Streaming is switched off in Settings > AI
      const fs = jest.requireMock('fs-extra');
      fs.existsSync.mockReturnValue(true);
      fs.readJson.mockResolvedValue({ chat: { streamResponses: false } });
      (getVercelModel as jest.Mock).mockResolvedValue({
        modelId: 'test-model',
        provider: 'test',
      });
      jest
        .spyOn(AgentService as any, 'buildFixedPromptContext')
        .mockResolvedValue({
          secondBrainContext: '',
          secondBrainTools: {},
          fixedOverheadTokens: { secondBrain: 0 },
        });
      jest
        .spyOn(AgentService as any, 'buildTurnMessages')
        .mockResolvedValue({ messages: [], breakdown: {} });
    });
    afterEach(() => {
      TerminalConfirmGate.abortAll();
      jest.restoreAllMocks();
    });

    it('sends its tools to the chat as a streamed one does, before it ends', async () => {
      const { createProjectAgent } = jest.requireMock(
        '../../../../src/main/services/ai/agents/projectAgent',
      );
      jest
        .requireMock('../../../../src/main/services/ai/agents/baseAgentConfig')
        .buildBaseAgentConfig.mockResolvedValue({
          skillsPrompt: '',
          tools: {},
        });
      createProjectAgent.mockResolvedValue({
        generate: jest.fn().mockResolvedValue({
          text: 'The query ran.',
          usage: { inputTokens: 1, outputTokens: 1, totalTokens: 2 },
          steps: [
            {
              toolResults: [
                {
                  toolCallId: 't1',
                  toolName: 'studio_sql_query',
                  input: { sql: 'select 1' },
                  output: { rows: [] },
                },
              ],
            },
          ],
        }),
      });
      const send = jest.fn();

      await AgentService.runAgent(
        { sender: { send } } as any,
        {
          conversationId: 5,
          content: 'run a query',
        } as any,
      );

      const chunks = send.mock.calls
        .filter(([channel]) => channel === 'chat:message:stream-chunk')
        .map(([, payload]) => payload);
      const toolCall = chunks.findIndex(
        (payload) => payload.chunk?.type === 'tool-call',
      );
      const toolResult = chunks.findIndex(
        (payload) => payload.chunk?.type === 'tool-result',
      );
      const done = chunks.findIndex((payload) => payload.done === true);
      expect(chunks[toolCall]).toMatchObject({
        conversationId: 5,
        done: false,
        chunk: {
          toolCallId: 't1',
          toolName: 'studio_sql_query',
          input: { sql: 'select 1' },
        },
      });
      expect(chunks[toolResult]).toMatchObject({
        chunk: { toolCallId: 't1', output: { rows: [] } },
      });
      expect(toolCall).toBeGreaterThanOrEqual(0);
      expect(toolResult).toBeGreaterThan(toolCall);
      expect(done).toBeGreaterThan(toolResult);

      // Saved in the order it was shown: the tool, then the answer
      const saved = db.addMessageWithContext.mock.calls.find(
        ([, message]) => message.role === 'assistant',
      );
      expect(
        saved?.[1].metadata.orderedParts.map(
          (part: { type: string }) => part.type,
        ),
      ).toEqual(['tool-call', 'text']);
    });
  });

  describe('The model a conversation picked', () => {
    const db = MainDatabaseService as unknown as {
      getSessionMetadata: jest.Mock;
    };

    beforeEach(() => {
      jest.clearAllMocks();
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      db.getSessionMetadata.mockResolvedValue([]);
      (ProjectsService.getSelectedProject as jest.Mock).mockResolvedValue(
        undefined,
      );
    });
    afterEach(() => {
      TerminalConfirmGate.abortAll();
      jest.restoreAllMocks();
    });

    it('is what the run asks for: the saved provider, its model and the effort', async () => {
      await runUntilTheModel({
        requestedModel: 'claude-opus-5-5',
        providerId: 9,
        effort: 'high',
      });

      expect(getVercelModel).toHaveBeenCalledWith('claude-opus-5-5', {
        providerId: 9,
        effort: 'high',
      });
    });

    it('is the active provider as it was set up when nothing was picked', async () => {
      await runUntilTheModel({});

      expect(getVercelModel).toHaveBeenCalledWith(undefined, {
        providerId: undefined,
        effort: undefined,
      });
    });
  });
});

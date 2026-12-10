import { composeAgentRuntime } from '../../../../../src/main/services/ai/agents/composeAgentRuntime';
import {
  listAiToolsets,
  readOnlyToolNames,
  registerAiToolset,
  type AiToolset,
} from '../../../../../src/main/services/ai/agents/aiToolsets';

const base = {
  secondBrainContext: '',
  secondBrainTools: { wiki_update: 'the wiki tool' },
  mcpTools: { docs_search: 'an mcp tool' },
  loadSkillTool: 'the skill tool',
  skillFileTools: {},
  attachmentTools: {},
  disabledTools: [],
} as any;

const tools = { acme_read: 'reads', acme_write: 'writes', acme_run: 'runs' };

const askMode = {
  readOnlyTools: ['acme_read'],
  codeModeFor: 'change things or run them',
};

describe('composeAgentRuntime in Ask mode', () => {
  it('leaves the tools of an agent alone in Code mode', () => {
    const runtime = composeAgentRuntime(base, 'Instructions', tools, {
      ...askMode,
      toolMode: 'agent',
    });

    expect(runtime.tools).toEqual({
      acme_read: 'reads',
      acme_write: 'writes',
      acme_run: 'runs',
      docs_search: 'an mcp tool',
      loadSkill: 'the skill tool',
      wiki_update: 'the wiki tool',
    });
  });

  it('leaves them alone when the agent does not say how Ask mode works for it', () => {
    expect(
      composeAgentRuntime(base, 'Instructions', tools).tools,
    ).toMatchObject(tools);
  });

  it('keeps the read-only tools and answers for the others without running them', async () => {
    const runtime = composeAgentRuntime(base, 'Instructions', tools, {
      ...askMode,
      toolMode: 'chat',
    });

    expect(runtime.tools.acme_read).toBe('reads');
    expect(Object.keys(runtime.tools)).toEqual([
      'acme_read',
      'acme_write',
      'acme_run',
      'docs_search',
      'loadSkill',
      'wiki_update',
    ]);
    expect(runtime.tools.acme_write.description).toBe(
      '[ASK MODE] acme_write is not available. Inform the user to switch to Code mode.',
    );
    await expect(runtime.tools.acme_write.execute({}, {})).resolves.toEqual({
      error:
        '"acme_write" is not available in Ask mode. To change things or run them, please switch to Code mode using the mode selector at the bottom of the chat.',
    });
    await expect(runtime.tools.acme_run.execute({}, {})).resolves.toEqual({
      error: expect.stringContaining('"acme_run" is not available in Ask mode'),
    });
    // What every agent gets is not the agent's own, and stays as it is.
    expect(runtime.tools.docs_search).toBe('an mcp tool');
    expect(runtime.tools.loadSkill).toBe('the skill tool');
    expect(runtime.tools.wiki_update).toBe('the wiki tool');
  });
});

describe('composeAgentRuntime and what every agent gets', () => {
  it('adds readAttachment when the chat has files attached', () => {
    const runtime = composeAgentRuntime(
      { ...base, attachmentTools: { readAttachment: 'reads attachments' } },
      'Instructions',
      tools,
    );

    expect(Object.keys(runtime.tools)).toEqual([
      'acme_read',
      'acme_write',
      'acme_run',
      'docs_search',
      'loadSkill',
      'readAttachment',
      'wiki_update',
    ]);
  });

  it('leaves out the tools the user switched off, in both modes', () => {
    const switchedOff = {
      ...base,
      disabledTools: ['acme_write', 'docs_search', 'loadSkill'],
    };

    const code = composeAgentRuntime(switchedOff, 'Instructions', tools);
    const ask = composeAgentRuntime(switchedOff, 'Instructions', tools, {
      ...askMode,
      toolMode: 'chat',
    });

    // Only the agent's own tools can be switched off.
    expect(Object.keys(code.tools)).toEqual([
      'acme_read',
      'acme_run',
      'docs_search',
      'loadSkill',
      'wiki_update',
    ]);
    // Not even the Ask mode stand-in is left of it.
    expect(Object.keys(ask.tools)).toEqual(Object.keys(code.tools));
  });
});

describe('AI toolsets', () => {
  const toolset: AiToolset = {
    id: 'acme.things',
    tools: [
      { name: 'acme_read', description: 'Read a thing', readOnly: true },
      { name: 'acme_write', description: 'Change a thing', readOnly: false },
      { name: 'acme_list', description: 'List things', readOnly: true },
    ],
    createTools: () => ({}),
  };

  it('says which tools of a toolset only read', () => {
    expect(readOnlyToolNames(toolset)).toEqual(['acme_read', 'acme_list']);
  });

  it('keeps the toolsets in the order they were added, until they are taken out', () => {
    const other: AiToolset = {
      id: 'other.things',
      tools: [{ name: 'other_read', description: 'Read', readOnly: true }],
      createTools: () => ({}),
    };
    const removeFirst = registerAiToolset(toolset);
    const removeSecond = registerAiToolset(other);

    expect(listAiToolsets()).toEqual([toolset, other]);
    expect(() => registerAiToolset({ ...other, id: 'third.things' })).toThrow(
      'There already is an AI tool named "other_read"',
    );
    expect(() => registerAiToolset({ ...other, tools: [] })).toThrow(
      'There already is an AI toolset "other.things"',
    );

    removeFirst();
    expect(listAiToolsets()).toEqual([other]);
    removeSecond();
    removeSecond();
    expect(listAiToolsets()).toEqual([]);
  });
});

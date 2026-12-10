import {
  listAiCommands,
  parsePromptArguments,
  registerAiCommand,
  resolveAiCommandPrompt,
} from '../../../../../src/main/services/ai/commands/aiCommands';
import { listAvailableSkills } from '../../../../../src/main/services/ai/skills/availableSkills';
import { MCPClientManager } from '../../../../../src/main/services/ai/mcp/mcpClientManager';

jest.mock('../../../../../src/main/services/ai/skills/availableSkills', () => ({
  listAvailableSkills: jest.fn(),
}));
jest.mock('../../../../../src/main/services/ai/mcp/mcpClientManager', () => ({
  MCPClientManager: {
    listConnected: jest.fn(),
    listPrompts: jest.fn(),
    getPrompt: jest.fn(),
  },
}));

const skill = (name: string, description = `about ${name}`) =>
  ({ name, description }) as any;

describe('the slash commands of the main process', () => {
  const removers: Array<() => void> = [];
  const add = (command: Parameters<typeof registerAiCommand>[0]) => {
    removers.push(registerAiCommand(command));
  };

  beforeEach(() => {
    jest.clearAllMocks();
    jest.mocked(listAvailableSkills).mockResolvedValue([]);
    jest.mocked(MCPClientManager.listConnected).mockReturnValue([]);
    jest.mocked(MCPClientManager.listPrompts).mockResolvedValue([]);
  });

  afterEach(() => {
    removers.splice(0).forEach((remove) => remove());
  });

  it('refuses a name that cannot be typed, and a taken one', () => {
    expect(() =>
      registerAiCommand({
        name: 'Two Words',
        description: 'x',
        prompt: () => '',
      }),
    ).toThrow('"Two Words" is not a command name');
    add({ name: 'explain', description: 'x', prompt: () => 'a' });
    expect(() =>
      registerAiCommand({
        name: 'explain',
        description: 'y',
        prompt: () => 'b',
      }),
    ).toThrow('There already is a command "/explain"');
  });

  it('lists the commands of extensions for the scope, then skills, then MCP prompts', async () => {
    add({
      name: 'explain',
      description: 'Explains the query',
      argumentHint: '<what>',
      scopes: ['sql'],
      prompt: () => 'x',
    });
    add({
      name: 'everywhere',
      description: 'In every chat',
      prompt: () => 'x',
    });
    jest.mocked(listAvailableSkills).mockResolvedValue([skill('Code Review')]);
    jest.mocked(MCPClientManager.listConnected).mockReturnValue(['docs']);
    jest.mocked(MCPClientManager.listPrompts).mockResolvedValue([
      {
        name: 'summarize',
        description: 'Summarizes a page',
        arguments: [{ name: 'page', required: true }, { name: 'length' }],
      },
      { name: 'plain', arguments: [] },
    ]);

    expect(await listAiCommands('sql')).toEqual([
      {
        name: 'explain',
        description: 'Explains the query',
        argumentHint: '<what>',
        source: 'extension',
      },
      { name: 'everywhere', description: 'In every chat', source: 'extension' },
      {
        name: 'code-review',
        description: 'about Code Review',
        argumentHint: '[what to do with it]',
        source: 'skill',
      },
      {
        name: 'docs:summarize',
        description: 'Summarizes a page',
        argumentHint: '<page> [length]',
        source: 'mcp',
      },
      {
        name: 'docs:plain',
        description: 'Prompt "plain" of docs',
        source: 'mcp',
      },
    ]);
    expect(listAvailableSkills).toHaveBeenCalledWith('sql');
    // The command of another scope is not offered.
    expect(
      (await listAiCommands('notebooks')).map((command) => command.name),
    ).not.toContain('explain');
  });

  it('keeps the first of two commands with one name: extension, skill, MCP prompt', async () => {
    add({
      name: 'review',
      description: 'From an extension',
      prompt: () => 'x',
    });
    jest.mocked(listAvailableSkills).mockResolvedValue([skill('review')]);

    const commands = await listAiCommands('project');

    expect(commands).toEqual([
      { name: 'review', description: 'From an extension', source: 'extension' },
    ]);
  });

  it('sends what the command of an extension makes of the arguments', async () => {
    const prompt = jest.fn(
      async (args: string) => `  Explain ${args} step by step.  `,
    );
    add({ name: 'explain', description: 'x', prompt });
    const context = { scope: 'sql', conversationId: 7, connectionId: 'c1' };

    await expect(
      resolveAiCommandPrompt('Explain', 'this query', context),
    ).resolves.toBe('Explain this query step by step.');
    expect(prompt).toHaveBeenCalledWith('this query', context);
  });

  it('sends a skill as the request to load it, with what was typed after it', async () => {
    jest.mocked(listAvailableSkills).mockResolvedValue([skill('Code Review')]);

    await expect(
      resolveAiCommandPrompt('code-review', 'the orders model', {
        scope: 'project',
      }),
    ).resolves.toBe(
      'Load the skill "Code Review" with the loadSkill tool and follow its instructions.\n\nthe orders model',
    );
    await expect(
      resolveAiCommandPrompt('code-review', '', { scope: 'project' }),
    ).resolves.toBe(
      'Load the skill "Code Review" with the loadSkill tool and follow its instructions.',
    );
  });

  it('sends an MCP prompt filled in by its server', async () => {
    jest.mocked(MCPClientManager.listConnected).mockReturnValue(['docs']);
    jest
      .mocked(MCPClientManager.listPrompts)
      .mockResolvedValue([
        {
          name: 'summarize',
          arguments: [{ name: 'page' }, { name: 'length' }],
        },
      ]);
    jest.mocked(MCPClientManager.getPrompt).mockResolvedValue('Summarize it.');

    await expect(
      resolveAiCommandPrompt('docs:summarize', 'page=home length="two lines"', {
        scope: 'project',
      }),
    ).resolves.toBe('Summarize it.');
    expect(MCPClientManager.getPrompt).toHaveBeenCalledWith(
      'docs',
      'summarize',
      {
        page: 'home',
        length: 'two lines',
      },
    );
  });

  it('has no prompt for a name the chat does not have', async () => {
    add({
      name: 'explain',
      description: 'x',
      scopes: ['sql'],
      prompt: () => 'x',
    });

    await expect(
      resolveAiCommandPrompt('nothing', '', { scope: 'sql' }),
    ).resolves.toBeNull();
    // Offered in the SQL chat only.
    await expect(
      resolveAiCommandPrompt('explain', '', { scope: 'notebooks' }),
    ).resolves.toBeNull();
  });

  it('rejects for a command that makes no text', async () => {
    add({ name: 'empty', description: 'x', prompt: () => '   ' });

    await expect(
      resolveAiCommandPrompt('empty', '', { scope: 'sql' }),
    ).rejects.toThrow('The command "/empty" has nothing to send');
  });

  it('reads what is typed after an MCP prompt as its arguments', () => {
    const declared = [{ name: 'page' }, { name: 'length' }];

    expect(parsePromptArguments(declared, 'the home page')).toEqual({
      page: 'the home page',
    });
    expect(parsePromptArguments(declared, 'length=short page="a b"')).toEqual({
      length: 'short',
      page: 'a b',
    });
    // A pair for an argument the prompt does not have is plain text.
    expect(parsePromptArguments(declared, 'x=1')).toEqual({ page: 'x=1' });
    expect(parsePromptArguments(declared, '  ')).toEqual({});
    expect(parsePromptArguments([], 'anything')).toEqual({});
  });
});

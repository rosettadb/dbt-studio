/**
 * The slash commands of the chat that live in the main process: the ones
 * extensions add from their main half, every skill (`/skill-name`) and the
 * prompts of the connected MCP servers (`/server:prompt`).
 *
 * A command here is a prompt: typing it sends the text it makes, in place
 * of what was typed. Commands that do something in the window (start a new
 * chat) are registered in the UI, next to these, and the chat lists both.
 */
import { listAvailableSkills } from '../skills/availableSkills';
import { MCPClientManager, type MCPPromptInfo } from '../mcp/mcpClientManager';

/** What a command knows about the chat it was typed in. */
export interface AiCommandContext {
  /** The kind of chat: `project`, `sql`, …. */
  scope: string;
  conversationId?: number;
  projectPath?: string;
  connectionId?: string;
  notebookId?: string;
  pageId?: string;
}

export interface AiCommand {
  /**
   * What is typed after the slash, lowercase: `explain-model`. Letters,
   * digits, `-`, `_` and `:`.
   */
  name: string;
  /** One line, shown in the menu that opens on `/`. */
  description: string;
  /** What comes after the name, shown in the menu: `<model name>`. */
  argumentHint?: string;
  /** The chats it is offered in. Without it: every chat. */
  scopes?: ReadonlyArray<string>;
  /**
   * The text that is sent to the assistant. `args` is what was typed after
   * the name.
   */
  prompt: (args: string, context: AiCommandContext) => string | Promise<string>;
}

/** A command as the chat lists it. */
export interface AiCommandInfo {
  name: string;
  description: string;
  argumentHint?: string;
  /** Who it is from: an extension, a skill, or an MCP server. */
  source: 'extension' | 'skill' | 'mcp';
}

const COMMAND_NAME = /^[a-z0-9][a-z0-9:_-]*$/;

const commands = new Map<string, AiCommand>();

/**
 * Adds a command. Returns the function that removes it again. A name that
 * is taken is refused.
 */
export const registerAiCommand = (command: AiCommand): (() => void) => {
  if (!COMMAND_NAME.test(command.name)) {
    throw new Error(
      `"${command.name}" is not a command name: use lowercase letters, digits, "-", "_" and ":"`,
    );
  }
  if (commands.has(command.name)) {
    throw new Error(`There already is a command "/${command.name}"`);
  }
  commands.set(command.name, command);
  return () => {
    if (commands.get(command.name) === command) commands.delete(command.name);
  };
};

/** The name a skill or a prompt gets as a command: no spaces, lowercase. */
const commandNameOf = (name: string): string =>
  name
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9:_-]+/g, '-')
    .replace(/^-+|-+$/g, '');

const skillCommand = (skill: {
  name: string;
  description: string;
}): AiCommand => ({
  name: commandNameOf(skill.name),
  description: skill.description,
  argumentHint: '[what to do with it]',
  prompt: (args) =>
    [
      `Load the skill "${skill.name}" with the loadSkill tool and follow its instructions.`,
      args.trim(),
    ]
      .filter(Boolean)
      .join('\n\n'),
});

/**
 * What was typed after an MCP prompt, as the arguments it declares:
 * `name=value` pairs (a value with spaces in double quotes), or else the
 * whole text as its first argument.
 */
export function parsePromptArguments(
  declared: MCPPromptInfo['arguments'],
  typed: string,
): Record<string, string> {
  const text = typed.trim();
  if (declared.length === 0 || !text) return {};

  const names = new Set(declared.map((argument) => argument.name));
  const pairs: Record<string, string> = {};
  const pairPattern = /([A-Za-z_][\w-]*)=("([^"]*)"|\S+)/g;
  let match = pairPattern.exec(text);
  while (match) {
    if (names.has(match[1])) pairs[match[1]] = match[3] ?? match[2];
    match = pairPattern.exec(text);
  }
  if (Object.keys(pairs).length > 0) return pairs;
  return { [declared[0].name]: text };
}

const mcpCommand = (serverId: string, prompt: MCPPromptInfo): AiCommand => ({
  name: commandNameOf(`${serverId}:${prompt.name}`),
  description: prompt.description || `Prompt "${prompt.name}" of ${serverId}`,
  argumentHint:
    prompt.arguments
      .map((argument) =>
        argument.required ? `<${argument.name}>` : `[${argument.name}]`,
      )
      .join(' ') || undefined,
  prompt: (args) =>
    MCPClientManager.getPrompt(
      serverId,
      prompt.name,
      parsePromptArguments(prompt.arguments, args),
    ),
});

type SourcedCommand = AiCommand & { source: AiCommandInfo['source'] };

/**
 * Every command of the main process a chat of this scope has. When two
 * have the same name the first one counts: an extension's command, then a
 * skill, then an MCP prompt.
 */
async function commandsOf(scope: string): Promise<SourcedCommand[]> {
  const fromExtensions: SourcedCommand[] = Array.from(commands.values())
    .filter((command) => !command.scopes || command.scopes.includes(scope))
    .map((command) => ({ ...command, source: 'extension' }));

  const fromSkills: SourcedCommand[] = (await listAvailableSkills(scope)).map(
    (skill) => ({ ...skillCommand(skill), source: 'skill' }),
  );

  const servers = MCPClientManager.listConnected();
  const promptsByServer = await Promise.all(
    servers.map((serverId) => MCPClientManager.listPrompts(serverId)),
  );
  const fromMcp: SourcedCommand[] = promptsByServer.flatMap((prompts, index) =>
    prompts.map((prompt) => ({
      ...mcpCommand(servers[index], prompt),
      source: 'mcp' as const,
    })),
  );

  const seen = new Set<string>();
  return [...fromExtensions, ...fromSkills, ...fromMcp].filter((command) => {
    if (!command.name || seen.has(command.name)) return false;
    seen.add(command.name);
    return true;
  });
}

/** What the menu on `/` lists for a chat, from the main process. */
export async function listAiCommands(scope: string): Promise<AiCommandInfo[]> {
  return (await commandsOf(scope)).map(
    ({ name, description, argumentHint, source }) => ({
      name,
      description,
      ...(argumentHint ? { argumentHint } : {}),
      source,
    }),
  );
}

/**
 * The text a command sends, or null when the chat has no command of that
 * name (what was typed is then an ordinary message). Rejects for a command
 * that makes no text.
 */
export async function resolveAiCommandPrompt(
  name: string,
  args: string,
  context: AiCommandContext,
): Promise<string | null> {
  const command = (await commandsOf(context.scope)).find(
    (candidate) => candidate.name === name.toLowerCase(),
  );
  if (!command) return null;
  const prompt = (await command.prompt(args, context))?.trim();
  if (!prompt) {
    throw new Error(`The command "/${name}" has nothing to send`);
  }
  return prompt;
}

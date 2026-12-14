/**
 * Tool discovery: an agent with many toolsets shows the model only a few
 * tools and an index of the rest. The model switches a toolset on with
 * `useTools` when a request needs it; only then are the definitions of its
 * tools part of the prompt. This keeps the cost of a large tool catalogue
 * at one line per toolset.
 *
 * It rests on `activeTools` of the AI SDK: every tool is given to the
 * agent, and `prepareStep` says which of them the model is offered in the
 * next step.
 */
import { tool } from 'ai';
import { z } from 'zod';
import type { AiToolContext, AiToolset } from '../agents/aiToolsets';

/** A set of tools the model is offered only after it asked for the set. */
export interface DeferredToolset {
  id: string;
  /** What the user calls the set, for the line of the call in the chat. */
  title?: string;
  /** One line that tells the model what the set is for. */
  description: string;
  /** The tools of the set, by name. */
  tools: Record<string, any>;
}

export interface ToolDiscovery {
  /**
   * Every tool: the ones that are always there, `useTools`, and those of
   * the deferred toolsets. Give all of them to the agent.
   */
  tools: Record<string, any>;
  /**
   * The index of the toolsets, for the agent's instructions. Empty when
   * there is nothing to switch on.
   */
  instructions: string;
  /**
   * The names of the tools the model is offered in its next step, for
   * `prepareStep`. Undefined when there is nothing to switch on: then
   * every tool is offered.
   */
  activeTools: () => string[] | undefined;
  /** The ids of the toolsets that are switched on. */
  activeToolsets: () => string[];
}

export const USE_TOOLS = 'useTools';

/**
 * Sets up discovery for one run of an agent.
 *
 * `initiallyActive` are the toolsets that are on from the start: the ones
 * the conversation switched on in an earlier turn.
 */
export function createToolDiscovery(options: {
  alwaysOn: Record<string, any>;
  deferred: ReadonlyArray<DeferredToolset>;
  initiallyActive?: ReadonlyArray<string>;
}): ToolDiscovery {
  const { alwaysOn } = options;
  // A set without tools has nothing to switch on.
  const deferred = options.deferred.filter(
    (toolset) => Object.keys(toolset.tools).length > 0,
  );
  if (deferred.length === 0) {
    return {
      tools: alwaysOn,
      instructions: '',
      activeTools: () => undefined,
      activeToolsets: () => [],
    };
  }

  const byId = new Map(deferred.map((toolset) => [toolset.id, toolset]));
  const active = new Set(
    (options.initiallyActive ?? []).filter((id) => byId.has(id)),
  );

  const useTools = tool({
    description:
      'Switch on toolsets from the "Toolsets" list of your instructions. The tools of a set can be called from your next step on, and stay on.',
    inputSchema: z.object({
      toolsets: z
        .array(z.string())
        .min(1)
        .describe('The ids of the toolsets to switch on'),
    }),
    execute: async ({ toolsets }) => {
      const known = toolsets.filter((id) => byId.has(id));
      const unknown = toolsets.filter((id) => !byId.has(id));
      known.forEach((id) => active.add(id));
      return {
        switchedOn: known.map((id) => {
          const toolset = byId.get(id)!;
          return {
            id,
            ...(toolset.title ? { title: toolset.title } : {}),
            tools: Object.keys(toolset.tools),
          };
        }),
        ...(unknown.length > 0
          ? { unknown, available: Array.from(byId.keys()) }
          : {}),
      };
    },
  });

  const index = deferred
    .map(
      (toolset) =>
        `- ${toolset.id}${active.has(toolset.id) ? ' (on)' : ''}: ${toolset.description} Tools: ${Object.keys(toolset.tools).join(', ')}`,
    )
    .join('\n');

  return {
    // The tools that are always there win over a deferred one of the same
    // name, so switching a set on never changes what a name means.
    tools: {
      ...Object.assign({}, ...deferred.map((toolset) => toolset.tools)),
      ...alwaysOn,
      [USE_TOOLS]: useTools,
    },
    instructions: `## Toolsets

More tools come in sets. The tools of a set cannot be called until the set is switched on with \`${USE_TOOLS}\`; they are there from your next step on and stay on for the rest of the conversation. Switch on only what the request needs, and do it before you tell the user that something cannot be done.

${index}`,
    activeTools: () => [
      ...Object.keys(alwaysOn),
      USE_TOOLS,
      ...deferred
        .filter((toolset) => active.has(toolset.id))
        .flatMap((toolset) => Object.keys(toolset.tools)),
    ],
    activeToolsets: () => Array.from(active),
  };
}

/**
 * Adds the tools on offer to what a `prepareStep` returns, so the agent's
 * next step sees the toolsets that were switched on in the meantime.
 */
export const withToolDiscovery =
  <ARGS, RESULT extends object>(
    discovery: ToolDiscovery,
    prepareStep: (args: ARGS) => Promise<RESULT> | RESULT,
  ) =>
  async (args: ARGS): Promise<RESULT & { activeTools?: string[] }> => {
    const prepared = await prepareStep(args);
    const activeTools = discovery.activeTools();
    return activeTools ? { ...prepared, activeTools } : prepared;
  };

/**
 * The toolsets extensions registered (`api.ai.tools.add`), built for a run
 * and ready to be deferred. A toolset that cannot build its tools is left
 * out.
 */
export async function deferAiToolsets(
  toolsets: ReadonlyArray<AiToolset>,
  context: AiToolContext,
): Promise<DeferredToolset[]> {
  const built = await Promise.all(
    toolsets.map(async (toolset): Promise<DeferredToolset | null> => {
      try {
        return {
          id: toolset.id,
          title: toolset.title,
          description:
            toolset.description ??
            toolset.tools.map((info) => info.description).join('; '),
          tools: await toolset.createTools(context),
        };
      } catch (error) {
        // eslint-disable-next-line no-console
        console.warn(
          `[toolDiscovery] The toolset ${toolset.id} is left out:`,
          error,
        );
        return null;
      }
    }),
  );
  return built.filter((toolset): toolset is DeferredToolset => !!toolset);
}

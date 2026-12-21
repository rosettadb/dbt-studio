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
  /**
   * How to use the set (rules, formats, the state of the project), for a
   * set whose tools cannot be used well from their descriptions alone.
   * `useTools` returns it when the set is switched on; a set that is on
   * from the start has it in the instructions (see `guidesOfActive`).
   */
  guide?: () => Promise<string> | string;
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
  /**
   * Makes toolsets switched on during the previous step executable in the
   * next step. For `prepareStep`.
   */
  activatePending?: () => void;
  /**
   * Switches on the sets of tools the model called anyway (a call that
   * failed validation never reaches the tool), so their definitions are
   * offered from the next step on. For `prepareStep`.
   */
  noteCalledTools?: (toolNames: ReadonlyArray<string>) => void;
}

export const USE_TOOLS = 'useTools';

/** The guide of a set, or '' when it has none or it cannot be built. */
const guideOf = async (toolset: DeferredToolset): Promise<string> => {
  if (!toolset.guide) return '';
  try {
    return (await toolset.guide()).trim();
  } catch {
    return '';
  }
};

/**
 * The guides of the sets that are switched on, for the instructions: a set
 * switched on in an earlier turn has no `useTools` result in this one.
 */
export async function guidesOfActive(
  deferred: ReadonlyArray<DeferredToolset>,
  discovery: ToolDiscovery,
): Promise<string> {
  const on = new Set(discovery.activeToolsets());
  const guides = await Promise.all(
    deferred
      .filter((toolset) => on.has(toolset.id))
      .map(async (toolset) => {
        const guide = await guideOf(toolset);
        return guide
          ? `## How to use ${toolset.title ?? toolset.id}\n\n${guide}`
          : '';
      }),
  );
  return guides.filter(Boolean).join('\n\n');
}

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
  // Sets whose guide the model has: given by useTools, or in the
  // instructions for a set that is on from the start (guidesOfActive).
  const guided = new Set(active);
  // Sets switched on or guided during the current step; promoted to active
  // and guided only on the next prepareStep so same-step tool calls cannot
  // bypass the guide or tool definitions.
  const pendingActive = new Set<string>();
  const pendingGuided = new Set<string>();
  // The set of each deferred tool. The tools that are always there win
  // over a deferred one of the same name.
  const setOfTool = new Map<string, DeferredToolset>();
  deferred.forEach((toolset) =>
    Object.keys(toolset.tools).forEach((name) => {
      if (!(name in alwaysOn) && !setOfTool.has(name)) {
        setOfTool.set(name, toolset);
      }
    }),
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
      known.forEach((id) => {
        pendingActive.add(id);
        pendingGuided.add(id);
      });
      const switchedOn = await Promise.all(
        known.map(async (id) => {
          const toolset = byId.get(id)!;
          const guide = await guideOf(toolset);
          return {
            id,
            ...(toolset.title ? { title: toolset.title } : {}),
            tools: Object.keys(toolset.tools),
            ...(guide ? { guide } : {}),
          };
        }),
      );
      return {
        switchedOn,
        ...(unknown.length > 0
          ? { unknown, available: Array.from(byId.keys()) }
          : {}),
      };
    },
  });

  // The model can call a tool of a set it never switched on: the AI SDK
  // runs any tool of the agent; activeTools only decides which definitions
  // the model is shown. It then guesses the parameters, and skips the
  // set's guide. Such a call is not run: the set is switched on and the
  // model is told to call again, with the guide.
  const guardedTool = (
    name: string,
    original: any,
    toolset: DeferredToolset,
  ) =>
    typeof original?.execute !== 'function'
      ? original
      : {
          ...original,
          execute: async (input: unknown, callOptions: unknown) => {
            if (
              active.has(toolset.id) &&
              (guided.has(toolset.id) || !toolset.guide)
            ) {
              return original.execute(input, callOptions);
            }
            const wasOn = active.has(toolset.id);
            pendingActive.add(toolset.id);
            pendingGuided.add(toolset.id);
            const guide = await guideOf(toolset);
            return {
              ok: false,
              error: wasOn
                ? `Read the guide of the ${toolset.title ?? toolset.id} tools first, then call ${name} again.`
                : `${name} was not run: the ${toolset.title ?? toolset.id} tools ("${toolset.id}") were not switched on, so their parameters were not known. They are switched on now: call ${name} again with the parameters of its definition.`,
              ...(guide ? { guide } : {}),
              // The chat shows this call as a grey "Loaded the … tools"
              // step, not as a failure.
              switchedOnToolset: toolset.title ?? toolset.id,
            };
          },
        };

  const deferredTools: Record<string, any> = {};
  setOfTool.forEach((toolset, name) => {
    deferredTools[name] = guardedTool(name, toolset.tools[name], toolset);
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
      ...deferredTools,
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
        .filter(
          (toolset) => active.has(toolset.id) || pendingActive.has(toolset.id),
        )
        .flatMap((toolset) => Object.keys(toolset.tools)),
    ],
    activeToolsets: () => Array.from(new Set([...active, ...pendingActive])),
    activatePending: () => {
      pendingActive.forEach((id) => active.add(id));
      pendingActive.clear();
      pendingGuided.forEach((id) => guided.add(id));
      pendingGuided.clear();
    },
    noteCalledTools: (toolNames) =>
      toolNames.forEach((name) => {
        const toolset = setOfTool.get(name);
        if (toolset) active.add(toolset.id);
      }),
  };
}

/** The names of the tools called in the steps so far (AI SDK steps). */
const calledToolNames = (args: unknown): string[] => {
  const steps = (args as { steps?: any[] } | undefined)?.steps ?? [];
  return steps.flatMap((step) =>
    [...(step?.toolCalls ?? []), ...(step?.content ?? [])]
      .filter(
        (part: any) =>
          part &&
          typeof part.toolName === 'string' &&
          (part.type === undefined ||
            part.type === 'tool-call' ||
            part.type === 'tool-error'),
      )
      .map((part: any) => part.toolName as string),
  );
};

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
    discovery.activatePending?.();
    discovery.noteCalledTools?.(calledToolNames(args));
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
          ...(toolset.guide ? { guide: () => toolset.guide!(context) } : {}),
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

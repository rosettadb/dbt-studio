import type { ProjectToolInfo } from './projectToolsets';
import type { ScreenAgentContext } from './screenAgents';

/**
 * One tool of a toolset: its name, a one-line description and whether it
 * only reads. A tool that only reads is offered in Ask mode.
 */
export type AiToolInfo = ProjectToolInfo;

/**
 * What a run is about, for building the tools of a toolset: the
 * conversation and what its screen has open.
 */
export type AiToolContext = Pick<
  ScreenAgentContext,
  'conversationId' | 'connectionId' | 'notebookId' | 'pageId'
> & {
  /**
   * Set when the Studio agent (the full-window AI workspace) builds the
   * tools. A toolset may give it more than the screen agents get.
   */
  studioAgent?: boolean;
};

/**
 * A set of tools an extension has for the assistant (the cells of a
 * notebook, the open SQL editor, the pages of Analytics). The extension
 * gives them to its own agent; registered, any other agent of Studio can
 * be given them too.
 */
export interface AiToolset {
  /** Prefixed with the extension's name: `sql.editor`. */
  id: string;
  /**
   * What the user calls the set: `Notebooks`. The chat says "Using
   * Notebooks" when the assistant switches the set on. Without it the chat
   * makes a name from the id.
   */
  title?: string;
  /**
   * One line that says what the set is for. An agent that shows the model
   * an index of toolsets in place of all their tools (the full-window
   * chat) lists the set with it. Without it: the descriptions of the
   * tools.
   */
  description?: string;
  /** Every tool `createTools` can return. */
  tools: AiToolInfo[];
  /** Builds the tools for a run, keyed by tool name. */
  createTools: (
    context: AiToolContext,
  ) => Promise<Record<string, any>> | Record<string, any>;
  /**
   * How to use the set (formats, rules, a workflow), for an agent that has
   * no prompt of its own for it: the Studio agent gets it when it switches
   * the set on. The screen's own agent keeps its prompt.
   */
  guide?: (context: AiToolContext) => Promise<string> | string;
}

const toolsets: AiToolset[] = [];

/**
 * Adds a toolset. Returns the function that takes it out again. An id or a
 * tool name that is already taken is refused.
 */
export function registerAiToolset(toolset: AiToolset): () => void {
  const taken = new Set(
    toolsets.flatMap((existing) => existing.tools.map((info) => info.name)),
  );
  const clash = toolset.tools.find((info) => taken.has(info.name));
  if (toolsets.some((existing) => existing.id === toolset.id) || clash) {
    throw new Error(
      clash
        ? `There already is an AI tool named "${clash.name}"`
        : `There already is an AI toolset "${toolset.id}"`,
    );
  }
  toolsets.push(toolset);
  return () => {
    const index = toolsets.indexOf(toolset);
    if (index >= 0) toolsets.splice(index, 1);
  };
}

/** The toolsets, in the order they were added. */
export const listAiToolsets = (): ReadonlyArray<AiToolset> => toolsets;

/** The names of the tools of a toolset that only read. */
export const readOnlyToolNames = (toolset: AiToolset): string[] =>
  toolset.tools.filter((info) => info.readOnly).map((info) => info.name);

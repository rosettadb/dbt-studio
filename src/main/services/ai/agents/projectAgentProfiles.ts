import type { BrowserWindow } from 'electron';
import type { ProjectToolInfo } from './projectToolsets';

/** What a profile gets to build the tools of one run. */
export interface ProjectAgentToolContext {
  projectPath: string;
  conversationId?: number;
  mainWindow?: BrowserWindow;
  /** Call after a tool wrote a project file. */
  onFileWritten?: (filePath: string) => void;
  /**
   * Set by the Studio agent (the full-window AI workspace). A profile may
   * give it more than the project agent gets; the project agent leaves it
   * unset.
   */
  studioAgent?: boolean;
}

/**
 * The pieces of the project agent's instructions that Studio builds, each
 * already formatted (or empty). A profile puts them into its own text.
 */
export interface ProjectAgentInstructionContext {
  /** `ask` is read-only (the chat's Ask mode); `code` may change things. */
  mode: 'ask' | 'code';
  projectPath?: string;
  /** Name of the project's instructions file (shown to the model). */
  projectContextFile: string;
  /** "## Active Database Connection" with the connection's facts. */
  connectionBlock: string;
  /** `<session_context>` of the open project. */
  sessionContextBlock: string;
  /** `<project_ai_context>`: the project's own instructions file. */
  projectContextBlock: string;
  /** The context blocks of the toolsets extensions added. */
  toolsetContextBlock: string;
  /** The user's skills. */
  skills: string;
  /** One `- name: description` line per read-only toolset tool. */
  toolsetReadOnlyLines: string;
  /** The tool-list sections of the toolsets. */
  toolsetSections: string;
  /** "### MCP Server Tools" with the connected MCP tools. */
  mcpToolsList: string;
}

/**
 * How the project agent (the assistant of the project screen) works in one
 * kind of project: the tools it gets and the instructions it runs with. The
 * dbt extension gives the profile of dbt projects. A project type without a
 * profile gets Studio's general instructions and the file tools.
 */
export interface ProjectAgentProfile {
  /**
   * The tools of this profile as AI settings list them and as the user
   * switches them on and off. A `readOnly` tool is offered in Ask mode.
   */
  tools: ProjectToolInfo[];
  /** Builds the tools for a project, keyed by tool name. */
  createTools: (context: ProjectAgentToolContext) => Record<string, any>;
  /** The tools when no project is open. */
  createUnboundTools?: () => Record<string, any>;
  /**
   * A tool listed in `tools` that the agent gets under another name: when
   * the user has `from` switched on, the tool named `to` is given.
   */
  toolAliases?: Readonly<Record<string, string>>;
  /** Names of the created tools that only read, for Ask mode. */
  readOnlyToolNames: ReadonlyArray<string>;
  /** The whole instructions text for a run. */
  buildInstructions: (context: ProjectAgentInstructionContext) => string;
}

const profiles = new Map<string, ProjectAgentProfile>();

/**
 * Sets the profile of a project type. Returns the function that removes it
 * again. One profile per project type.
 */
export function registerProjectAgentProfile(
  projectType: string,
  profile: ProjectAgentProfile,
): () => void {
  if (profiles.has(projectType)) {
    throw new Error(
      `The project agent already has a profile for "${projectType}" projects`,
    );
  }
  profiles.set(projectType, profile);
  return () => {
    if (profiles.get(projectType) === profile) profiles.delete(projectType);
  };
}

export const getProjectAgentProfile = (
  projectType: string | undefined,
): ProjectAgentProfile | undefined =>
  projectType === undefined ? undefined : profiles.get(projectType);

/** The tools of every profile, in the order the profiles were added. */
export const listProjectAgentProfileTools = (): ProjectToolInfo[] =>
  Array.from(profiles.values()).flatMap((profile) => profile.tools);

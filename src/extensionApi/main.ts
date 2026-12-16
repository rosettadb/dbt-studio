/**
 * Extension API for the main-process half of an extension.
 *
 * The main entry exports `activate(api)` and, optionally, `deactivate()`.
 * Everything registered through `api` is removed when the extension is
 * disabled, uninstalled or the app quits. For anything else the extension
 * creates (timers, child processes, sockets) it pushes a disposable onto
 * `api.subscriptions`, or cleans up in `deactivate()`.
 */
import type { BrowserWindow, IpcMainInvokeEvent, WebContents } from 'electron';
import type {
  Disposable,
  ExtensionConnectionDescriptor,
  ExtensionDescription,
  ExtensionLogger,
  FileDidSaveEvent,
} from './shared';
import type {
  Connection,
  QueryContext,
  TestResult,
} from '../connections/core/Connection.main';
import type { ConnectionDefinition } from '../connections/core/connectorRegistry.main';
import type {
  AiToolContext,
  AiToolInfo,
  AiToolset,
} from '../main/services/ai/agents/aiToolsets';
import type {
  ProjectAgentToolset,
  ProjectToolInfo,
} from '../main/services/ai/agents/projectToolsets';
import type {
  AiProviderContext,
  AiProviderDefinition,
  AiProviderEffort,
  AiProviderModel,
  AiProviderSdkModel,
  AiProviderSpeech,
  AiProviderTestPlan,
} from '../main/services/ai/providers/aiProviders';
import type { AiSpeechAudio } from '../types/aiSpeech';
import type {
  FactoryResetTarget,
  FactoryResetTargetProvider,
} from '../main/services/factoryResetTargets';
import type { ProjectAgentProfile } from '../main/services/ai/agents/projectAgentProfiles';
import type {
  ProjectTypeDefinition,
  ProjectTypeMain,
  ScaffoldInput,
} from '../types/projectTypes';
import type { SelectedFileEnhancer } from '../main/services/selectedFileEnhancers';
import type { AiSkill } from '../main/services/ai/skills/skillsRegistry';
import type {
  AiCommand,
  AiCommandContext,
} from '../main/services/ai/commands/aiCommands';
import type {
  AiAttachmentContent,
  AiAttachmentContext,
  AiAttachmentFile,
  AiAttachmentHandler,
} from '../main/services/ai/attachments/attachmentHandlers';
import type { MCPServerFileEntry } from '../types/backend';
import type {
  ScreenAgentContext,
  ScreenAgentFactory,
  ScreenAgentOptions,
  ScreenAgentToolCall,
} from '../main/services/ai/agents/screenAgents';

export type { AiToolContext, AiToolInfo, AiToolset };

export type {
  AiProviderContext,
  AiProviderDefinition,
  AiProviderEffort,
  AiProviderModel,
  AiProviderSdkModel,
  AiProviderSpeech,
  AiProviderTestPlan,
  AiSpeechAudio,
};

export type { AiSkill, AiCommand, AiCommandContext };

export type {
  AiAttachmentContent,
  AiAttachmentContext,
  AiAttachmentFile,
  AiAttachmentHandler,
};

/** An MCP server an extension adds (`api.ai.mcp.addServer`). */
export type AiMcpServer = MCPServerFileEntry;

export type { ProjectAgentProfile, ProjectAgentToolset, ProjectToolInfo };

export type {
  ScreenAgentContext,
  ScreenAgentFactory,
  ScreenAgentOptions,
  ScreenAgentToolCall,
};

export type { ConnectionDefinition, QueryContext, TestResult };

export type { FactoryResetTarget, FactoryResetTargetProvider };

export type { SelectedFileEnhancer };

export type { ProjectTypeDefinition, ProjectTypeMain, ScaffoldInput };

/**
 * A database an extension adds, main-process side: its facts
 * (`descriptor`) and how to reach it. `validate`, `test`, `query` and
 * `extractSchema` are required; see `ConnectionDefinition` for the rest.
 * The UI half adds the form and the icon with its own
 * `api.connections.register`.
 */
export type ExtensionConnection<Conn = any> = Omit<
  ConnectionDefinition<Conn>,
  'descriptor'
> & { descriptor: ExtensionConnectionDescriptor };

/**
 * Studio's own backend pieces, the same ones the extensions that ship with
 * Studio are built from: the connection and settings services, the JSON
 * store and the database, the agent runtime and the tool sets an agent can
 * be given, Studio's copies of the AI SDK and zod, the install queue, the
 * process adapter. The list is `src/extensionApi/studioMain/index.ts` plus
 * `src/extensionApi/shared.ts`.
 */
export type StudioMainApi = typeof import('./studioMain') &
  typeof import('./shared');

export interface ExtensionMainIpc {
  /**
   * Answers `api.ipc.invoke(channel, ...args)` from the UI half. Channel
   * names are global, so prefix them with the extension's name.
   */
  handle: (
    channel: string,
    handler: (event: IpcMainInvokeEvent, ...args: any[]) => unknown,
  ) => Disposable;
  /**
   * Sends an event to the UI half (`api.ipc.on(channel, ...)`). Goes to
   * every window unless `target` is given.
   */
  send: (channel: string, payload?: unknown, target?: WebContents) => void;
}

export interface ExtensionMainBridge {
  /**
   * Asks the UI half for something only the mounted UI knows (the text in an
   * open editor, the cells of an open notebook). The UI answers with
   * `api.bridge.handle(operation, ...)`. Rejects when no window answers
   * within `timeoutMs` (default 15 s).
   */
  request: <T = unknown>(
    operation: string,
    payload?: unknown,
    options?: { target?: WebContents; timeoutMs?: number },
  ) => Promise<T>;
}

export interface ExtensionMainWorkspace {
  /** Fires after a project file was written, by the editor or by an agent. */
  onDidSaveFile: (listener: (event: FileDidSaveEvent) => void) => Disposable;
}

/** Work an extension does while Studio starts, behind the splash screen. */
export interface StartupTask {
  id: string;
  /**
   * Runs once per app start, before the main window opens. `setMessage`
   * changes the line shown on the splash screen. A task that throws is
   * logged and does not stop Studio from starting.
   */
  run: (context: {
    setMessage: (message: string) => Promise<void>;
  }) => Promise<void>;
}

export interface ExtensionMainApi {
  readonly extension: ExtensionDescription;
  /** Disposed, last added first, when the extension is deactivated. */
  readonly subscriptions: Disposable[];
  readonly ipc: ExtensionMainIpc;
  readonly bridge: ExtensionMainBridge;
  readonly workspace: ExtensionMainWorkspace;
  readonly windows: {
    /** Studio's main window, or null while it is not open. */
    getMainWindow: () => BrowserWindow | null;
  };
  readonly startup: {
    addTask: (task: StartupTask) => Disposable;
  };
  /** Everything about the AI assistant. */
  readonly ai: {
    readonly providers: {
      /**
       * Adds a kind of AI provider: how the providers of one `type` are
       * run, listed and tested. The UI half adds the same type with
       * `api.ai.providers.add` for the Add AI Provider dialog. A type that
       * is already there is refused. A saved provider whose type nobody
       * added cannot be used until its extension is back.
       */
      add: (definition: AiProviderDefinition) => Disposable;
    };
    readonly agents: {
      /**
       * Adds the AI agent of a chat scope. The assistant a screen opens with
       * this `scope` runs the agent `factory` builds: it gets Studio's base
       * (model, MCP tools, skills, step limits) and the context of the run
       * (connection, open notebook or page, Ask or Code mode). One agent per
       * scope; `project` is Studio's own.
       */
      add: (
        scope: string,
        factory: ScreenAgentFactory,
        options?: ScreenAgentOptions,
      ) => Disposable;
      /**
       * Adds what this extension knows about the file the user has open,
       * when that file goes to an assistant as context: its kind, a summary,
       * what it depends on. The first enhancer that returns something is
       * used.
       */
      addFileContextEnhancer: (enhancer: SelectedFileEnhancer) => Disposable;
    };
    readonly tools: {
      /**
       * Makes a set of the extension's tools known to Studio: their names,
       * which of them only read, and how they are built for a run. The
       * extension gives them to its own agent from the same toolset; any
       * other agent of Studio can be given them too. An id or a tool name
       * that is already taken is refused.
       */
      add: (toolset: AiToolset) => Disposable;
    };
    readonly projectAgent: {
      /**
       * Gives the project agent (the assistant of the project screen) a set
       * of tools, with the text that tells it about them, a context block
       * for its instructions, and optionally a rule about which project
       * files may only be written with these tools.
       */
      addTools: (toolset: ProjectAgentToolset) => Disposable;
      /**
       * Says how the project agent works in one kind of project: the tools
       * it gets there and the instructions it runs with. One profile per
       * project type; a type without one gets Studio's general
       * instructions.
       */
      setProfile: (
        projectType: string,
        profile: ProjectAgentProfile,
      ) => Disposable;
    };
    readonly skills: {
      /**
       * Adds a skill: instructions the assistant loads only when a request
       * calls for them. It is offered in every chat, or with `scopes` only
       * in those chats, and the user can call it as `/name`. A skill of the
       * user with the same name is used in its place. A name that another
       * extension took is refused.
       */
      add: (skill: AiSkill) => Disposable;
    };
    readonly commands: {
      /**
       * Adds a slash command of the chat that sends a prompt: typing
       * `/name some text` sends what `prompt('some text', context)`
       * returns. Commands that act in the window are added from the UI half
       * (`api.ai.chat.commands.add`). A name that is taken is refused.
       */
      add: (command: AiCommand) => Disposable;
    };
    readonly attachments: {
      /**
       * Lets the user attach a kind of file to a chat message ("+" >
       * "Attach file"): `read` turns a picked file into text. The message
       * carries the start of the text; the assistant reads the rest in
       * parts with the `readAttachment` tool. The first handler registered
       * for a file extension reads those files. An id that is taken is
       * refused.
       */
      add: (handler: AiAttachmentHandler) => Disposable;
    };
    readonly mcp: {
      /**
       * Adds an MCP server to the ones Studio lists under Settings > AI >
       * MCP Servers, while the extension is on. The user can switch it off
       * there but not edit or remove it. An id that is taken is refused.
       */
      addServer: (serverId: string, server: AiMcpServer) => Disposable;
      /**
       * Says which program a local (stdio) MCP server is started with, in
       * place of the command in the server's saved entry. `resolve` runs
       * each time the server is started; undefined leaves the saved
       * command.
       */
      setServerCommand: (
        serverId: string,
        resolve: () => Promise<string | undefined> | string | undefined,
      ) => Disposable;
    };
  };
  readonly connections: {
    /**
     * Adds a database Studio can connect to: it can be saved, tested,
     * queried from the SQL Editor and Notebooks, and its tables show in the
     * Data tree. Studio's own databases register the same way. A type that
     * is already taken is refused. With dbt support in `integrations` (see
     * `DbtConnectionSupport` in `extensionApi/dbt.ts`) dbt projects can use
     * it too.
     */
    register: (connection: ExtensionConnection | Connection<any>) => Disposable;
    /**
     * Runs before a connection is deleted (a DuckLake instance comes as
     * `ducklake-<id>`). The deletion waits for the listener; a listener
     * that throws stops it and the user sees the message.
     */
    onWillDelete: (
      listener: (connectionId: string) => Promise<void> | void,
    ) => Disposable;
  };
  readonly projectTypes: {
    /**
     * Adds a kind of project, main-process side: what it is (`definition`,
     * the same object the UI half registers) and what it does (`main`):
     * writing a new project's files, reacting to its connection changing,
     * reading fields from its own config files, and recognizing a cloned or
     * imported folder as one. An id that is already taken is refused.
     */
    register: (
      definition: ProjectTypeDefinition,
      main: ProjectTypeMain,
    ) => Disposable;
  };
  readonly factoryReset: {
    /**
     * Names files and folders this extension keeps outside Studio's own
     * folders, so "Reset to factory settings" deletes them too. `provider`
     * runs when a reset starts; if it throws, the reset stops before
     * anything was deleted.
     */
    addTargets: (provider: FactoryResetTargetProvider) => Disposable;
  };
  /**
   * Studio's own backend pieces (see `StudioMainApi`). An installed
   * extension reads them here; an extension that ships with Studio imports
   * the same things from `src/extensionApi/studioMain/`.
   */
  readonly studio: StudioMainApi;
  /** A folder this extension may use for its own files. Created on demand. */
  readonly storagePath: string;
  readonly log: ExtensionLogger;
  readonly extensions: {
    /** What another extension's main `activate` returned, once it is active. */
    getExports: <T = unknown>(extensionId: string) => T | undefined;
  };
}

export interface ExtensionMainModule {
  activate: (api: ExtensionMainApi) => unknown | Promise<unknown>;
  deactivate?: () => void | Promise<void>;
}

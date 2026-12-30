/**
 * Extension API for the UI half of an extension.
 *
 * The renderer entry exports `activate(api)` and, optionally, `deactivate()`.
 * Every `add...` call returns a disposer and is also tracked by the host:
 * when the extension is disabled or uninstalled, everything it added is
 * removed. `activate` may return an object for dependants to read with
 * `api.extensions.getExports(id)`.
 */
import type React from 'react';
import type { NavigateFunction } from 'react-router-dom';
import type * as monaco from 'monaco-editor';
import type { AiProviderUi } from '../renderer/components/ai/providers/aiProviderUi';
import type { AiSpeechCapabilities } from '../types/aiSpeech';
import type { EditorTabState } from '../types/editor';
import type {
  FileOpenCloseEvent,
  FileSaveReason,
  FileWillSaveEvent,
  FileWillSaveParticipant,
} from '../extensionHost/renderer/documents.renderer';
import type { Project, SettingsType, Table } from '../types/backend';
import type {
  ProjectRunOption,
  ProjectType,
  ProjectTypeDefinition,
  ProjectTypeUi,
} from '../types/projectTypes';
import type {
  Disposable,
  ExtensionConnectionDescriptor,
  ExtensionDescription,
  ExtensionLogger,
  FileDidSaveEvent,
} from './shared';
import type {
  ConnectionFormProps,
  ConnectionUi,
} from '../connections/core/ui.renderer';
import type {
  FileViewDefinition,
  FileViewMatchContext,
  FileViewProps,
} from '../renderer/components/fileViews/types';
import type {
  TerminalPanelContext,
  TerminalPanelDefinition,
  TerminalPanelState,
} from '../renderer/components/terminal/panels/types';
import type {
  ChatCodeBlockProps,
  ChatCodeBlockRenderer,
  ChatCommand,
  ChatCommandContext,
  ChatContext,
  ChatEmptyState,
  ChatFileChangeDiscard,
  ChatHeaderAction,
  ChatHeaderMenuItem,
  ChatInputAction,
  ChatInputActionProps,
  ChatMessageAction,
  ChatMessageActionProps,
  ChatScope,
  ChatSendActionProps,
  ChatSidePanel,
  ChatToolCall,
  ChatToolCallRenderer,
  ChatToolCallSummary,
  ChatToolFileChange,
  ChatToolWidget,
  ChatToolWidgetProps,
} from '../renderer/components/chat/contributions/types';

export type { ConnectionFormProps, ConnectionUi };

// How a kind of AI provider shows (`api.ai.providers.add`).
export type {
  AiProviderApiKeyField,
  AiProviderBaseUrlField,
  AiProviderCardActionsProps,
  AiProviderErrorKind,
  AiProviderFormSectionProps,
  AiProviderFormState,
  AiProviderOfferedModel,
  AiProviderUi,
} from '../renderer/components/ai/providers/aiProviderUi';

export type { ProjectRunOption, ProjectTypeDefinition, ProjectTypeUi };

export type { AiSpeechCapabilities };

/**
 * A database an extension adds, UI side: its facts (`descriptor`, the same
 * as in the main half) and how it looks. `ui.icon` is an image URL;
 * `ui.Form` is the add / edit form (without one the database has no tile on
 * the add screen); `ui.sqlEditorInput` and `ui.listDetails` are optional.
 */
export interface ExtensionConnectionUi {
  descriptor: ExtensionConnectionDescriptor;
  ui: Omit<ConnectionUi<any>, 'type'>;
}

export type {
  ChatCodeBlockProps,
  ChatCodeBlockRenderer,
  ChatCommand,
  ChatCommandContext,
  ChatContext,
  ChatEmptyState,
  ChatFileChangeDiscard,
  ChatHeaderAction,
  ChatHeaderMenuItem,
  ChatInputAction,
  ChatInputActionProps,
  ChatMessageAction,
  ChatMessageActionProps,
  ChatScope,
  ChatSendActionProps,
  ChatSidePanel,
  ChatToolCall,
  ChatToolCallRenderer,
  ChatToolCallSummary,
  ChatToolFileChange,
  ChatToolWidget,
  ChatToolWidgetProps,
};

export type {
  EditorTabState,
  FileOpenCloseEvent,
  FileSaveReason,
  FileWillSaveEvent,
  FileWillSaveParticipant,
  FileViewDefinition,
  FileViewMatchContext,
  FileViewProps,
  TerminalPanelContext,
  TerminalPanelDefinition,
  TerminalPanelState,
};
export {
  Slot,
  useProjectMenuGroups,
  useProjectMenuItems,
  useSchemaViews,
  useSlot,
  useWorkspaceTabs,
} from '../extensionHost/renderer/contributions.renderer';
export { createExtensionIpc } from '../extensionHost/renderer/extensionIpc.renderer';
export type { ExtensionIpc } from '../extensionHost/renderer/extensionIpc.renderer';

/** An entry in the activity bar on the left. */
export interface NavigationItem {
  id: string;
  /** Route the item opens, for example `/app/sql`. */
  path: string;
  label: string;
  /** One line shown in the command palette. */
  description: string;
  icon: React.ComponentType<any>;
  testId?: string;
  /** `main` is the top group, `bottom` the group pinned to the bottom. */
  area?: 'main' | 'bottom';
  /** Position inside its area, lowest first. */
  order?: number;
  /**
   * Routes that show this item as the active one: the route itself and
   * anything below it. Defaults to `[path]`.
   */
  activePaths?: string[];
  /** Active only on exactly `path`, not on routes below it. */
  exact?: boolean;
  /** Greyed out when this returns false. */
  isEnabled?: (state: { hasProject: boolean }) => boolean;
  /**
   * A hook that returns where the item navigates to, when that is not always
   * `path` (for example "the page last visited in this area").
   */
  useTargetPath?: () => string;
}

/** A page under `/app`. */
export interface ScreenDefinition {
  id: string;
  /** Route paths relative to `/app`, for example `sql` or `notes/:id`. */
  paths: string[];
  Component: React.ComponentType;
  /** Relative paths that redirect to an absolute route. */
  redirects?: Array<{ from: string; to: string }>;
  /** Show the AI assistant button in the top bar on this screen. */
  assistant?: boolean;
}

/** A component placed into a named slot of an existing screen. */
export interface SlotContribution<P = any> {
  id: string;
  order?: number;
  Component: React.ComponentType<P>;
  /** Shown only when this returns true for the slot's props. */
  when?: (props: P) => boolean;
}

export interface DashboardCardContext {
  navigate: NavigateFunction;
  /** Opens the side panel, as the built-in cards do before navigating. */
  openSidebar: () => void;
  hasProjects: boolean;
}

/** A card on the Home screen. */
export interface DashboardCard {
  id: string;
  title: string;
  category: string;
  description: string;
  icon: React.ComponentType<any>;
  order?: number;
  /** Route opened on click. Ignored when `onSelect` is given. */
  path?: string;
  onSelect?: (context: DashboardCardContext) => void;
}

/** What a breadcrumb-bar action knows about the file shown in the editor. */
export interface EditorActionContext {
  /** The open file: `path`, `content`, `isModified`, ... */
  tab: EditorTabState;
  projectId?: string;
  projectPath: string;
  /** Monaco language id of the file, e.g. `sql`, `python`, `markdown`. */
  language: string;
}

/**
 * A button (or anything small) in the bar above the code editor, next to
 * the file's breadcrumb: "Run", "Preview", "Format".
 */
export interface EditorAction {
  id: string;
  order?: number;
  when: (context: EditorActionContext) => boolean;
  Component: React.ComponentType<EditorActionContext>;
}

/** One row of the project file tree, as row contributions see it. */
export interface FileTreeRow {
  /** Absolute path of the file or folder. */
  path: string;
  name: string;
  isFolder: boolean;
  /** Absolute path of the project the tree shows. */
  projectPath: string;
  /** Git status of the row, when it has uncommitted changes. */
  gitStatus?: string;
}

/** A button (or anything small) at the right end of matching tree rows. */
export interface FileTreeRowAction {
  id: string;
  order?: number;
  when: (row: FileTreeRow) => boolean;
  /** Renders the action; return null to show nothing for this row. */
  Component: React.ComponentType<FileTreeRow>;
}

/**
 * The icon of matching files in the project file tree, in place of the one
 * Studio picks from the file name. The first icon that matches a row wins.
 */
export interface FileTreeIcon {
  id: string;
  order?: number;
  when: (row: FileTreeRow) => boolean;
  /** Sized by the row: render the icon with `fontSize="inherit"`. */
  Component: React.ComponentType<FileTreeRow>;
}

/** What shows when the pointer rests on the name of a matching tree row. */
export interface FileTreeHoverPreview {
  id: string;
  when: (row: FileTreeRow) => boolean;
  Component: React.ComponentType<FileTreeRow>;
}

export interface ProjectMenuContext {
  project: Project;
  settings?: SettingsType;
}

/**
 * An entry in the dropdown of the Run button, in the top bar of the project
 * screen. Picking it makes it what the Run button runs; `onSelect` is called
 * when the user then presses Run.
 */
export interface ProjectMenuItem {
  id: string;
  /**
   * Position in the dropdown, lowest first, among all entries and groups
   * (`ProjectMenuGroup`) of all extensions.
   */
  order?: number;
  name: string;
  subTitle: string;
  icon: React.ComponentType;
  /** Shown only when Studio runs things on this machine. */
  localOnly?: boolean;
  /** Shown only when Studio runs things on Rosetta Cloud. */
  cloudOnly?: boolean;
  dividerBefore?: boolean;
  /** The projects that get the entry. Absent: every project. */
  when?: (project: Project) => boolean;
  /**
   * What the Run button runs until the user picks something else. The
   * first entry or option of the dropdown that says so wins.
   */
  isDefault?: boolean;
  onSelect: (context: ProjectMenuContext) => void;
  /**
   * A React hook: true while what this entry started is still running. The
   * Run button shows progress meanwhile, so nothing else is started on top
   * of it.
   */
  useIsBusy?: () => boolean;
  /**
   * Also offers the entry in the command palette under this id and label,
   * while it can be run.
   */
  command?: { id: string; label: string };
}

/**
 * Several entries of the Run button's dropdown that share state: the dbt
 * commands, which all use one command runner and one dialog. `Component`
 * is mounted while a matching project is open. It calls `children` with its
 * options on every render and renders what that returns, next to dialogs
 * of its own; it draws no button.
 */
export interface ProjectMenuGroup {
  id: string;
  /** Position of the whole group; see `ProjectMenuItem.order`. */
  order?: number;
  /** The projects that get the group. Absent: every project. */
  when?: (project: Project) => boolean;
  Component: React.ComponentType<{
    project: Project;
    children: (options: ProjectRunOption[]) => React.ReactNode;
  }>;
}

/**
 * An entry at the right end of the status bar at the bottom of the window
 * (a tool's version, for example).
 */
export interface StatusBarItem {
  id: string;
  /** Position, lowest first. Studio's own use 200, 300, 500. */
  order?: number;
  /**
   * Renders the entry with `StatusBarValue` (from `@rosetta/studio-api`), so
   * it looks like the others and gets its separator; return null to show
   * nothing (the tool is not installed).
   */
  Component: React.ComponentType;
}

/** The answers of the wizard's Details step. */
export interface NewProjectDetails {
  /** Folder of the new project. It may not exist yet. */
  projectPath: string;
  name: string;
  connectionId?: string;
}

/**
 * Something other than a blank project type that the New Project wizard can
 * start from, picked outside Studio (a catalog on a website): a card next to
 * the project types that opens the catalog. The link
 * `rosetta://<id of the source>/<id of the item>` on the website brings the
 * user back, to the wizard's Details step.
 */
export interface NewProjectSource<S = any> {
  /** Lowercase letters, digits and dashes: it is part of the link. */
  id: string;
  /** Position among the sources, which come after the project types. */
  order?: number;
  title: string;
  description: string;
  Icon: React.ComponentType<{ size?: number }>;
  /** What a click on the card does. */
  openCatalog: () => void;
  /** Name of the step that was done in the catalog. */
  stepLabel: string;
  /**
   * Reads the item of a link. Any website can open one, so the id may be
   * anything. Throw to refuse; what it returns must be plain data.
   */
  load: (itemId: string) => Promise<S>;
  /** The item's name, shown above the details. */
  nameOf: (selected: S) => string;
  /** Decides which connections the Details step offers. */
  projectType: (selected: S) => ProjectType;
  /** Creates the project and saves it in Studio. Throw to refuse. */
  create: (selected: S, details: NewProjectDetails) => Promise<Project>;
}

/** What a question of the first-run setup wizard gets. */
export interface SetupChoiceProps<S = any> {
  /** The answers of this item so far. */
  state: S;
  setState: (update: (previous: S) => S) => void;
  /**
   * Marks the question answered and opens the next one. With
   * `resetFollowing`, every question after this one counts as unanswered
   * again (the answer changed what they are about).
   */
  onDone: (options?: { resetFollowing?: boolean }) => void;
}

/** One question the first-run setup wizard asks. */
export interface SetupChoice<S = any> {
  id: string;
  /** Heading while the question is open. */
  title: (state: S) => string;
  /** Heading once it is answered. */
  doneTitle: string;
  /** The answer in a few words, shown next to the heading once answered. */
  summary: (state: S) => string;
  Component: React.ComponentType<SetupChoiceProps<S>>;
  /**
   * Shows a Continue button under the component. Without it the component
   * calls `onDone` itself when an answer is picked.
   */
  continueButton?: boolean;
}

/** One row of the wizard's install page. */
export interface SetupInstall {
  label: string;
  icon: React.ReactElement;
  /**
   * Installs what was chosen. `report.detail` says what is being installed
   * right now (and how far along, 0 to 100); `report.warning` is shown with
   * the finished row. Throw to fail the row; the user can retry it.
   */
  run: (report: {
    detail: (text: string, progress?: number) => void;
    warning: (text: string) => void;
  }) => Promise<{ version?: string; path?: string }>;
}

/**
 * Something the first-run setup wizard sets up: the questions it asks and
 * what it then installs. Studio installs Python first, then every item in
 * order.
 */
export interface SetupItem<S = any> {
  /** Also the key of its install row. */
  id: string;
  order?: number;
  initialState: S;
  /**
   * Runs once when the wizard opens, to fetch what the questions need (the
   * versions to offer). It puts what it fetched into the state itself.
   */
  load?: (setState: (update: (previous: S) => S) => void) => void;
  choices: SetupChoice<S>[];
  /** The install row for the answers, or null when nothing is installed. */
  install: (state: S) => SetupInstall | null;
  /**
   * The oldest Python 3 minor version the answers need (dbt 2.x: 11).
   * Studio installs a Python that is new enough before the items.
   */
  pythonRequirement?: (
    state: S,
  ) => { minMinor: number; neededBy: string } | null;
}

/** What a workspace tab's two parts get from the screen that hosts it. */
export interface WorkspaceTabProps<S = unknown> {
  /** The connection the screen is working on; null while none is picked. */
  connectionId: string | null;
  /** Name to show for the connection, when the screen knows one. */
  connectionName?: string;
  /**
   * What the tab keeps while the screen is open (for example the page that
   * is open). Shared by `Sidebar` and `Main`; reset to null when the
   * connection changes.
   */
  state: S | null;
  setState: (state: S | null) => void;
  /**
   * Call after the tab changed what the connection contains (created or
   * dropped a table), so the screen reloads its Data tree. Not every
   * screen gives one.
   */
  onSchemaChange?: () => void;
}

/**
 * A tab added to a screen that works on one connection (the SQL Editor,
 * Notebooks):
 * an entry in the screen's side panel tabs, what the side panel shows for
 * it, and what the main area shows while it is selected.
 */
export interface WorkspaceTab<S = any> {
  id: string;
  order?: number;
  label: string;
  icon: React.ComponentType<any>;
  Sidebar: React.ComponentType<WorkspaceTabProps<S>>;
  Main: React.ComponentType<WorkspaceTabProps<S>>;
  /** The AI assistant to use while this tab is selected. */
  assistant?: (state: S | null) => { scope: string; pageId?: string };
}

/** What a schema view gets from the screen that shows it. */
export interface SchemaViewProps {
  /** The connection the screen is working on. */
  connectionId: string;
  /** Name to show for the connection, when the screen knows one. */
  connectionName?: string;
  /** The schema the view was opened for. */
  schema: string;
  /** The tables of every schema of the connection, as the Data tree has them. */
  tables: Table[];
  /** Every schema of the connection, also the ones without tables. */
  schemaNames?: string[];
  /** True while the screen is loading the tables; `tables` is empty then. */
  isLoading: boolean;
  /** Why the tables could not be loaded, when the screen knows. */
  error: string | null;
  /** Closes the view's tab. */
  onClose: () => void;
  /**
   * Tells the screen the view now shows another schema (picked inside the
   * view), so its tab is named after that schema.
   */
  onSchemaChange?: (schema: string) => void;
}

/**
 * A view of one schema, added to a screen that works on one connection (the
 * SQL Editor): an entry in the right-click menu of every schema in the
 * screen's Data tree, a button at the end of each schema row, and what a tab
 * of its own shows after either is picked. Picking it again for the same
 * schema goes to the open tab.
 */
export interface SchemaView {
  /** Also the menu entry's test id: `schema-tree-menu-<id>`. */
  id: string;
  /** Position among the contributed menu entries, lowest first. */
  order?: number;
  /** Text of the menu entry. */
  label: string;
  /** Icon of the menu entry, the schema row button and the tab. */
  icon: React.ComponentType<any>;
  /** Fills the screen's main area; mounted anew every time it is opened. */
  Component: React.ComponentType<SchemaViewProps>;
}

/** Screens that accept workspace tabs. */
export const STUDIO_WORKSPACES = {
  sql: 'sql',
  notebooks: 'notebooks',
} as const;

/** Slots Studio's own screens offer. Props are what each contribution gets. */
export const STUDIO_SLOTS = {
  /** Under the file tree of the project screen. Props: `{ project }`. */
  projectExplorerFooter: 'project.explorer.footer',
  /**
   * Always mounted while the project screen is open; for dialogs. Props:
   * `{ project }`.
   */
  projectOverlays: 'project.overlays',
  /** Always mounted while Home is open; for dialogs. No props. */
  homeOverlays: 'home.overlays',
  /**
   * The ER Diagram tab of a DataLake instance page; the tab is shown only
   * when something is added here. Props: `{ instanceId, instanceName }`.
   */
  dataLakeInstanceErDiagram: 'datalake.instance.erDiagram',
  /**
   * The ER Diagram tab of a DataLake table page; the tab is shown only when
   * something is added here. Props: `{ instanceId, schemaName, tableName }`.
   */
  dataLakeTableErDiagram: 'datalake.table.erDiagram',
} as const;

/** A page in Settings, reachable at `/app/settings/<id>`. */
export interface SettingsPage {
  /** Url segment; must not clash with a built-in page. */
  id: string;
  label: string;
  description?: string;
  icon: React.ComponentType<any>;
  /** Group heading in the Settings side list. Defaults to `Extensions`. */
  category?: string;
  order?: number;
  Component: React.ComponentType;
}

/**
 * A React provider mounted around the whole app. Adding or removing one
 * remounts the app, so an extension that needs one should set
 * `requiresRestart` in its manifest.
 */
export interface AppProvider {
  id: string;
  order?: number;
  Component: React.ComponentType<{ children: React.ReactNode }>;
}

/**
 * A command the user can type into the CONSOLE panel of the project screen
 * (next to `git` and `python`, which are Studio's own).
 */
export interface ConsoleCommand {
  /** What the typed line starts with, for example `dbt`. Also the id. */
  id: string;
  /** Position in the list of allowed commands, lowest first. */
  order?: number;
  /**
   * The command line that is actually run for what the user typed: the
   * tool's real path in place of its name, in the folder it must run in.
   */
  resolve: (
    typed: string,
    context: { project: Project; settings?: SettingsType },
  ) => string;
}

export interface CommandDefinition {
  id: string;
  label: string;
  run: () => void | Promise<void>;
  /** Can be run by id but is not listed in the command palette. */
  hidden?: boolean;
}

export interface ExtensionRendererApi {
  readonly extension: ExtensionDescription;
  /** Disposed, last added first, when the extension is deactivated. */
  readonly subscriptions: Disposable[];
  readonly navigation: {
    addItem: (item: NavigationItem) => Disposable;
  };
  readonly screens: {
    add: (screen: ScreenDefinition) => Disposable;
  };
  readonly workspaceTabs: {
    /** `screenId` is one of `STUDIO_WORKSPACES`. */
    add: (screenId: string, tab: WorkspaceTab) => Disposable;
  };
  readonly schemaViews: {
    /**
     * `screenId` is one of `STUDIO_WORKSPACES`; only the SQL Editor shows
     * schema views so far.
     */
    add: (screenId: string, view: SchemaView) => Disposable;
  };
  readonly connections: {
    /**
     * Adds the UI of a database: its tile and form on the add-connection
     * screen, its icon and label in lists. The main half adds how to reach
     * it with its own `api.connections.register`. A type that is already
     * taken is refused.
     */
    register: (connection: ExtensionConnectionUi) => Disposable;
  };
  readonly slots: {
    /** Slot ids are published by the screen that owns the slot. */
    add: (slotId: string, contribution: SlotContribution) => Disposable;
  };
  readonly dashboard: {
    addCard: (card: DashboardCard) => Disposable;
  };
  readonly settings: {
    addPage: (page: SettingsPage) => Disposable;
  };
  readonly app: {
    addProvider: (provider: AppProvider) => Disposable;
  };
  readonly fileViews: {
    /**
     * Takes over how matching files are shown in the project editor. The
     * view with the highest `priority` whose `matches` accepts the tab wins.
     */
    add: (view: FileViewDefinition<any>) => Disposable;
  };
  readonly editor: {
    /** Adds a button to the bar above the code editor for matching files. */
    addAction: (action: EditorAction) => Disposable;
  };
  /**
   * The Monaco namespace all of Studio's editors share. Languages,
   * completion, formatting and hover providers registered on it apply to
   * every editor; each `register...` call returns a disposable, which the
   * extension pushes onto `api.subscriptions`.
   */
  readonly monaco: typeof monaco;
  readonly files: {
    /**
     * Runs before a project file is written. Return a string to change what
     * is written (a formatter); return nothing to leave it. A participant
     * that throws or takes longer than 3 s is skipped and the save goes on.
     */
    onWillSave: (participant: FileWillSaveParticipant) => Disposable;
    /** Runs after a project file was written, by the editor or by an agent. */
    onDidSave: (listener: (event: FileDidSaveEvent) => void) => Disposable;
    /** Runs when a file is opened in the project editor. */
    onDidOpen: (listener: (event: FileOpenCloseEvent) => void) => Disposable;
    /** Runs when a file's editor tab is closed. */
    onDidClose: (listener: (event: FileOpenCloseEvent) => void) => Disposable;
  };
  readonly fileTree: {
    addRowAction: (action: FileTreeRowAction) => Disposable;
    addHoverPreview: (preview: FileTreeHoverPreview) => Disposable;
    /** Replaces the icon of matching files (folders keep theirs). */
    addIcon: (icon: FileTreeIcon) => Disposable;
  };
  readonly projectMenu: {
    /** One entry in the dropdown of the project's Run button. */
    addItem: (item: ProjectMenuItem) => Disposable;
    /** Entries that share state, from a component that provides them. */
    addGroup: (group: ProjectMenuGroup) => Disposable;
  };
  readonly panels: {
    /** A tab in the bottom panel of the project screen. */
    add: (panel: TerminalPanelDefinition) => Disposable;
  };
  readonly commands: {
    /** A command in the command palette (Ctrl/Cmd+Shift+P). */
    add: (command: CommandDefinition) => Disposable;
  };
  readonly projectTypes: {
    /**
     * Adds a kind of project, UI side: what it is (`definition`, the same
     * object the main half registers) and its icon (`ui`). An id that is
     * already taken is refused. What its projects can run is added with
     * `projectMenu`.
     */
    register: (
      definition: ProjectTypeDefinition,
      ui: ProjectTypeUi,
    ) => Disposable;
  };
  readonly newProject: {
    /** Adds something to start from to the New Project wizard. */
    addSource: (source: NewProjectSource) => Disposable;
  };
  readonly setup: {
    /** Adds questions and an install row to the first-run setup wizard. */
    addItem: (item: SetupItem) => Disposable;
  };
  readonly console: {
    /** Lets the user run a tool from the CONSOLE panel by its name. */
    addCommand: (command: ConsoleCommand) => Disposable;
  };
  readonly statusBar: {
    /** An entry at the right end of the status bar. */
    addItem: (item: StatusBarItem) => Disposable;
  };
  /**
   * The AI assistant. The chat is Studio's; an extension adds to it. Every
   * contribution gets the `ChatContext` of the chat it shows in, and
   * leaves itself out of other chats with `when` (for example
   * `when: (chat) => chat.scope === 'sql'`).
   */
  readonly ai: {
    readonly providers: {
      /**
       * Says how a kind of AI provider shows: its entry in the Provider
       * Type list and its fields in the Add/Edit dialog, its card in the
       * settings, its image in the model picker of the chat, and the errors
       * the chat words differently. The main half adds the same `type` with
       * `api.ai.providers.add`.
       */
      add: (provider: AiProviderUi) => Disposable;
    };
    /**
     * Speech, done by the AI providers the user configured (a kind of
     * provider says it can with `speech` in its main-half definition). The
     * API key never reaches the window.
     */
    readonly speech: {
      /** What can be done right now. Ask again after the providers change. */
      capabilities: () => Promise<AiSpeechCapabilities>;
      /** The words of a recording (at most 25 MB). */
      transcribe: (
        audio: Blob,
        options?: { language?: string },
      ) => Promise<string>;
      /** A text (at most 4 000 characters), spoken: the audio to play. */
      synthesize: (text: string) => Promise<Blob>;
      /**
       * Asks the operating system for the microphone before the first
       * recording. False when the user has to allow it in the system
       * settings.
       */
      requestMicrophone: () => Promise<boolean>;
    };
    readonly chat: {
      /**
       * Says how the chat of one scope presents itself: its header badge,
       * when it cannot be used yet, and its text while empty. For the
       * extension that owns the screen whose chat uses the scope.
       */
      addScope: (scope: ChatScope) => Disposable;
      readonly header: {
        /** A button in the chat header, left of New Chat. */
        addAction: (action: ChatHeaderAction) => Disposable;
        /** An entry in the three-dots menu of the chat header. */
        addMenuItem: (item: ChatHeaderMenuItem) => Disposable;
      };
      readonly input: {
        /**
         * A button under the message input, left of Send, or in the place
         * of Send (`placement: 'send'`).
         */
        addAction: (action: ChatInputAction) => Disposable;
      };
      readonly commands: {
        /**
         * Adds a slash command that does something in the window: `/name`
         * in the message input runs it. A command that only sends a prompt
         * is added from the main half (`api.ai.commands.add`). When both
         * halves have a command of one name, this one runs.
         */
        add: (command: ChatCommand) => Disposable;
      };
      readonly message: {
        /** A button under a finished assistant message, next to Copy. */
        addAction: (action: ChatMessageAction) => Disposable;
      };
      readonly renderers: {
        /**
         * Renders the fenced code blocks of some languages in messages, in
         * place of Studio's code box.
         */
        addCodeBlock: (renderer: ChatCodeBlockRenderer) => Disposable;
        /**
         * Says how the calls of some tools show in the chat: the line, the
         * arguments and the result, and which project file a call wrote. A
         * tool without a renderer gets Studio's general display.
         */
        addToolCall: (renderer: ChatToolCallRenderer) => Disposable;
      };
      readonly widgets: {
        /**
         * Shows a component right under the finished calls of some tools,
         * without the user opening the call: a result as a table, a chart.
         * It is how the full-window chat (scope `studio`) shows what the
         * assistant did in place of a screen.
         */
        add: (widget: ChatToolWidget) => Disposable;
      };
      readonly panels: {
        /**
         * Adds a panel next to the conversation of the full-window chat,
         * with its button in the chat header.
         */
        add: (panel: ChatSidePanel) => Disposable;
      };
    };
  };
  readonly ipc: {
    /** Calls a handler the main half registered with `api.ipc.handle`. */
    invoke: <T = unknown>(channel: string, ...args: unknown[]) => Promise<T>;
    /** Listens to events the main half sends with `api.ipc.send`. */
    on: (channel: string, listener: (payload: any) => void) => Disposable;
  };
  readonly bridge: {
    /** Answers `api.bridge.request(operation, payload)` from the main half. */
    handle: (
      operation: string,
      handler: (payload: any) => unknown | Promise<unknown>,
    ) => Disposable;
  };
  readonly extensions: {
    /** What another extension's renderer `activate` returned. */
    getExports: <T = unknown>(extensionId: string) => T | undefined;
  };
  /** Small values kept in the window's local storage, private to the extension. */
  readonly storage: {
    get: <T = unknown>(key: string) => T | undefined;
    set: (key: string, value: unknown) => void;
    remove: (key: string) => void;
  };
  readonly log: ExtensionLogger;
}

export interface ExtensionRendererModule {
  activate: (api: ExtensionRendererApi) => unknown | Promise<unknown>;
  deactivate?: () => void | Promise<void>;
}

import type React from 'react';
import type { ConnectionInput, Project } from './backend';

/**
 * Project types (plan 95a). A project's type decides what Studio creates in
 * its folder, which connections it accepts and which parts of the project
 * workspace it shows. The type is stored only in Studio (`Project.type` in
 * database.json); the project folder has no marker file.
 *
 * - Definitions and lookups: src/shared/projectTypes.ts
 * - Main process (scaffold, connection changes, clone/import detection):
 *   src/main/services/projectTypes.service.ts
 * - Renderer (type icons):
 *   src/renderer/components/projectTypes/
 *
 * Screens, services and hooks never compare `project.type`; they read the
 * type's capabilities or go through those three modules.
 *
 * A type other than Analytics comes from an extension, which adds all three
 * parts with `api.projectTypes.register` in its main and UI halves.
 */

/**
 * The id of a project type: `analytics` (Studio's own), `dbt` (the dbt
 * extension's), or one another extension adds. A project saved without
 * `type` is a dbt project.
 */
export type ProjectType = string;

/** What the project workspace shows for a type. */
export interface ProjectTypeCapabilities {
  /** dbt commands, model buttons, dbt compile, Jinja and run code lenses. */
  dbt: boolean;
  /** Rosetta Raw / Staging / Incremental layer generation. */
  rosettaLayers: boolean;
  lineage: boolean;
  runHistory: boolean;
  /** Create Pipeline, local Runner and cloud log panels. */
  pipelines: boolean;
  /**
   * How a DuckLake instance is linked. false: through a saved DuckLake
   * connection, which dbt's profiles.yml needs. true: the instance itself
   * (`ducklake-<id>`), the way the SQL Editor and Notebooks query it.
   */
  datalakeAsInstance: boolean;
}

/** One checkbox in the New Project wizard's Include step. */
export interface ProjectTemplateItem {
  id: string;
  label: string;
  description: string;
  defaultOn: boolean;
  /** Another item that must be included for this one to apply. */
  requires?: string;
}

export interface ProjectTypeDefinition {
  id: ProjectType;
  /** Position in the New Project wizard, lowest first. */
  order?: number;
  /** Lower-case noun, e.g. "dbt project". */
  label: string;
  /** Title-case heading, e.g. "dbt Project". */
  title: string;
  /** One sentence for the wizard card. */
  description: string;
  capabilities: ProjectTypeCapabilities;
  /** Whether a saved connection of this type can be the project connection. */
  acceptsConnection: (connectionType: string) => boolean;
  templateItems: ProjectTemplateItem[];
}

export interface ScaffoldInput {
  projectPath: string;
  name: string;
  /** Ids of the ProjectTemplateItems the user kept. */
  include: string[];
  /** The project connection: a saved connection or `ducklake-<instanceId>`. */
  connectionId?: string;
}

/** What `readCloned` found in a cloned repository. */
export interface ClonedProject {
  /** The project root, which may be below the repository's root. */
  root: string;
  /** The connection the project's own files describe. */
  connectionInput?: ConnectionInput;
  /** Extra fields for the window (dbt: `dbtConnection`, `rosettaConnection`). */
  fields?: Record<string, unknown>;
}

/** A project that came from outside Studio, as its type's hooks see it. */
export interface ImportedProject {
  projectPath: string;
  /** The final, unique project name. */
  name: string;
  /** `clone`: from a repository. `folder`: a folder or an archive. */
  source: 'clone' | 'folder';
  /** A connection was picked for it already. */
  hasConnection: boolean;
}

/**
 * One thing the Run button of the top bar can run for a project: a dbt
 * command, a Rosetta layer generation, an entry an extension added. The
 * extension that owns it adds it with `api.projectMenu` (extensionApi).
 */
export interface ProjectRunOption {
  id: string;
  label: string;
  subTitle?: string;
  icon?: React.ReactNode;
  dividerBefore?: boolean;
  run: () => void;
  /** Given, the Run button is Stop while this option `isRunning`. */
  stop?: () => void;
  isRunning?: boolean;
  disabled?: boolean;
  /** Why the option can't run, or anything else worth a tooltip. */
  tooltip?: string;
  /**
   * What the Run button runs until the user picks something else. The
   * first option that says so wins.
   */
  isDefault?: boolean;
  /**
   * Runs apart from the others (a server that stays up): it does not keep
   * them from starting, and they do not keep it from starting. Without it,
   * while one option runs the others wait for it.
   */
  independent?: boolean;
}

/** Renderer side of one project type (components/projectTypes). */
export interface ProjectTypeUi {
  /** Type icon at `size` px. */
  Icon: React.ComponentType<{ size?: number }>;
}

/** Main-process behaviour of one project type (projectTypes.service.ts). */
export interface ProjectTypeMain {
  /** Write the new project's files. Runs before the project is saved. */
  scaffold(input: ScaffoldInput): Promise<void>;
  /** The project connection was set or changed. */
  onConnectionChanged(project: Project): Promise<void>;
  /** Extra fields read from the project's own files on every project read. */
  readConnectionFiles(project: Project): Promise<Partial<Project>>;
  /**
   * The project root inside `folder` when the folder holds a project of
   * this type (clone and import), else null.
   */
  detectRoot(folder: string): Promise<string | null>;

  // The rest is optional: what a type does when one of its projects comes
  // from outside Studio, or when its connection is edited.

  /**
   * The saved connection of the project was edited (not replaced): update
   * what the project's own files say about it, keeping what the user
   * changed in them. `errors` are shown to the user per project.
   */
  onConnectionEdited?(
    project: Project,
    connection: ConnectionInput,
  ): Promise<{ success: boolean; errors: string[] }>;
  /**
   * The project root inside an unpacked archive (ZIP, TAR) that is being
   * imported, else null.
   */
  findInArchive?(extractedFolder: string): Promise<string | null>;
  /**
   * A repository was cloned to `folder`: where the project is in it, and
   * the connection its own files describe, if any. Null when the folder
   * holds no project of this type. `fields` go to the window with the
   * result of the clone.
   */
  readCloned?(folder: string): Promise<ClonedProject | null>;
  /**
   * A cloned project is about to be named after its repository. Returns
   * the name to use (the type may also write it into its own files), or
   * undefined to use the repository's name as it is.
   */
  nameForClone?(
    projectPath: string,
    repositoryName: string,
  ): Promise<string | undefined>;
  /**
   * A folder is being imported as a project of this type. `errors` refuse
   * it; `name` replaces the folder's name as the project name.
   */
  inspectImported?(
    projectPath: string,
  ): Promise<{ errors: string[]; name?: string }>;
  /** An imported or cloned project has its final name; before it is saved. */
  prepareImported?(imported: ImportedProject): Promise<void>;
  /** The same, after the project was saved. */
  finishImported?(imported: ImportedProject): Promise<void>;
}

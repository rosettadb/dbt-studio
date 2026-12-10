/**
 * What the dbt extension offers other extensions. The dbt extension ships
 * with Studio and is always on, so these are there for every extension:
 *
 * ```ts
 * // main half
 * const dbt = api.extensions.getExports<DbtMainExports>(DBT_EXTENSION_ID);
 * // UI half
 * const dbt = api.extensions.getExports<DbtRendererExports>(DBT_EXTENSION_ID);
 * ```
 *
 * Read them when they are needed (inside a handler or a component), not at
 * the top of `activate`, unless the manifest lists `rosetta.dbt` in
 * `extensionDependencies`: without that, the dbt extension may start after
 * yours. `getExports` returns undefined while the dbt extension is not
 * running (it failed to start), so code that can do without dbt checks for
 * that and carries on.
 */
export const DBT_EXTENSION_ID = 'rosetta.dbt';

/**
 * The two dbt engines. They take the same commands, but:
 *
 * - `v1` is dbt Core on Python. An adapter is a Python package installed
 *   next to it (`dbt-postgres`, `dbt-snowflake`, ...), so any database with
 *   such a package can be used.
 * - `v2` is the Rust engine. Its adapters are built in and cannot be added
 *   to, so only the databases it ships with can be used.
 */
export type DbtEngine = 'v1' | 'v2';

/** The dbt Studio runs commands with, as it is right now. */
export interface DbtRuntime {
  /** Whether a dbt is installed. */
  installed: boolean;
  /** Null while no dbt is installed. */
  engine: DbtEngine | null;
  /** For example `1.10.4` or `2.0.0`. Null while no dbt is installed. */
  version: string | null;
  /** Absolute path of the `dbt` executable. Null while none is installed. */
  executablePath: string | null;
}

/** Whether one dbt adapter can be used with the installed dbt. */
export interface DbtAdapterSupport {
  /** The adapter, as `type:` in profiles.yml names it; null when unknown. */
  adapter: string | null;
  /** For example `PostgreSQL`. */
  displayName: string;
  /**
   * `supported`, `preview` or `experimental`: it can be used. `unsupported`:
   * the installed dbt has no such adapter (the `v2` engine has a fixed
   * set). `unknown`: the adapter could not be determined.
   */
  status: 'supported' | 'preview' | 'experimental' | 'unsupported' | 'unknown';
  /** False when dbt commands are refused for it on the installed dbt. */
  canExecute: boolean;
  /** One or two sentences for the user: why, and what to do about it. */
  notes: string;
}

/**
 * An extension that keeps files of its own in dbt projects. Every function
 * is optional and runs after the dbt extension's own step.
 */
export interface DbtProjectParticipant {
  /** A new dbt project's files are being written. */
  scaffold?: (input: { projectPath: string; name: string }) => Promise<void>;
  /**
   * The project's connection was set or changed: write what the project's
   * files say about it. `connection` is the saved connection's settings.
   */
  connectionChanged?: (project: any, connection: any) => Promise<void>;
  /** Extra fields of the project, read from its own files on every read. */
  readProjectFiles?: (projectPath: string) => Promise<Record<string, unknown>>;
  /**
   * The saved connection was edited: update the files, keeping what the
   * user changed in them. Returns one line per problem, for the user.
   */
  connectionEdited?: (project: any, connection: any) => Promise<string[]>;
  /** A project that came from outside Studio is about to be saved. */
  prepareImported?: (imported: {
    projectPath: string;
    name: string;
  }) => Promise<void>;
}

/** What a kind of connection means for dbt, with the installed dbt. */
export interface DbtConnectionSupportStatus {
  /** Whether dbt projects can use this kind of connection at all. */
  declared: boolean;
  /** Whether a dbt project on it can run commands right now. */
  usable: boolean;
  /** Its dbt adapter; null when `declared` is false. */
  adapterType: string | null;
  /** The adapter's Python package on the `v1` engine, when it has one. */
  adapterPackage: string | null;
  /**
   * The installed version of that package. Null when it is not installed,
   * and always null on the `v2` engine, whose adapters are built in.
   */
  installedPackageVersion: string | null;
  /** One or two sentences for the user: why, and what to do about it. */
  notes: string;
}

/** `api.extensions.getExports(DBT_EXTENSION_ID)` in the main process. */
export interface DbtMainExports {
  /** Version of this contract; raised when something is removed or changes. */
  apiVersion: 1;
  getRuntime: () => Promise<DbtRuntime>;
  /**
   * The dbt Python packages installed next to dbt, with their versions:
   * dbt itself (`dbt-core` or `dbt-oss`) and, on the `v1` engine, the
   * adapter packages (`dbt-postgres`, ...). On `v2` there are no adapter
   * packages: its adapters are built in.
   */
  getInstalledPackages: () => Promise<Record<string, string>>;
  /**
   * Whether an adapter can be used with the installed dbt, by its name
   * (`postgres`, `snowflake`, `duckdb`, ...). On `v1` every adapter can, as
   * long as its package is installed (see `getInstalledPackages`); on `v2`
   * only the built-in ones.
   */
  getAdapterSupport: (adapterType: string) => Promise<DbtAdapterSupport>;
  /**
   * What a kind of connection (`postgres`, or the type an extension
   * registered) means for dbt right now. `usable` is false with the reason
   * in `notes` when dbt projects cannot use it at all, when the installed
   * dbt has no adapter for it, or when its adapter package is not
   * installed.
   */
  getConnectionSupport: (
    connectionType: string,
  ) => Promise<DbtConnectionSupportStatus>;
  /**
   * The same for the adapter of a dbt project, which is taken from the
   * project's connection or its profiles.yml.
   */
  getProjectAdapterSupport: (projectPath: string) => Promise<DbtAdapterSupport>;
  /**
   * The names of the environment variables a dbt project's profiles.yml
   * reads (`env_var("...")`), sorted. Empty when it has no profiles.yml.
   */
  getProfileEnvVars: (
    projectPath: string,
  ) => Promise<Array<{ name: string; value?: string }>>;
  /**
   * Takes part in what happens to a dbt project's files: when it is
   * created, when its connection is set or edited, when it is cloned or
   * imported. The Rosetta CLI extension keeps the project's
   * `rosetta/main.conf` this way. Returns the disposable that takes the
   * participant out again.
   */
  addProjectParticipant: (participant: DbtProjectParticipant) => {
    dispose: () => void;
  };
  /**
   * The dbt tools of a dbt project for an AI agent, keyed by tool name:
   * `readDbtModel`, `writeDbtModel`, `runDbtCommand`, `listDbtModels`,
   * `getDbtLogs`. For the agent of a screen whose connection is also the
   * connection of a dbt project (the SQL Editor, Notebooks, Analytics), so
   * it can read that project's models. `mainWindow` is where the output of
   * a dbt command is shown.
   */
  createAgentTools: (
    projectPath: string,
    options?: { mainWindow?: unknown },
  ) => Record<string, any>;
}

/** `api.extensions.getExports(DBT_EXTENSION_ID)` in the UI half. */
export interface DbtRendererExports {
  /** Version of this contract; raised when something is removed or changes. */
  apiVersion: 1;
  /**
   * A React hook: the dbt runtime, kept up to date when dbt is installed,
   * switched or removed. Call it like any hook, in a component.
   */
  useRuntime: () => DbtRuntime;
  /**
   * Whether a file is dbt SQL: a `.sql` file in `models/`, `analyses/`,
   * `macros/`, `tests/` or `snapshots/` of a dbt project. dbt SQL is
   * compiled by dbt (or is a definition, not a query), so it is not run as
   * written. Any other `.sql` file is plain SQL.
   */
  isDbtSqlFile: (
    project: { path: string; type?: string },
    filePath: string,
  ) => boolean;
}

/** Writes references to values Studio provides when a dbt command runs. */
export interface DbtProfileRefs {
  /** `{{ env_var("db-<field>-<connection name>") }}` */
  env: (field: string) => string;
  /** The same, cast to an integer (a port). */
  envInt: (field: string) => string;
}

/**
 * What a database connection declares so dbt projects can use it. A driver
 * puts it on its own `api.connections.register` call, under the dbt
 * extension's id:
 *
 * ```ts
 * api.connections.register({
 *   descriptor: { type: 'clickhouse', displayName: 'ClickHouse', capabilities: { dbt: true } },
 *   validate, test, query, extractSchema,
 *   integrations: { [DBT_EXTENSION_ID]: dbtSupport },
 * });
 * ```
 *
 * It is a declaration only: the driver does not call the dbt extension and
 * works the same whether or not dbt is running. With it the database can be
 * the connection of a dbt project: Studio writes the project's profiles.yml
 * from it, keeps it up to date when the connection is edited, and
 * recognizes it when a dbt project is cloned or imported.
 */
export interface DbtConnectionSupport<Conn = any> {
  /**
   * The dbt adapter, as `type:` in profiles.yml names it (`clickhouse`).
   * On the `v2` engine the database can be used only if that engine has an
   * adapter of this name built in.
   */
  adapterType: string;
  /**
   * The Python package of the adapter for the `v1` engine
   * (`dbt-clickhouse`). The dbt extension installs it from PyPI on request.
   */
  adapterPackage?: string;
  /**
   * The `outputs.dev` object of the project's profiles.yml for this
   * connection. A secret is never written as a value: use `refs.env(field)`,
   * which writes `{{ env_var("db-<field>-<connection name>") }}`, and list
   * the field in the `envFields` of the connection's UI (or its `secrets`)
   * so Studio sets that variable before a dbt command runs.
   */
  toProfileOutput: (
    conn: Conn,
    refs: DbtProfileRefs,
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  /**
   * The other way round, for a dbt project that is cloned or imported: the
   * connection settings (without the name) for a profiles.yml output of
   * this adapter, or null when it cannot be read. Without this function a
   * cloned project gets no connection and the user picks one.
   */
  fromProfileOutput?: (
    output: Record<string, any>,
    context: {
      /** The profiles.yml being read. */
      profilesPath: string;
      /** The value of `{{ env_var("X") }}` when it is set, else the text as is. */
      resolveEnvVar: (value: unknown) => unknown;
    },
  ) => Partial<Conn> | null;
}

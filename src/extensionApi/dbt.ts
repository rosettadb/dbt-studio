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
   * The same for the adapter of a dbt project, which is taken from the
   * project's connection or its profiles.yml.
   */
  getProjectAdapterSupport: (projectPath: string) => Promise<DbtAdapterSupport>;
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
}

/**
 * What the Rosetta CLI extension offers other extensions. It ships with
 * Studio and is always on:
 *
 * ```ts
 * const rosetta = api.extensions.getExports<RosettaCliMainExports>(
 *   ROSETTA_CLI_EXTENSION_ID,
 * );
 * ```
 *
 * `getExports` returns undefined while the extension is not running.
 */
export const ROSETTA_CLI_EXTENSION_ID = 'rosetta.rosetta-cli';

/** The Rosetta CLI Studio manages, as it is right now. */
export interface RosettaCliRuntime {
  /** Whether the CLI is installed and its binary is still on disk. */
  installed: boolean;
  version: string | null;
  /** Absolute path of the `rosetta` binary, when installed. */
  executablePath: string | null;
}

/** What the CLI has for one kind of database (its `dbType`). */
export interface RosettaCliDatabaseCapabilities {
  /** `dedicated`: the CLI reads it its own way. `generic`: through plain JDBC. */
  extract: 'dedicated' | 'generic';
  /** Whether the CLI can create and change tables there (a transfer target). */
  apply: boolean;
  /** The kinds of database its column types can be translated into. */
  translatesTo: string[];
  transferDialect: 'dedicated' | 'default';
  /** The CLI's drivers for it, by the file they have in its drivers folder. */
  drivers: Array<{ name: string; file: string; bundled: boolean }>;
}

/** A source and target the CLI can copy data between. */
export interface RosettaCliTransferPair {
  source: string;
  target: string;
  /** Run end to end against real databases by the CLI's own tests. */
  verified: boolean;
}

/**
 * What the installed CLI says it can do: the answer of `rosetta
 * capabilities`, as the CLI prints it (its `docs/markdowns/capabilities.md`).
 * The CLI only ever adds fields; `schemaVersion` is raised when one changes.
 */
export interface RosettaCliCapabilities {
  schemaVersion: number;
  /** The CLI's own version, which may differ from the release tag Studio installed. */
  version: string;
  commands: string[];
  /** Options that were added over time, e.g. `transferProgressJson`. */
  features: Record<string, boolean>;
  databases: Record<string, RosettaCliDatabaseCapabilities>;
  transfer: { pairs: RosettaCliTransferPair[] };
  driversFolder: { path: string | null; installed: string[] };
}

export interface RosettaCliRunOptions {
  /** The folder the CLI runs in: its `main.conf` and model folders. */
  cwd: string;
  /** Added to Studio's own environment for this run. */
  env?: Record<string, string>;
  /** Every line the CLI prints, as it arrives. */
  onLine?: (line: string, stream: 'stdout' | 'stderr') => void;
}

/** A CLI command that is running. */
export interface RosettaCliRun {
  /**
   * Resolves when the CLI ended. `code` is its exit code, null when it was
   * stopped or could not be started; `error` says why it could not.
   */
  result: Promise<{ code: number | null; stopped: boolean; error?: string }>;
  /** Stops the CLI. Does nothing once it ended. */
  stop: () => void;
}

/** `api.extensions.getExports(ROSETTA_CLI_EXTENSION_ID)` in the main process. */
export interface RosettaCliMainExports {
  /** Version of this contract; raised when something is removed or changes. */
  apiVersion: 1;
  getRuntime: () => Promise<RosettaCliRuntime>;
  /**
   * What the installed CLI can do. Null when no CLI is installed, or the
   * installed one is too old to say (it has no `capabilities` command):
   * what depends on it is then not offered. Asked of the CLI once per
   * installed version.
   */
  getCapabilities: () => Promise<RosettaCliCapabilities | null>;
  /**
   * Runs after a CLI version was installed or removed. Returns the function
   * that stops listening.
   */
  onDidChangeRuntime: (listener: () => void) => () => void;
  /**
   * Runs the installed CLI with `args` (`['extract', '-s', 'source']`).
   * Rejects when no CLI is installed.
   */
  run: (
    args: string[],
    options: RosettaCliRunOptions,
  ) => Promise<RosettaCliRun>;
}

/** Writes references to values Studio provides when the CLI runs. */
export interface RosettaConfRefs {
  /** `${db-<field>-<connection name>}` */
  ref: (field: string) => string;
}

/**
 * What a database connection declares so the Rosetta CLI can reach it. A
 * driver puts it on its own `api.connections.register` call, next to its
 * dbt support:
 *
 * ```ts
 * integrations: {
 *   [DBT_EXTENSION_ID]: dbtSupport,
 *   [ROSETTA_CLI_EXTENSION_ID]: rosettaSupport,
 * }
 * ```
 *
 * It is used for the `rosetta/main.conf` of a dbt project. Without it the
 * project's main.conf gets an entry with an empty URL, and the Rosetta
 * layers cannot be generated for that database.
 */
export interface RosettaConnectionSupport<Conn = any> {
  /**
   * The JDBC URL of the connection. A secret is never written as a value:
   * use `refs.ref(field)`, which writes `${db-<field>-<connection name>}`.
   */
  toJdbcUrl: (conn: Conn, refs: RosettaConfRefs) => string;
}

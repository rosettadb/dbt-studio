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

/** `api.extensions.getExports(ROSETTA_CLI_EXTENSION_ID)` in the main process. */
export interface RosettaCliMainExports {
  /** Version of this contract; raised when something is removed or changes. */
  apiVersion: 1;
  getRuntime: () => Promise<RosettaCliRuntime>;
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

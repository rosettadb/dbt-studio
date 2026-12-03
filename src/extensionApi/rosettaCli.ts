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

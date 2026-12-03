import type { ExtensionMainApi } from '../../../extensionApi/main';
import {
  DBT_EXTENSION_ID,
  type DbtMainExports,
} from '../../../extensionApi/dbt';
import {
  ROSETTA_CLI_EXTENSION_ID,
  type RosettaCliMainExports,
} from '../../../extensionApi/rosettaCli';

/** Where a tool Studio installs is, and which version it is. */
export interface StudioToolFacts {
  path?: string;
  version?: string;
}

let extensions: ExtensionMainApi['extensions'] | null = null;

/** Called once in `activate`. */
export const bindStudioTools = (api: ExtensionMainApi): void => {
  extensions = api.extensions;
};

/**
 * dbt and the Rosetta CLI as their extensions report them right now. A
 * tool that is not installed, or whose extension is not running, has no
 * path: a pipeline step that needs it then fails like any missing tool.
 */
export const getDbtAndRosettaTools = async (): Promise<{
  dbt: StudioToolFacts;
  rosetta: StudioToolFacts;
}> => {
  const [dbt, rosetta] = await Promise.all([
    extensions?.getExports<DbtMainExports>(DBT_EXTENSION_ID)?.getRuntime(),
    extensions
      ?.getExports<RosettaCliMainExports>(ROSETTA_CLI_EXTENSION_ID)
      ?.getRuntime(),
  ]);
  return {
    dbt: {
      path: dbt?.executablePath ?? undefined,
      version: dbt?.version ?? undefined,
    },
    rosetta: {
      path: rosetta?.executablePath ?? undefined,
      version: rosetta?.version ?? undefined,
    },
  };
};

/**
 * The environment variables a project's profiles.yml reads, as the dbt
 * extension finds them. None while the dbt extension is not running.
 */
export const getProfileEnvVars = async (
  projectPath: string,
): Promise<Array<{ name: string; value?: string }>> =>
  (await extensions
    ?.getExports<DbtMainExports>(DBT_EXTENSION_ID)
    ?.getProfileEnvVars(projectPath)) ?? [];

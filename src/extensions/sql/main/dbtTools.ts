import type { ExtensionMainApi } from '../../../extensionApi/main';
import {
  DBT_EXTENSION_ID,
  type DbtMainExports,
} from '../../../extensionApi/dbt';

let extensions: ExtensionMainApi['extensions'] | null = null;

/** Called once in `activate`. */
export const bindDbtTools = (api: ExtensionMainApi): void => {
  extensions = api.extensions;
};

/**
 * The dbt tools of the dbt project a connection belongs to, from the dbt
 * extension. None while the dbt extension is not running: the agent of
 * the SQL Editor then works without them.
 */
export const createDbtTools = (
  projectPath: string,
  _onFileWritten?: undefined,
  mainWindow?: unknown,
): Record<string, any> =>
  extensions
    ?.getExports<DbtMainExports>(DBT_EXTENSION_ID)
    ?.createAgentTools(projectPath, { mainWindow }) ?? {};

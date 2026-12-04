import type { ExtensionMainApi } from '../../../extensionApi/main';
import {
  DBT_EXTENSION_ID,
  type DbtMainExports,
  type DbtRuntime,
} from '../../../extensionApi/dbt';

let extensions: ExtensionMainApi['extensions'] | null = null;

/** Called once in `activate`. */
export const bindDbtApi = (api: ExtensionMainApi): void => {
  extensions = api.extensions;
};

/**
 * The dbt of the dbt extension, asked for when it is needed. Undefined
 * while the dbt extension is not running.
 */
export const getDbtRuntime = async (): Promise<DbtRuntime | undefined> =>
  extensions?.getExports<DbtMainExports>(DBT_EXTENSION_ID)?.getRuntime();

import type { ExtensionRendererApi } from '../../../extensionApi/renderer';
import {
  DBT_EXTENSION_ID,
  type DbtRendererExports,
  type DbtRuntime,
} from '../../../extensionApi/dbt';

let extensions: ExtensionRendererApi['extensions'] | null = null;

/** Called once in `activate`. */
export const bindDbtApi = (api: ExtensionRendererApi): void => {
  extensions = api.extensions;
};

const NO_DBT: DbtRuntime = {
  installed: false,
  engine: null,
  version: null,
  executablePath: null,
};
const useNoRuntime = (): DbtRuntime => NO_DBT;

/**
 * The dbt of the dbt extension. dbt Charts depends on the dbt extension,
 * which is therefore running whenever this is called.
 */
export const useDbtRuntime = (): DbtRuntime => {
  const useRuntime =
    extensions?.getExports<DbtRendererExports>(DBT_EXTENSION_ID)?.useRuntime ??
    useNoRuntime;
  return useRuntime();
};

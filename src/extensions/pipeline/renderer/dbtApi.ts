import type { ExtensionRendererApi } from '../../../extensionApi/renderer';
import {
  DBT_EXTENSION_ID,
  type DbtRendererExports,
} from '../../../extensionApi/dbt';

let extensions: ExtensionRendererApi['extensions'] | null = null;

/** Called once in `activate`. */
export const bindDbtApi = (api: ExtensionRendererApi): void => {
  extensions = api.extensions;
};

const useNoRuntime = () => null;

/**
 * Whether the installed dbt is the Rust engine (dbt Core v2), which
 * pipeline runs do not support yet. Asked from the dbt extension, which
 * ships with Studio and is always on; false while it is not running.
 */
export const useIsDbtV2 = (): boolean => {
  const useRuntime =
    extensions?.getExports<DbtRendererExports>(DBT_EXTENSION_ID)?.useRuntime ??
    useNoRuntime;
  return useRuntime()?.engine === 'v2';
};

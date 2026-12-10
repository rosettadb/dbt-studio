import type { ExtensionRendererApi } from '../../../../extensionApi/renderer';
import {
  DBT_EXTENSION_ID,
  type DbtRendererExports,
} from '../../../../extensionApi/dbt';

let extensions: ExtensionRendererApi['extensions'] | null = null;

/** Called once in `activate`. */
export const bindDbtApi = (api: ExtensionRendererApi): void => {
  extensions = api.extensions;
};

/**
 * Whether a project file is SQL that runs as written, like a query in a
 * database console: any `.sql` file, except dbt SQL. Which files are dbt
 * SQL (a model is compiled by dbt first, a macro is not a query) is asked
 * from the dbt extension; while it is not running every `.sql` file is
 * plain SQL.
 */
export const runsAsWritten = (
  project: { path: string; type?: string },
  filePath?: string,
): boolean =>
  !!filePath?.endsWith('.sql') &&
  !extensions
    ?.getExports<DbtRendererExports>(DBT_EXTENSION_ID)
    ?.isDbtSqlFile(project, filePath);

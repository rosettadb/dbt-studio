import { isInside, path } from '../../../../extensionApi/studio/path';
import { projectTypeOf } from '../../../../extensionApi/studio/projectTypes';

/**
 * What a `.sql` file of a dbt project is, by the folder it sits in:
 * - `dbt`: models/ and analyses/, dbt Jinja SQL compiled by dbt before it runs
 * - `definition`: macros/, tests/ and snapshots/, dbt definitions that are
 *   not queries, so they get no run controls
 * - `plain`: anywhere else, plain SQL run as written
 */
export type SqlFileKind = 'dbt' | 'definition' | 'plain';

const isInProjectFolder = (
  projectPath: string,
  filePath: string,
  folders: string[],
) =>
  folders.some((folder) => isInside(path.join(projectPath, folder), filePath));

export const sqlFileKindOf = (
  projectPath: string,
  filePath: string,
): SqlFileKind => {
  if (isInProjectFolder(projectPath, filePath, ['models', 'analyses'])) {
    return 'dbt';
  }
  if (
    isInProjectFolder(projectPath, filePath, ['macros', 'tests', 'snapshots'])
  ) {
    return 'definition';
  }
  return 'plain';
};

/**
 * Whether a file is dbt SQL: a `.sql` file in one of the dbt folders of a
 * project with dbt. Anything else is plain SQL, which is the SQL Editor
 * extension's to run.
 */
export const isDbtSqlFile = (
  project: { path: string; type?: string },
  filePath: string,
): boolean =>
  filePath.endsWith('.sql') &&
  projectTypeOf(project).capabilities.dbt &&
  sqlFileKindOf(project.path, filePath) !== 'plain';

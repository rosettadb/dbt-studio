import { isInside, path } from '../../../../extensionApi/studio/path';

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

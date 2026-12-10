// What Studio writes into and reads from a dbt project for its connection:
// profiles.yml (the dbt extension) and rosetta/main.conf (the Rosetta CLI
// extension). This code lived in ConnectorsService and yamlPartialUpdate
// before; the tests of this folder call it through here, under the names it
// had, so they keep pinning the same outputs.
import ConnectorsService from '../../../../src/main/services/connectors.service';
import {
  getProjectTypeMain,
  registerProjectTypeMain,
} from '../../../../src/main/services/projectTypeMains';
import type { ConnectionInput, Project } from '../../../../src/types/backend';
import { dbtProjectTypeMain } from '../../../../src/extensions/dbt/main/dbtProjectTypeMain';
import {
  generateProfilesYml,
  toDbtConnection,
  updateProfilesYml,
} from '../../../../src/extensions/dbt/main/project/dbtProfiles';
import { addProjectParticipant } from '../../../../src/extensions/dbt/main/project/projectParticipants';
import {
  generateJdbcUrl,
  generateRosettaYml,
  toRosettaConnection,
  updateMainConf,
} from '../../../../src/extensions/rosetta-cli/main/project/mainConf';
import { mainConfParticipant } from '../../../../src/extensions/rosetta-cli/main/project/mainConfParticipant';

// What a dbt project does reaches Studio the way the dbt extension adds it,
// and the Rosetta CLI extension takes part in a dbt project's files, as in
// the running app.
if (!getProjectTypeMain('dbt')) {
  registerProjectTypeMain('dbt', dbtProjectTypeMain);
}
addProjectParticipant(mainConfParticipant);

export {
  generateJdbcUrl,
  generateProfilesYml,
  generateRosettaYml,
  updateMainConf,
  updateProfilesYml,
};
export const mapToDbtConnection = toDbtConnection;
export const mapToRosettaConnection = async (
  conn: ConnectionInput,
  project: Project,
) => toRosettaConnection(conn, project);

/**
 * Writes the project's profiles.yml and main.conf from its connection, and
 * returns the project with its two connections as the old function did.
 */
export const loadConfigurations = async (
  projectId: string,
): Promise<Project> => {
  await dbtProjectTypeMain.onConnectionChanged({ id: projectId } as Project);
  const project = (await ConnectorsService.getProjectById(projectId))!;
  if (!project.connectionId) return project;
  const connection = (await ConnectorsService.loadConnections(true)).find(
    (c) => c.id === project.connectionId,
  )!;
  return {
    ...project,
    rosettaConnection: {
      ...toRosettaConnection(connection.connection, project),
      name: project.name,
    },
    dbtConnection: toDbtConnection(connection.connection),
  };
};

/** The connections a project folder's own files describe. */
export const parseProjectConnectionFiles = async (
  projectPath: string,
): Promise<{
  dbtConnection?: unknown;
  rosettaConnection?: unknown;
  connectionInput?: ConnectionInput;
}> => {
  const cloned = await dbtProjectTypeMain.readCloned!(projectPath);
  const result: Record<string, unknown> = {};
  const fields = cloned?.fields ?? {};
  if (fields.dbtConnection) result.dbtConnection = fields.dbtConnection;
  if (cloned?.connectionInput) result.connectionInput = cloned.connectionInput;
  if (fields.rosettaConnection) {
    result.rosettaConnection = fields.rosettaConnection;
  }
  return result;
};

/** Updates both files after the connection was edited. */
export const updateProjectConfigFiles = async (
  projectPath: string,
  projectName: string,
  connection: ConnectionInput,
) =>
  dbtProjectTypeMain.onConnectionEdited!(
    { path: projectPath, name: projectName } as Project,
    connection,
  );

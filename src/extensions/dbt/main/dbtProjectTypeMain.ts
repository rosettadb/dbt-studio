import fs from 'fs';
import path from 'path';
import type { ProjectTypeMain } from '../../../extensionApi/main';
import ConnectorsService from '../../../extensionApi/studioMain/connectorsService';
import {
  getDbtConnector,
  requireDbtConnector,
} from '../../../extensionApi/studioMain/dbtConnectors';
import { DBT_TEMPLATE_FOLDERS_ITEM } from '../shared/dbtProjectType';
import {
  PartialUpdateError,
  generateProfilesYml,
  mapDBTConnectionToConnectionInput,
  parseProfilesYml,
  updateProfilesYml,
} from './project/dbtProfiles';
import {
  copyDbtTemplateFiles,
  createDbtTemplateFolderStructure,
  findDbtProjectDirectory,
  findDbtProjectPath,
  findDbtProjectRoot,
  setDbtProjectName,
  updateProfilesYmlProjectName,
  validateDbtProject,
} from './project/dbtProjectFiles';
import {
  eachParticipant,
  listProjectParticipants,
} from './project/projectParticipants';

// Folder names a project is not named after: the name in dbt_project.yml
// is used instead.
const isGenericFolderName = (folderName: string): boolean =>
  folderName === 'my_new_project' ||
  folderName === 'my_dbt_project' ||
  folderName.startsWith('dbt_project');

/** The profiles.yml of a project folder as a dbt connection, if it has one. */
const readDbtConnection = async (projectPath: string) => {
  const profilesPath = path.join(projectPath, 'profiles.yml');
  if (!fs.existsSync(profilesPath)) return undefined;
  return (await parseProfilesYml(profilesPath)) ?? undefined;
};

/** The fields the participants read from a project folder. */
const readParticipantFields = async (
  projectPath: string,
): Promise<Record<string, unknown>> => {
  const fields = await Promise.all(
    listProjectParticipants().map(
      async (participant) =>
        (await participant.readProjectFiles?.(projectPath)) ?? {},
    ),
  );
  return Object.assign({}, ...fields);
};

/**
 * What a dbt project does in the main process: its files when it is
 * created, its profiles.yml when its connection is set or edited, and how a
 * cloned or imported folder becomes one. Extensions that keep files of
 * their own in dbt projects take part after each step (the Rosetta CLI
 * extension: `rosetta/main.conf`).
 */
export const dbtProjectTypeMain: ProjectTypeMain = {
  async scaffold({ projectPath, name, include }) {
    await copyDbtTemplateFiles(projectPath, name);
    // profiles.yml is generated once a connection is configured.
    await eachParticipant((participant) =>
      participant.scaffold?.({ projectPath, name }),
    );
    if (include.includes(DBT_TEMPLATE_FOLDERS_ITEM)) {
      await createDbtTemplateFolderStructure(projectPath);
    }
  },

  async onConnectionChanged(changed) {
    const project = await ConnectorsService.getProjectById(changed.id);
    if (!project) {
      throw new Error('Project not found');
    }
    if (!project.connectionId) return;
    // Every saved connection, a DuckLake one included
    const connections = await ConnectorsService.loadConnections(true);
    const connection = connections.find((c) => c.id === project.connectionId);
    if (!connection) {
      throw new Error('Missing connection');
    }

    const connector = requireDbtConnector(
      connection.connection.type,
      `Unsupported connection type: ${connection.connection.type}`,
    );
    // BigQuery key file, DuckLake S3 env
    await connector.prepareProjectEnv(connection.connection);

    const profilesContent = await generateProfilesYml(
      project.name,
      connection.connection,
    );
    await fs.promises.writeFile(
      path.join(project.path, 'profiles.yml'),
      profilesContent,
      'utf8',
    );

    await eachParticipant((participant) =>
      participant.connectionChanged?.(project, connection.connection),
    );
  },

  async readConnectionFiles(project) {
    // Populate dbtConnection (and what participants read, rosettaConnection)
    // without regenerating files
    try {
      return {
        dbtConnection: await readDbtConnection(project.path),
        ...(await readParticipantFields(project.path)),
      };
    } catch {
      return {};
    }
  },

  async detectRoot(folder) {
    // The same search import has always used: dbt_project.yml at the root
    // or in a subfolder
    return findDbtProjectRoot(folder);
  },

  async onConnectionEdited(project, connection) {
    if (getDbtConnector(connection.type)?.supportsPartialUpdate === false) {
      return { success: true, errors: [] };
    }
    const errors: string[] = [];

    try {
      await updateProfilesYml(project.path, project.name, connection);
    } catch (error) {
      if (error instanceof PartialUpdateError) {
        errors.push(`profiles.yml: ${error.message}`);
      } else {
        errors.push(
          `profiles.yml: ${error instanceof Error ? error.message : 'Unknown error'}`,
        );
      }
    }

    await eachParticipant(async (participant) => {
      errors.push(
        ...((await participant.connectionEdited?.(project, connection)) ?? []),
      );
    });

    return { success: errors.length === 0, errors };
  },

  async findInArchive(extractedFolder) {
    return findDbtProjectDirectory(extractedFolder);
  },

  async readCloned(folder) {
    // The dbt project may be below the repository's root. The connection
    // files are read where the project is, or at the root of a repository
    // without dbt_project.yml.
    const root = (await findDbtProjectPath(folder)) || folder;
    let dbtConnection;
    let fields: Record<string, unknown> = {};
    try {
      dbtConnection = await readDbtConnection(root);
      fields = await readParticipantFields(root);
    } catch {
      /* empty */
    }
    return {
      root,
      connectionInput: dbtConnection
        ? (mapDBTConnectionToConnectionInput(dbtConnection) ?? undefined)
        : undefined,
      fields: { dbtConnection, ...fields },
    };
  },

  async nameForClone(projectPath, repositoryName) {
    try {
      // Always the repository's name, with hyphens as underscores, written
      // into dbt_project.yml as the project's name and profile.
      const name = repositoryName.replace(/-/g, '_');
      await setDbtProjectName(projectPath, name);
      return name;
    } catch {
      // dbt_project.yml cannot be read: the repository's name as it is.
      return undefined;
    }
  },

  async inspectImported(projectPath) {
    const validation = await validateDbtProject(projectPath);
    if (!validation.isValid) return { errors: validation.errors };
    // The folder names the project, unless its name says nothing.
    const folderName = path.basename(projectPath);
    return {
      errors: [],
      name:
        validation.projectName && isGenericFolderName(folderName)
          ? validation.projectName.replace(/-/g, '_')
          : undefined,
    };
  },

  async prepareImported(imported) {
    // A clone got its name written in `nameForClone` already.
    if (imported.source === 'folder') {
      try {
        if (await setDbtProjectName(imported.projectPath, imported.name)) {
          // eslint-disable-next-line no-console
          console.log(
            `Updated dbt_project.yml: name='${imported.name}', profile='${imported.name}'`,
          );
        }
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error('Failed to update dbt_project.yml:', error);
      }
    }
    await eachParticipant((participant) =>
      participant.prepareImported?.(imported),
    );
  },

  async finishImported(imported) {
    // With a connection the whole profiles.yml is written from it.
    if (imported.hasConnection) return;
    // No empty profiles.yml is created: it is generated once a connection
    // is configured. An existing one gets the project's name.
    if (fs.existsSync(path.join(imported.projectPath, 'profiles.yml'))) {
      await updateProfilesYmlProjectName(imported.projectPath, imported.name);
    }
  },
};

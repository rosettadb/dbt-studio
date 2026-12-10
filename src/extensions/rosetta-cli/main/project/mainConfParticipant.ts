import fs from 'fs';
import path from 'path';
import type { DbtProjectParticipant } from '../../../../extensionApi/dbt';
import {
  MainConfUpdateError,
  copyRosettaMainConf,
  generateRosettaYml,
  parseMainConf,
  updateMainConf,
} from './mainConf';

/**
 * The Rosetta CLI's part in a dbt project's files: `rosetta/main.conf`,
 * which tells the CLI how to reach the project's database.
 */
export const mainConfParticipant: DbtProjectParticipant = {
  // The CLI needs a main.conf from the start; the template is copied.
  scaffold: ({ projectPath }) => copyRosettaMainConf(projectPath),

  async connectionChanged(project, connection) {
    const rosettaDir = path.join(project.path, 'rosetta');
    await fs.promises.mkdir(rosettaDir, { recursive: true });
    await fs.promises.writeFile(
      path.join(rosettaDir, 'main.conf'),
      await generateRosettaYml(connection, project.name),
      'utf8',
    );
  },

  async readProjectFiles(projectPath) {
    const mainConfPath = path.join(projectPath, 'rosetta', 'main.conf');
    if (!fs.existsSync(mainConfPath)) return {};
    const rosettaConnection = await parseMainConf(mainConfPath);
    return rosettaConnection ? { rosettaConnection } : {};
  },

  async connectionEdited(project, connection) {
    try {
      await updateMainConf(project.path, project.name, connection);
      return [];
    } catch (error) {
      if (error instanceof MainConfUpdateError) {
        return [`main.conf: ${error.message}`];
      }
      return [
        `main.conf: ${error instanceof Error ? error.message : 'Unknown error'}`,
      ];
    }
  },

  async prepareImported({ projectPath }) {
    // A project that comes without a rosetta folder gets the template.
    if (!fs.existsSync(path.join(projectPath, 'rosetta'))) {
      await copyRosettaMainConf(projectPath);
    }
  },
};

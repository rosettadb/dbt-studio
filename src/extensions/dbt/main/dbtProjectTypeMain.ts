import type { ProjectTypeMain } from '../../../extensionApi/main';
import ConnectorsService from '../../../extensionApi/studioMain/connectorsService';
import { ProjectsService } from '../../../extensionApi/studioMain/projectsService';
import { DBT_TEMPLATE_FOLDERS_ITEM } from '../shared/dbtProjectType';

/**
 * What a dbt project does in the main process. The same ProjectsService /
 * ConnectorsService code Studio always ran for a dbt project, in the same
 * order, so a dbt project's files don't change.
 */
export const dbtProjectTypeMain: ProjectTypeMain = {
  async scaffold({ projectPath, name, include }) {
    await ProjectsService.copyDbtTemplateFiles(projectPath, name);
    // Always copy main.conf (Rosetta requires it); profiles.yml is generated
    // once a connection is configured.
    await ProjectsService.copyRosettaMainConf(projectPath);
    if (include.includes(DBT_TEMPLATE_FOLDERS_ITEM)) {
      await ProjectsService.createDbtTemplateFolderStructure(projectPath);
    }
  },

  async onConnectionChanged(project) {
    await ConnectorsService.loadConfigurations(project.id);
  },

  async readConnectionFiles(project) {
    // Populate rosettaConnection and dbtConnection without regenerating files
    const parsed = await ConnectorsService.parseProjectConnectionFiles(
      project.path,
    );
    return {
      rosettaConnection: parsed.rosettaConnection,
      dbtConnection: parsed.dbtConnection,
    };
  },

  async detectRoot(folder) {
    // The same search import has always used: dbt_project.yml at the root
    // or in a subfolder
    return ProjectsService.findDbtProjectRoot(folder);
  },
};

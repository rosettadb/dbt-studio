import type { BrowserWindow } from 'electron';
import type {
  ExtensionMainApi,
  ExtensionMainModule,
} from '../../../extensionApi/main';
import type {
  DbtAdapterSupport,
  DbtMainExports,
} from '../../../extensionApi/dbt';
import SettingsService from '../../../extensionApi/studioMain/settingsService';
import { runtimeFromSettings } from '../shared/dbtRuntime';
import { createDbtTools } from './agent/dbt.tools';
import { dbtAgentProfile } from './agent/dbtAgentProfile';
import { dbtProjectType } from '../shared/dbtProjectType';
import { dbtProjectTypeMain } from './dbtProjectTypeMain';
import { registerLineageHandlers } from './lineageHandlers';
import { extractProfileEnvVars } from './project/dbtProjectFiles';
import { addProjectParticipant } from './project/projectParticipants';
import { ProjectsService } from '../../../extensionApi/studioMain/projectsService';
import { DbtCoreVersionService } from './runtime/dbtCoreVersion.service';
import { getConnectionSupport } from './runtime/connectionSupport';
import { registerDbtRuntimeHandlers } from './runtime/dbtRuntimeHandlers';
import { registerDbtRuntimeEvidenceProvider } from '../../../extensionApi/studioMain/secondBrainEvidence';
import { enhanceSelectedFile } from './selectedFileContext';

const toAdapterSupport = (
  capability: DbtAdapterSupport,
): DbtAdapterSupport => ({
  adapter: capability.adapter,
  displayName: capability.displayName,
  status: capability.status,
  canExecute: capability.canExecute,
  notes: capability.notes,
});

/** Main-process half of the dbt extension. */
const activate = (api: ExtensionMainApi): DbtMainExports => {
  // dbt projects: creating one, its profiles.yml when the connection
  // changes, and recognizing a cloned or imported folder as one.
  api.projectTypes.register(dbtProjectType, dbtProjectTypeMain);

  // The environment variables a project's profiles.yml reads, for the
  // "run with these variables" dialogs.
  api.ipc.handle(
    'project:extractProfileEnvVars',
    async (_event, body: { projectId: string }) => {
      const project = await ProjectsService.getProject(body.projectId);
      if (!project) throw new Error('Project not found');
      return extractProfileEnvVars(project.path);
    },
  );

  // Lineage and the dbt autocomplete, read from the project's manifest.
  registerLineageHandlers(api);

  // What the assistant is told about the file that is open: the kind of dbt
  // file it is and what a model depends on.
  api.ai.agents.addFileContextEnhancer(enhanceSelectedFile);

  // The dbt versions, switching between them, and the adapter packages.
  registerDbtRuntimeHandlers(api);

  // The assistant's memory records which dbt is installed.
  api.subscriptions.push({
    dispose: registerDbtRuntimeEvidenceProvider(() =>
      DbtCoreVersionService.getInstalledDbtCore(),
    ),
  });

  // The assistant of the project screen in a dbt project: the dbt tools
  // and the dbt instructions.
  api.ai.projectAgent.setProfile('dbt', dbtAgentProfile);

  // What other extensions ask the dbt extension (src/extensionApi/dbt.ts).
  return {
    apiVersion: 1,
    getRuntime: async () =>
      runtimeFromSettings(await SettingsService.loadSettings()),
    getInstalledPackages: async () =>
      (await DbtCoreVersionService.getInstalledPackages()).packages,
    getAdapterSupport: async (adapterType) =>
      toAdapterSupport(
        await DbtCoreVersionService.getAdapterCapability(adapterType),
      ),
    getConnectionSupport: async (connectionType) =>
      getConnectionSupport(
        connectionType,
        runtimeFromSettings(await SettingsService.loadSettings()),
      ),
    getProjectAdapterSupport: async (projectPath) =>
      toAdapterSupport(
        (
          await DbtCoreVersionService.checkProjectAdapterCompatibility(
            projectPath,
          )
        ).adapter,
      ),
    getProfileEnvVars: (projectPath) => extractProfileEnvVars(projectPath),
    addProjectParticipant,
    createAgentTools: (projectPath, options) =>
      createDbtTools(
        projectPath,
        undefined,
        options?.mainWindow as BrowserWindow | undefined,
      ),
  };
};

export const dbtMain: ExtensionMainModule = { activate };

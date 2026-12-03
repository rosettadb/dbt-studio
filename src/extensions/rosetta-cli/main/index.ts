import fs from 'fs';
import type {
  ExtensionMainApi,
  ExtensionMainModule,
} from '../../../extensionApi/main';
import { runInstallTask } from '../../../extensionApi/studioMain/installTask';
import { SettingsService } from '../../../extensionApi/studioMain/services';
import type { RosettaCliMainExports } from '../../../extensionApi/rosettaCli';
import RosettaCliService from './rosettaCli.service';

/**
 * Main-process half of the Rosetta CLI extension: the Rosetta CLI Studio
 * downloads and keeps up to date.
 */
const activate = (api: ExtensionMainApi): RosettaCliMainExports => {
  // Behind the splash screen: the first time Studio starts, download the
  // CLI; afterwards only say what is there.
  api.startup.addTask({
    id: 'rosetta-cli.install',
    run: async ({ setMessage }) => {
      const settings = await SettingsService.loadSettings();
      if (settings.isSetup !== 'true') {
        await setMessage('Downloading latest Rosetta release...');
        try {
          await RosettaCliService.installLatest();
        } catch (error) {
          api.log.error('Failed to install Rosetta:', error);
        }
        return;
      }
      if (!settings.rosettaPath || !fs.existsSync(settings.rosettaPath)) {
        await setMessage(
          'Rosetta not configured - please set up in Settings > Rosetta',
        );
        return;
      }
      await setMessage(`Rosetta ready - version ${settings.rosettaVersion}`);
    },
  });

  // The Rosetta CLI settings page.
  api.ipc.handle('version:rosetta:check', async () =>
    RosettaCliService.checkVersions(),
  );
  api.ipc.handle('version:rosetta:install', async (_event, version: string) =>
    runInstallTask('install:rosetta', `Installing Rosetta ${version}`, () =>
      RosettaCliService.installVersion(version),
    ),
  );
  api.ipc.handle('version:rosetta:uninstall', async () =>
    runInstallTask('install:rosetta', 'Uninstalling Rosetta', () =>
      RosettaCliService.uninstall(),
    ),
  );

  // The `rosetta` MCP server, when it is set to run locally, is the
  // installed CLI.
  api.mcp.setServerCommand(
    'rosetta',
    async () => (await SettingsService.loadSettings()).rosettaPath || undefined,
  );

  // The CLI is unpacked in the user's home folder, outside Studio's data.
  api.factoryReset.addTargets(() => RosettaCliService.factoryResetTargets());

  return {
    apiVersion: 1,
    getRuntime: () => RosettaCliService.getRuntime(),
  };
};

export const rosettaCliMain: ExtensionMainModule = { activate };

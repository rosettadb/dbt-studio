import { BrowserWindow, dialog, ipcMain, app } from 'electron';
import { initializeDataStorage } from '../utils/setupHelpers';
import { FileDialogProperties, SettingsType } from '../../types/backend';
import { SettingsService, TelemetryService } from '../services';
import { SettingsChannels } from '../../types/ipc';
import { removeQueuedInstalls, runInstallTask } from '../utils/installTask';
import { MANAGED_ENVIRONMENT_INSTALL_TYPES } from '../../shared/installTasks';

const handlerChannels: SettingsChannels[] = [
  'settings:load',
  'settings:load-with-db-info',
  'settings:save',
  'settings:checkCliUpdates',
  'settings:updateCli',
  'settings:dialog',
  'version:python:check',
  'version:python:install',
  'version:python:uninstall',
  'version:python:versions:check',
  'version:python:versions:install',
  'settings:reset-factory',
  'settings:restart',
];

const removeSettingsIpcHandlers = () => {
  handlerChannels.forEach((channel) => {
    ipcMain.removeHandler(channel);
  });
};

const registerSettingsHandlers = (mainWindow: BrowserWindow) => {
  removeSettingsIpcHandlers();
  initializeDataStorage();

  ipcMain.handle('settings:load', async () => {
    return SettingsService.loadSettings();
  });

  ipcMain.handle('settings:load-with-db-info', async () => {
    return SettingsService.loadSettingsWithDatabaseInfo();
  });

  ipcMain.handle('settings:save', async (_event, body: SettingsType) => {
    return SettingsService.saveSettings(body);
  });

  ipcMain.handle('settings:checkCliUpdates', async () => {
    return SettingsService.checkCliUpdates();
  });

  ipcMain.handle(
    'settings:dialog',
    async (
      _event,
      {
        properties,
        defaultPath,
        filters,
      }: {
        properties: FileDialogProperties[];
        defaultPath?: string;
        filters?: { name: string; extensions: string[] }[];
      },
    ) => {
      const result = await dialog.showOpenDialog(mainWindow, {
        properties,
        defaultPath,
        filters,
      });
      return result.filePaths;
    },
  );

  // Managed Python version management handlers
  ipcMain.handle('version:python:check', async () => {
    return SettingsService.checkPythonInstall();
  });

  ipcMain.handle('version:python:install', async () => {
    return runInstallTask('install:python', 'Installing Python', () =>
      SettingsService.installPython(),
    );
  });

  ipcMain.handle('version:python:uninstall', async () => {
    return runInstallTask(
      'install:python',
      'Uninstalling Python',
      () => SettingsService.uninstallPython(),
      { removesManagedEnvironment: true },
    );
  });

  ipcMain.handle('version:python:versions:check', async () => {
    return SettingsService.checkPythonVersions();
  });

  ipcMain.handle(
    'version:python:versions:install',
    async (_event, version: string) => {
      return runInstallTask(
        'install:python',
        `Installing Python ${version}`,
        () => SettingsService.installPythonVersion(version),
        {
          // Picking a version on the Python page rebuilds the managed
          // environment.
          replacesManagedEnvironment: true,
          // Without the new environment the installs still queued for it
          // can't run.
          beforeNextInstall: async (succeeded) => {
            if (succeeded) return;
            await removeQueuedInstalls(async (install) =>
              MANAGED_ENVIRONMENT_INSTALL_TYPES.includes(install.type)
                ? "Python install failed, so this wasn't installed."
                : null,
            );
          },
        },
      );
    },
  );

  ipcMain.handle('settings:reset-factory', async (event) => {
    return SettingsService.resetFactorySettings(event.sender.session);
  });

  ipcMain.handle('settings:restart', async () => {
    TelemetryService.endSession();
    app.relaunch();
    app.exit(0);
  });

  // DuckDB management handlers
  ipcMain.handle('settings:duckdb:metadata', async () => {
    return SettingsService.getDuckDbMetadata();
  });
  ipcMain.handle('settings:duckdb:refresh', async () => {
    return SettingsService.refreshDuckDbMetadata();
  });
  ipcMain.handle(
    'settings:duckdb:reinitialize',
    async (_event, options?: { dropExisting?: boolean }) => {
      return SettingsService.reinitializeDuckDb(options);
    },
  );
  ipcMain.handle('settings:duckdb:diagnose', async () => {
    return SettingsService.diagnoseDuckDb();
  });

  ipcMain.handle('settings:installSqlGlot', async () => {
    return runInstallTask('install:sqlglot', 'Installing sqlglot', () =>
      SettingsService.installSqlGlot(),
    );
  });
};

export default registerSettingsHandlers;

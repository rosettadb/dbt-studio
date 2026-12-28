/* eslint global-require: off, no-console: off, promise/always-return: off, no-restricted-syntax: off, no-await-in-loop: off */
import { app, ipcMain, protocol, net } from 'electron';
import { pathToFileURL } from 'url';
import fs from 'fs-extra';
import { WindowManager } from './windows';
import { loadEnvironment } from './utils/setupHelpers';
import { AssetUrl } from './utils/assetUrl';
import { AssetServer } from './utils/assetServer';
import { setupApplicationIcon } from './utils/iconUtils';
import {
  SettingsService,
  TelemetryService,
  UpdateService,
  RosettaCloudService,
  DuckLakeConnectionManager,
  FlowfileService,
} from './services';
import { copyAssetsToUserData } from './utils/fileHelper';
import {
  receiveNewProjectLink,
  takeNewProjectLink,
} from './utils/newProjectLink';
import { MCPClientManager } from './services/ai/mcp/mcpClientManager';
import { extensionHost } from '../extensionHost/main/index.main';
import {
  handleExtensionProtocol,
  startExtensionHost,
} from '../extensionHost/main/ipc.main';
import { EXTENSION_SCHEME } from '../extensionHost/shared/protocol.shared';

const isProd = process.env.NODE_ENV === 'production';
const isDebug =
  process.env.NODE_ENV === 'development' || process.env.DEBUG_PROD === 'true';

loadEnvironment(isDebug, isProd);

// Only watches: the error is still handled as before.
process.on('uncaughtExceptionMonitor', (error) => {
  TelemetryService.recordError('main', error);
});
process.on('unhandledRejection', (reason) => {
  console.error('Unhandled rejection:', reason);
  TelemetryService.recordError('main', reason);
});
app.on('render-process-gone', (_event, _webContents, details) => {
  if (details.reason === 'clean-exit') return;
  TelemetryService.recordError(
    'process',
    { name: details.reason, code: details.exitCode },
    'window',
  );
});
app.on('child-process-gone', (_event, details) => {
  if (details.reason === 'clean-exit') return;
  TelemetryService.recordError(
    'process',
    { name: details.reason, code: details.exitCode },
    details.type,
  );
});

UpdateService.initialize();

protocol.registerSchemesAsPrivileged([
  {
    scheme: 'app-asset',
    privileges: {
      standard: true,
      supportFetchAPI: true,
      bypassCSP: true,
    },
  },
  {
    scheme: 'rosetta',
    privileges: {
      standard: true,
      secure: true,
    },
  },
  {
    scheme: 'html-preview',
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
  {
    // Files of installed extensions, loaded by the window as scripts.
    scheme: EXTENSION_SCHEME,
    privileges: {
      standard: true,
      secure: true,
      supportFetchAPI: true,
      corsEnabled: true,
    },
  },
]);

setupApplicationIcon();

let windowManager: WindowManager | null = null;
async function handleDeepLink(url: string) {
  if (receiveNewProjectLink(url)) {
    windowManager
      ?.getMainWindow()
      ?.webContents.send('project:newProjectLinkReceived');
    return;
  }
  try {
    const parsedUrl = new URL(url);
    if (
      parsedUrl.protocol === 'rosetta:' &&
      (parsedUrl.pathname === '//auth' || parsedUrl.host === 'auth')
    ) {
      const apiKey = parsedUrl.searchParams.get('token'); // Still called 'token' in URL for compatibility
      if (apiKey) {
        try {
          await RosettaCloudService.storeApiKey(apiKey);

          windowManager
            ?.getMainWindow()
            ?.webContents.send('rosettaCloud:apiKeyUpdated');

          windowManager
            ?.getMainWindow()
            ?.webContents.send('rosettaCloud:authSuccess', {
              apiKey,
            });

          return;
        } catch (storageError) {
          console.error(
            'Failed to store API key from deep link:',
            storageError,
          );
          windowManager
            ?.getMainWindow()
            ?.webContents.send('rosettaCloud:authError', {
              error: 'Failed to store API key. Please try again.',
            });
          return;
        }
      }

      windowManager
        ?.getMainWindow()
        ?.webContents.send('rosettaCloud:authError', {
          error: 'Missing API key in deep link response.',
        });
    }
  } catch (error) {
    console.error('Deep link processing error:', error);
    windowManager?.getMainWindow()?.webContents.send('rosettaCloud:authError', {
      error:
        error instanceof Error
          ? `Failed to process deep link: ${error.message}`
          : 'Failed to process deep link.',
    });
  }
}

// Ensure single instance of the app
const gotTheLock = app.requestSingleInstanceLock();

// Register custom protocol for deep linking
if (process.defaultApp) {
  // The app's folder, not argv[1]: that is a flag under electronmon
  // (`npm start`), which would take the link for its value.
  app.setAsDefaultProtocolClient('rosetta', process.execPath, [
    app.getAppPath(),
  ]);
} else {
  app.setAsDefaultProtocolClient('rosetta');
}

if (!gotTheLock) {
  console.log('Another instance is already running. Quitting...');
  app.quit();
} else {
  app
    .whenReady()
    .then(async () => {
      TelemetryService.start();
      windowManager = new WindowManager();
      windowManager.startApplication();

      // MCP server configs are loaded from mcp.config.json (userData) on demand

      copyAssetsToUserData();
      const splash = windowManager.getSplash();

      if (splash) {
        splash.webContents.once('did-finish-load', async () => {
          // Verify stored Rosetta Cloud token on startup; clear if invalid
          // eslint-disable-next-line promise/no-nesting
          RosettaCloudService.checkTokenOnStartup().catch((e) =>
            console.error('Token check on startup failed:', e),
          );

          const updateMessage = async (msg: string) => {
            await splash.webContents.executeJavaScript(
              `window.updateLoaderMessage(${JSON.stringify(msg)})`,
            );
          };

          const settings = await SettingsService.loadSettings();

          // Only auto-install Python when it isn't present. Users can pick a
          // different version in Settings > Python; unconditionally calling
          // updatePython() here would silently revert that choice (and wipe
          // dbt/Flowfile installed inside the managed venv) on every launch.
          if (!settings.pythonPath || !fs.existsSync(settings.pythonPath)) {
            await updateMessage('Embedding Python...');
            try {
              await SettingsService.updatePython();
            } catch (e) {
              console.error('Failed to install Python:', e);
            }
          }

          // Extensions prepare what they need before the window opens (the
          // Rosetta CLI extension downloads the CLI on the first run, the
          // Pipelines extension puts the local runner in place).
          await startExtensionHost();
          await extensionHost.runStartupTasks(updateMessage);

          const fakeStages = [
            { message: 'Loading settings...', delay: 1000 },
            { message: 'Loading projects...', delay: 1000 },
            { message: 'Getting everything ready...', delay: 1000 },
          ];

          for (const stage of fakeStages) {
            await updateMessage(stage.message);
            await new Promise((resolve) => {
              setTimeout(resolve, stage.delay);
            });
          }

          if (windowManager) {
            windowManager.closeSplashScreen();
            // Use already loaded settings instead of loading again
            if (settings.isSetup !== 'true') {
              await windowManager.showSetupWindow();
            } else {
              await windowManager.showMainWindow();
            }

            // Auto-start Flowfile if enabled
            if (settings.flowfileAutoStart === 'true') {
              try {
                const result = await FlowfileService.start();
                if (!result.ok) {
                  console.error(
                    'Failed to auto-start Flowfile:',
                    result.error ?? 'Unknown startup error',
                  );
                }
              } catch (e) {
                console.error('Failed to auto-start Flowfile:', e);
              }
            }
          }
        });
      }

      protocol.handle('app-asset', (request) => {
        const asset = new AssetUrl(request.url);
        return AssetServer.fromNodeModules(asset.relativeUrl);
      });

      protocol.handle('html-preview', (request) => {
        console.log('[html-preview]', request.url);
        const filePath = decodeURIComponent(new URL(request.url).pathname);
        return net.fetch(pathToFileURL(filePath).toString(), {
          bypassCustomProtocolHandlers: true,
        });
      });

      protocol.handle(EXTENSION_SCHEME, handleExtensionProtocol);

      app.on('activate', () => {
        if (windowManager) {
          const mainWindow = windowManager.getMainWindow();
          const splashWindow = windowManager.getSplash();
          const setupWindow = windowManager.getSetupWindow();

          if (mainWindow) {
            if (mainWindow.isMinimized()) mainWindow.restore();
            mainWindow.show();
            mainWindow.focus();
          } else if (setupWindow) {
            if (setupWindow.isMinimized()) setupWindow.restore();
            setupWindow.show();
            setupWindow.focus();
          } else if (splashWindow) {
            splashWindow.focus();
          } else {
            windowManager.startApplication();
          }
        } else {
          windowManager = new WindowManager();
          windowManager.startApplication();
        }
      });
    })
    .catch(console.log);

  app.on('second-instance', (event, commandLine) => {
    if (!windowManager) return;

    // Handle deep link from second instance
    const url = commandLine.find((arg) => arg.startsWith('rosetta://'));
    if (url) {
      handleDeepLink(url);
    }

    // Without a main window Studio is still starting, or in its first setup.
    const activeWindow =
      windowManager.getMainWindow() ??
      windowManager.getSetupWindow() ??
      windowManager.getSplash();

    if (activeWindow) {
      if (activeWindow.isMinimized()) activeWindow.restore();
      activeWindow.show();
      activeWindow.focus();
    } else {
      windowManager.startApplication();
    }
  });

  // Handle deep links on macOS
  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });

  // Handle deep links on Windows/Linux
  app.on('ready', () => {
    // Check if app was opened with a deep link
    const url = process.argv.find((arg) => arg.startsWith('rosetta://'));
    if (url) {
      handleDeepLink(url);
    }
  });
}

ipcMain.handle('windows:closeSetup', () => {
  // A link that came during the setup opens after the restart.
  const link = takeNewProjectLink();
  const args = process.argv
    .slice(1)
    .filter((arg) => !arg.startsWith('rosetta://'));
  if (link) args.push(`rosetta://${link.sourceId}/${link.itemId}`);
  app.relaunch({ args });
  app.quit();
});

// Cleanup DuckLake connections before app quits
app.on('before-quit', async (event) => {
  event.preventDefault();
  // Sent while the rest is cleaned up, so closing takes no longer.
  const telemetrySent = TelemetryService.close();

  try {
    // Let extensions stop what they started (processes, kernels, sockets)
    await extensionHost.deactivateAll();
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[App] Error while stopping extensions:', error);
  }

  try {
    // Disconnect all DuckLake connections to prevent memory leaks
    await DuckLakeConnectionManager.disconnectAll();

    // Disconnect all MCP servers to preserve system resources
    await MCPClientManager.disconnectAll();

    // Stop Flowfile service
    await FlowfileService.stop();
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error('[App] Error during app cleanup:', error);
  } finally {
    await telemetrySent;
    // Allow the app to quit
    app.exit(0);
  }
});

app.on('window-all-closed', () => {
  // Don't quit - WindowManager will handle the actual quitting
});

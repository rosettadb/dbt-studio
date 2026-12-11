import { app } from 'electron';
import fs from 'fs-extra';
import SettingsService from '../../../../src/main/services/settings.service';
import SecureStorageService from '../../../../src/main/services/secureStorage.service';
import DuckDBBootstrap from '../../../../src/main/services/duckdb.service';
import MainDatabaseService from '../../../../src/main/services/mainDatabase.service';
import { TaskManagerService } from '../../../../src/main/services/taskManager.service';
import { FlowfileService } from '../../../../src/main/services/flowfile.service';
import * as fileHelper from '../../../../src/main/utils/fileHelper';
import databaseStore from '../../../../src/main/database';
import { registerFactoryResetTargets } from '../../../../src/main/services/factoryResetTargets';

jest.mock('openai', () => ({
  OpenAI: jest.fn(),
}));

jest.mock('../../../../src/main/services/duckdb.service', () => ({
  __esModule: true,
  default: {
    getMetadata: jest.fn(),
    refreshMetadata: jest.fn(),
    reinitialize: jest.fn(),
    diagnose: jest.fn(),
    shutdown: jest.fn().mockResolvedValue(undefined),
    beginFactoryReset: jest.fn().mockResolvedValue(undefined),
    cancelFactoryReset: jest.fn(),
  },
}));

jest.mock('../../../../src/main/services/secureStorage.service', () => ({
  __esModule: true,
  default: {
    findCredentials: jest.fn().mockResolvedValue([]),
    deleteCredential: jest.fn(),
    clearAllCredentials: jest.fn().mockResolvedValue(undefined),
  },
}));

jest.mock('../../../../src/main/services/agent.service', () => ({
  __esModule: true,
  default: { cancelAllForFactoryReset: jest.fn() },
}));
jest.mock('../../../../src/main/services/ai/agentQueryRuns.service', () => ({
  AgentQueryRunsService: { resetForFactoryReset: jest.fn() },
}));
jest.mock('../../../../src/extensionHost/main/index.main', () => ({
  extensionHost: { failPendingBridgeRequests: jest.fn() },
}));
jest.mock('../../../../src/main/services/taskManager.service', () => ({
  TaskManagerService: { cancelAll: jest.fn().mockReturnValue(0) },
}));
jest.mock('../../../../src/main/services/flowfile.service', () => ({
  FlowfileService: {
    stop: jest.fn().mockResolvedValue({ ok: true }),
  },
}));
jest.mock('../../../../src/main/services/ai/mcp/mcpClientManager', () => ({
  MCPClientManager: { disconnectAll: jest.fn().mockResolvedValue(undefined) },
}));
jest.mock('../../../../src/main/services/connectors.service', () => ({
  __esModule: true,
  default: { cleanupBigQueryKeyFiles: jest.fn() },
}));
jest.mock(
  '../../../../src/main/services/duckLake/connectionManager.service',
  () => ({
    __esModule: true,
    default: { disconnectAll: jest.fn().mockResolvedValue(undefined) },
  }),
);
jest.mock('../../../../src/main/services/duckLake/adapters', () => ({
  CatalogAdapterFactory: {
    disconnectAll: jest.fn().mockResolvedValue(undefined),
  },
}));
jest.mock('../../../../src/main/services/mainDatabase.service', () => ({
  __esModule: true,
  default: {
    beginFactoryReset: jest.fn().mockResolvedValue(undefined),
    cancelFactoryReset: jest.fn(),
  },
}));

jest.mock('../../../../src/main/utils/fileHelper', () => ({
  loadDefaultSettings: jest.fn(),
  deleteDirectory: jest.fn(),
}));

jest.mock('../../../../src/main/database', () => ({
  __esModule: true,
  default: {
    getField: jest.fn(),
    updateField: jest.fn(),
  },
}));

jest.mock('../../../../src/main/utils/setupHelpers', () => ({
  DB_FILE: '/tmp/db.json',
  initializeDataStorage: jest.fn(),
}));

jest.mock('../../../../src/main/adapters', () => ({
  CliAdapter: jest.fn().mockImplementation(() => ({
    runCommandWithoutStreaming: jest.fn(),
  })),
}));

const mockedGetField = databaseStore.getField as jest.Mock;
const mockedUpdateField = databaseStore.updateField as jest.Mock;
const loadDefaultSettings = fileHelper.loadDefaultSettings as jest.Mock;

// Stubs databaseStore.getField to serve fixed values per key, mirroring
// what a real DatabaseStore would hand back for the given fields.
const stubDb = (fields: Record<string, unknown>) => {
  mockedGetField.mockImplementation((key: string) =>
    Promise.resolve(fields[key]),
  );
};

describe('SettingsService (main)', () => {
  beforeEach(() => {
    jest.clearAllMocks();
    (SettingsService as any).factoryResetPromise = null;
    (TaskManagerService.cancelAll as jest.Mock).mockReturnValue(0);
    (FlowfileService.stop as jest.Mock).mockResolvedValue({ ok: true });
    (app.getPath as jest.Mock).mockImplementation((name: string) =>
      name === 'home' ? '/tmp/dbt-studio-home' : '/tmp/dbt-studio-user-data',
    );
    jest.spyOn(fs, 'pathExists').mockImplementation(async () => false);
    jest.spyOn(fs, 'remove').mockResolvedValue(undefined);
    jest.useRealTimers();
  });

  afterEach(() => {
    jest.useRealTimers();
    jest.restoreAllMocks();
  });

  describe('loadSettings', () => {
    it('returns existing settings when present in database', async () => {
      stubDb({ settings: { pythonPath: '/x/python' } });
      loadDefaultSettings.mockReturnValue({ pythonPath: '/default/python' });

      await expect(SettingsService.loadSettings()).resolves.toEqual({
        pythonPath: '/x/python',
      });
      expect(loadDefaultSettings).toHaveBeenCalled();
      expect(mockedUpdateField).not.toHaveBeenCalled();
    });

    it('returns default settings when persisted settings are missing', async () => {
      stubDb({ settings: {} });
      loadDefaultSettings.mockReturnValue({ pythonPath: '/default/python' });

      await expect(SettingsService.loadSettings()).resolves.toEqual({
        pythonPath: '/default/python',
      });
      expect(mockedUpdateField).not.toHaveBeenCalled();
    });
  });

  describe('saveSettings', () => {
    it('merges the partial update onto the current settings instead of replacing them', async () => {
      await SettingsService.saveSettings({ rosettaVersion: '2.0.0' });

      expect(mockedUpdateField).toHaveBeenCalledWith(
        'settings',
        expect.any(Function),
      );
      const updater = mockedUpdateField.mock.calls[0][1];
      const current = {
        rosettaVersion: '1.0.0',
        pythonPath: '/usr/bin/python3',
      };

      // This is the actual regression guard: a concurrent caller changing
      // an unrelated field (pythonPath) must survive this save untouched —
      // the old full-object saveSettings would have silently dropped it.
      expect(updater(current)).toEqual({
        rosettaVersion: '2.0.0',
        pythonPath: '/usr/bin/python3',
      });
    });
  });

  describe('resetFactorySettings', () => {
    const makeSession = () => ({
      clearStorageData: jest.fn().mockResolvedValue(undefined),
      clearCache: jest.fn().mockResolvedValue(undefined),
      closeAllConnections: jest.fn().mockResolvedValue(undefined),
    });

    it('stops resources, clears browser data and credentials, deletes owned state, and schedules restart', async () => {
      jest.useFakeTimers();
      stubDb({
        projects: [{ path: '/tmp/dbt-studio-project' }],
        settings: {},
      });
      // What an extension keeps outside Studio's folders (the Rosetta CLI).
      const removeProvider = registerFactoryResetTargets(async () => [
        {
          category: 'managed Rosetta',
          target: '/tmp/dbt-studio-home/.rosetta/rosetta-1-mac',
        },
      ]);
      const session = makeSession();

      try {
        await SettingsService.resetFactorySettings(session as any);
      } finally {
        removeProvider();
      }

      expect(DuckDBBootstrap.beginFactoryReset).toHaveBeenCalled();
      expect(session.clearStorageData).toHaveBeenCalledWith();
      expect(session.clearCache).toHaveBeenCalledWith();
      expect(session.closeAllConnections).toHaveBeenCalledWith();
      expect(SecureStorageService.clearAllCredentials).toHaveBeenCalled();
      expect(fs.remove).toHaveBeenCalledWith('/tmp/dbt-studio-project');
      expect(fs.remove).toHaveBeenCalledWith(
        '/tmp/dbt-studio-user-data/main-database.db',
      );
      expect(fs.remove).toHaveBeenCalledWith(
        '/tmp/dbt-studio-user-data/main.duckdb',
      );
      expect(fs.remove).toHaveBeenCalledWith(
        '/tmp/dbt-studio-user-data/notebooks',
      );
      expect(fs.remove).toHaveBeenCalledWith(
        '/tmp/dbt-studio-home/.rosetta/rosetta-1-mac',
      );
      expect(app.relaunch).not.toHaveBeenCalled();

      jest.runOnlyPendingTimers();

      expect(app.relaunch).toHaveBeenCalled();
      expect(app.exit).toHaveBeenCalledWith(0);
    });

    it('does not restart when browser cleanup fails', async () => {
      stubDb({ projects: [], settings: {} });
      const session = makeSession();
      session.clearCache.mockRejectedValue(new Error('/secret/cache/path'));

      await expect(
        SettingsService.resetFactorySettings(session as any),
      ).rejects.toThrow(
        'Factory reset failed while clearing browser data. Restart Rosetta DBT Studio before continuing.',
      );

      expect(SecureStorageService.clearAllCredentials).not.toHaveBeenCalled();
      expect(DuckDBBootstrap.cancelFactoryReset).toHaveBeenCalled();
      expect(MainDatabaseService.cancelFactoryReset).toHaveBeenCalled();
      expect(app.relaunch).not.toHaveBeenCalled();
    });

    it('rejects an unsafe registered project before cleanup starts', async () => {
      stubDb({
        projects: [{ path: '/tmp/dbt-studio-home' }],
        settings: {},
      });
      const session = makeSession();

      await expect(
        SettingsService.resetFactorySettings(session as any),
      ).rejects.toThrow('registered project has an unsafe location');

      expect(session.clearStorageData).not.toHaveBeenCalled();
      expect(fs.remove).not.toHaveBeenCalled();
    });

    it('preserves the macOS credential verification detail and requires restart', async () => {
      stubDb({ projects: [], settings: {} });
      (
        SecureStorageService.clearAllCredentials as jest.Mock
      ).mockRejectedValueOnce(
        new Error(
          'Failed to verify secure credential account removal (1 remaining)',
        ),
      );
      const session = makeSession();

      await expect(
        SettingsService.resetFactorySettings(session as any),
      ).rejects.toThrow(
        'Failed to verify secure credential account removal (1 remaining) Restart Rosetta DBT Studio before continuing.',
      );
    });

    it('fails when a running task cannot be cancelled', async () => {
      stubDb({ projects: [], settings: {} });
      (TaskManagerService.cancelAll as jest.Mock).mockReturnValueOnce(1);

      await expect(
        SettingsService.resetFactorySettings(makeSession() as any),
      ).rejects.toThrow(
        'Could not stop 1 background task(s) Restart Rosetta DBT Studio before continuing.',
      );
    });

    it('times out a shutdown operation instead of waiting indefinitely', async () => {
      jest.useFakeTimers();
      stubDb({ projects: [], settings: {} });
      (FlowfileService.stop as jest.Mock).mockReturnValueOnce(
        new Promise(() => {
          // Simulate a shutdown operation that never settles.
        }),
      );

      const reset = SettingsService.resetFactorySettings(makeSession() as any);
      const rejection = reset.catch((error) => error);
      await jest.advanceTimersByTimeAsync(0);
      await jest.advanceTimersByTimeAsync(10_000);

      await expect(rejection).resolves.toEqual(
        expect.objectContaining({
          message: expect.stringContaining(
            'Timed out while stopping Flowfile Restart Rosetta DBT Studio before continuing.',
          ),
        }),
      );
    });
  });
});

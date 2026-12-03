import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import axios from 'axios';
import AdmZip from 'adm-zip';
import { app, ipcMain } from 'electron';
import { ExtensionHostMain } from '../../../src/extensionHost/main/ExtensionHost.main';
import { rosettaCliManifest } from '../../../src/extensions/rosetta-cli/manifest.shared';
import { rosettaCliMain } from '../../../src/extensions/rosetta-cli/main';
import RosettaCliService from '../../../src/extensions/rosetta-cli/main/rosettaCli.service';
import type { RosettaCliMainExports } from '../../../src/extensionApi/rosettaCli';
import { collectFactoryResetTargets } from '../../../src/main/services/factoryResetTargets';
import { SettingsService } from '../../../src/main/services';
import { runInstallTask } from '../../../src/main/utils/installTask';

// Studio's side of the API, stubbed: only the extension is under test.
jest.mock('axios');
jest.mock('../../../src/main/services', () => {
  let settings: Record<string, unknown> = {};
  return {
    SettingsService: {
      loadSettings: jest.fn(async () => settings),
      saveSettings: jest.fn(async (partial: Record<string, unknown>) => {
        settings = { ...settings, ...partial };
      }),
      mockSetSettings: (next: Record<string, unknown>) => {
        settings = next;
      },
    },
    TaskManagerService: {},
    ProjectsService: {},
  };
});
jest.mock('../../../src/main/utils/installTask', () => ({
  downloadForInstall: jest.fn(),
  // Runs the install straight away, as the queue does when it is empty.
  runInstallTask: jest.fn(
    async (_type: string, _label: string, run: () => Promise<unknown>) => run(),
  ),
}));

const setSettings = (settings: Record<string, unknown>) =>
  (SettingsService as any).mockSetSettings(settings);

const { downloadForInstall } = jest.requireMock(
  '../../../src/main/utils/installTask',
) as { downloadForInstall: jest.Mock };

let home: string;
const startedHosts: ExtensionHostMain[] = [];

const startHost = async () => {
  const host = new ExtensionHostMain({ studioVersion: '1.8.0' });
  // Its dependency, the dbt extension, stands in as an empty extension.
  host.registerBuiltin(
    {
      name: 'dbt',
      publisher: 'rosetta',
      version: '1.0.0',
      engines: { rosettaStudio: '*' },
      main: 'main/index',
    },
    { activate: jest.fn() },
  );
  host.registerBuiltin(rosettaCliManifest, rosettaCliMain, { locked: true });
  await host.start();
  startedHosts.push(host);
  return host;
};

const handlerFor = (channel: string) => {
  const call = (ipcMain.handle as jest.Mock).mock.calls.find(
    ([registered]) => registered === channel,
  );
  if (!call) throw new Error(`No handler registered for ${channel}`);
  return call[1] as (...args: unknown[]) => Promise<any>;
};

const SUFFIX_OS: Record<string, string> = {
  darwin: 'mac',
  win32: 'win',
  linux: 'linux',
};
const SUFFIX_ARCH: Record<string, string> = { arm64: 'aarch64', x64: 'x64' };
const suffix = `${SUFFIX_OS[process.platform]}_${SUFFIX_ARCH[process.arch]}`;

/** A release archive as GitHub serves it: one folder with `bin/rosetta`. */
const releaseZip = (version: string): Buffer => {
  const zip = new AdmZip();
  zip.addFile(
    `rosetta-${version}-${suffix}/bin/rosetta`,
    Buffer.from('#!/bin/sh\n'),
  );
  return zip.toBuffer();
};

beforeEach(() => {
  home = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-rosetta-'));
  jest.spyOn(os, 'homedir').mockReturnValue(home);
  (app.getPath as jest.Mock).mockReturnValue(home);
  (ipcMain.handle as jest.Mock).mockClear();
  (ipcMain.removeHandler as jest.Mock).mockClear();
  (runInstallTask as jest.Mock).mockClear();
  (axios.get as jest.Mock).mockReset();
  downloadForInstall.mockReset();
  setSettings({ isSetup: 'true' });
});

afterEach(async () => {
  await Promise.all(startedHosts.splice(0).map((host) => host.deactivateAll()));
  jest.restoreAllMocks();
  fs.removeSync(home);
});

// The managed folder is C:/rosetta on Windows, which a test must not touch.
const describeOffWindows =
  process.platform === 'win32' ? describe.skip : describe;

describe('Rosetta CLI extension, main half', () => {
  it('answers the channels the Rosetta settings page always used', async () => {
    const host = await startHost();

    expect(host.list()).toMatchObject([
      { id: 'rosetta.dbt', state: 'active' },
      { id: 'rosetta.rosetta-cli', state: 'active', locked: true },
    ]);
    expect(
      (ipcMain.handle as jest.Mock).mock.calls.map(([channel]) => channel),
    ).toEqual([
      'version:rosetta:check',
      'version:rosetta:install',
      'version:rosetta:uninstall',
    ]);

    await host.deactivateAll();
    expect(
      (ipcMain.removeHandler as jest.Mock).mock.calls.map(
        ([channel]) => channel,
      ),
    ).toEqual(
      expect.arrayContaining([
        'version:rosetta:check',
        'version:rosetta:install',
        'version:rosetta:uninstall',
      ]),
    );
  });

  it('lists the releases with what is newer and older than the installed one', async () => {
    setSettings({ rosettaVersion: '2.8.5', rosettaPath: '/bin/rosetta' });
    (axios.get as jest.Mock).mockResolvedValue({
      data: [
        { tag_name: 'v2.9.0-rc1', prerelease: true, published_at: 'c' },
        { tag_name: 'v2.8.6', prerelease: false, published_at: 'b' },
        { tag_name: 'v2.8.4', prerelease: false, published_at: 'a' },
      ],
    });
    await startHost();

    const info = await handlerFor('version:rosetta:check')({});

    expect(info).toMatchObject({
      currentVersion: '2.8.5',
      currentPath: '/bin/rosetta',
      latestStable: '2.8.6',
      latestPrerelease: '2.9.0-rc1',
    });
    expect(
      info.availableVersions.map((item: any) => [
        item.version,
        item.isNewer,
        item.isOlder,
      ]),
    ).toEqual([
      ['2.9.0-rc1', true, false],
      ['2.8.6', true, false],
      ['2.8.4', false, true],
    ]);
    expect(info.availableVersions[1].downloadUrl).toBe(
      `https://github.com/rosettadb/rosetta/releases/download/v2.8.6/rosetta-2.8.6-${suffix}-with-drivers.zip`,
    );
  });

  it('shows what is installed when the releases cannot be read', async () => {
    setSettings({ rosettaVersion: '2.8.5', rosettaPath: '/bin/rosetta' });
    (axios.get as jest.Mock).mockRejectedValue(new Error('offline'));
    await startHost();

    await expect(handlerFor('version:rosetta:check')({})).resolves.toEqual({
      currentVersion: '2.8.5',
      currentPath: '/bin/rosetta',
      availableVersions: [],
      latestStable: '',
      latestPrerelease: undefined,
    });
  });

  describeOffWindows('installing', () => {
    it('installs a version through the install queue and saves where it is', async () => {
      downloadForInstall.mockResolvedValue({ data: releaseZip('2.8.6') });
      await startHost();

      const result = await handlerFor('version:rosetta:install')({}, '2.8.6');

      const binary = path.join(
        home,
        '.rosetta',
        `rosetta-2.8.6-${suffix}`,
        `rosetta-2.8.6-${suffix}`,
        'bin',
        'rosetta',
      );
      expect(runInstallTask).toHaveBeenCalledWith(
        'install:rosetta',
        'Installing Rosetta 2.8.6',
        expect.any(Function),
      );
      expect(result).toEqual({ success: true, version: '2.8.6', path: binary });
      expect(fs.existsSync(binary)).toBe(true);
      // eslint-disable-next-line no-bitwise
      expect(fs.statSync(binary).mode & 0o111).not.toBe(0);
      expect(await SettingsService.loadSettings()).toMatchObject({
        rosettaVersion: '2.8.6',
        rosettaPath: binary,
      });
      // The downloaded archive is not kept.
      expect(
        fs
          .readdirSync(path.join(home, '.rosetta'))
          .filter((name) => name.endsWith('.zip')),
      ).toEqual([]);
    });

    it('replaces the installed version and reports a failed download', async () => {
      downloadForInstall.mockResolvedValueOnce({ data: releaseZip('2.8.5') });
      await startHost();
      await handlerFor('version:rosetta:install')({}, '2.8.5');
      // What is removed is the folder inside the version folder: the
      // archive's own top folder, which holds everything.
      const oldFolder = path.join(
        home,
        '.rosetta',
        `rosetta-2.8.5-${suffix}`,
        `rosetta-2.8.5-${suffix}`,
      );
      expect(fs.existsSync(oldFolder)).toBe(true);

      downloadForInstall.mockResolvedValueOnce({ data: releaseZip('2.8.6') });
      await handlerFor('version:rosetta:install')({}, '2.8.6');
      expect(fs.existsSync(oldFolder)).toBe(false);

      downloadForInstall.mockRejectedValueOnce(new Error('404'));
      await expect(
        handlerFor('version:rosetta:install')({}, '9.9.9'),
      ).resolves.toEqual({
        success: false,
        version: '9.9.9',
        path: '',
        error: '404',
      });
    });

    it('uninstalls: removes the files and clears the saved path', async () => {
      downloadForInstall.mockResolvedValue({ data: releaseZip('2.8.6') });
      const host = await startHost();
      await handlerFor('version:rosetta:install')({}, '2.8.6');
      const exports = host.getExports<RosettaCliMainExports>(
        'rosetta.rosetta-cli',
      );
      await expect(exports?.getRuntime()).resolves.toMatchObject({
        installed: true,
        version: '2.8.6',
      });

      await handlerFor('version:rosetta:uninstall')({});

      expect(
        fs.existsSync(
          path.join(
            home,
            '.rosetta',
            `rosetta-2.8.6-${suffix}`,
            `rosetta-2.8.6-${suffix}`,
          ),
        ),
      ).toBe(false);
      expect(await SettingsService.loadSettings()).toMatchObject({
        rosettaVersion: '',
        rosettaPath: '',
      });
      await expect(exports?.getRuntime()).resolves.toEqual({
        installed: false,
        version: null,
        executablePath: null,
      });
    });

    it('downloads the latest release the first time Studio starts, and only then', async () => {
      setSettings({});
      (axios.get as jest.Mock).mockImplementation(async (url: string) =>
        url.endsWith('/latest')
          ? { data: { tag_name: 'v2.8.6' } }
          : { data: releaseZip('2.8.6') },
      );
      const host = await startHost();
      const messages: string[] = [];
      const setMessage = async (message: string) => {
        messages.push(message);
      };

      await host.runStartupTasks(setMessage);

      expect(messages).toEqual(['Downloading latest Rosetta release...']);
      expect(await SettingsService.loadSettings()).toMatchObject({
        rosettaVersion: '2.8.6',
      });

      // Set up: later starts only say what is there.
      (axios.get as jest.Mock).mockClear();
      await SettingsService.saveSettings({ isSetup: 'true' });
      await host.runStartupTasks(setMessage);
      expect(axios.get).not.toHaveBeenCalled();
      expect(messages[1]).toBe('Rosetta ready - version 2.8.6');

      await SettingsService.saveSettings({ rosettaPath: '' });
      await host.runStartupTasks(setMessage);
      expect(messages[2]).toBe(
        'Rosetta not configured - please set up in Settings > Rosetta',
      );
    });

    it('does not stop Studio starting when the first download fails', async () => {
      setSettings({});
      (axios.get as jest.Mock).mockRejectedValue(new Error('offline'));
      jest.spyOn(console, 'error').mockImplementation(() => undefined);
      const host = await startHost();

      await expect(
        host.runStartupTasks(async () => undefined),
      ).resolves.toBeUndefined();
    });
  });

  describeOffWindows('factory reset', () => {
    it('names the installed version folder while the extension runs', async () => {
      const install = path.join(home, '.rosetta', 'rosetta-1-mac');
      setSettings({
        isSetup: 'true',
        rosettaPath: path.join(install, 'rosetta-1-mac', 'bin', 'rosetta'),
      });
      const host = await startHost();

      await expect(collectFactoryResetTargets()).resolves.toEqual([
        { category: 'managed Rosetta', target: install },
      ]);

      await host.deactivateAll();
      await expect(collectFactoryResetTargets()).resolves.toEqual([]);
    });

    it('names nothing for a binary Studio did not install', async () => {
      setSettings({ rosettaPath: '/usr/local/bin/rosetta' });
      await expect(RosettaCliService.factoryResetTargets()).resolves.toEqual(
        [],
      );
      setSettings({
        rosettaPath: path.join(
          home,
          '.rosetta',
          'other',
          'x',
          'bin',
          'rosetta',
        ),
      });
      await expect(RosettaCliService.factoryResetTargets()).resolves.toEqual(
        [],
      );
    });

    it('refuses a version folder that is a symlink', async () => {
      const real = path.join(home, 'elsewhere');
      fs.ensureDirSync(real);
      fs.ensureDirSync(path.join(home, '.rosetta'));
      const link = path.join(home, '.rosetta', 'rosetta-1-mac');
      fs.symlinkSync(real, link);
      setSettings({
        rosettaPath: path.join(link, 'rosetta-1-mac', 'bin', 'rosetta'),
      });

      await expect(RosettaCliService.factoryResetTargets()).rejects.toThrow(
        'The managed Rosetta installation uses an unsafe symlink',
      );
    });
  });
});

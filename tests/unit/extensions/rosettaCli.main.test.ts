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
import { emitFileDidSave } from '../../../src/extensionHost/main/fileEvents.main';
import { resolveMcpServerCommand } from '../../../src/main/services/ai/mcp/mcpServerCommands';
import { mainConfParticipant } from '../../../src/extensions/rosetta-cli/main/project/mainConfParticipant';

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
// The same settings, asked for without Studio's other services.
jest.mock('../../../src/main/services/settings.service', () => ({
  __esModule: true,
  default: jest.requireMock('../../../src/main/services').SettingsService,
}));
// The built-in databases are not needed here: what main.conf says about
// each of them is pinned in tests/unit/connections/characterization.
jest.mock('../../../src/connections/registry.main', () => ({}));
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
// What the stand-in dbt extension was asked to add to dbt projects.
const addProjectParticipant = jest.fn();
const removeProjectParticipant = jest.fn();

const startHost = async () => {
  const host = new ExtensionHostMain({ studioVersion: '1.8.0' });
  // Its dependency, the dbt extension, stands in with the one thing asked
  // of it here.
  host.registerBuiltin(
    {
      name: 'dbt',
      publisher: 'rosetta',
      version: '1.0.0',
      engines: { rosettaStudio: '*' },
      main: 'main/index',
    },
    { activate: jest.fn(() => ({ apiVersion: 1, addProjectParticipant })) },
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
  addProjectParticipant.mockReset();
  addProjectParticipant.mockReturnValue({ dispose: removeProjectParticipant });
  removeProjectParticipant.mockReset();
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
      'project:postRosettaDBTCopy',
      'project:extractSchemaFromModelYaml',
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

  it('keeps rosetta/main.conf in dbt projects, until it stops', async () => {
    const host = await startHost();

    expect(addProjectParticipant).toHaveBeenCalledWith(mainConfParticipant);
    expect(removeProjectParticipant).not.toHaveBeenCalled();

    await host.deactivateAll();
    expect(removeProjectParticipant).toHaveBeenCalledTimes(1);
  });

  it('starts the rosetta MCP server with the installed CLI, while it runs', async () => {
    setSettings({ isSetup: 'true', rosettaPath: '/opt/rosetta/bin/rosetta' });
    const host = await startHost();

    await expect(resolveMcpServerCommand('rosetta')).resolves.toBe(
      '/opt/rosetta/bin/rosetta',
    );
    // Not installed: the server's own saved command is used.
    setSettings({ isSetup: 'true' });
    await expect(resolveMcpServerCommand('rosetta')).resolves.toBeUndefined();

    setSettings({ isSetup: 'true', rosettaPath: '/opt/rosetta/bin/rosetta' });
    await host.deactivateAll();
    await expect(resolveMcpServerCommand('rosetta')).resolves.toBeUndefined();
  });

  describe('what the CLI generated into a project', () => {
    const read = (...parts: string[]) =>
      fs.readFileSync(path.join(home, ...parts), 'utf8');
    const write = (content: string, ...parts: string[]) => {
      const filePath = path.join(home, ...parts);
      fs.ensureDirSync(path.dirname(filePath));
      fs.writeFileSync(filePath, content);
      return filePath;
    };
    const waitFor = async (check: () => boolean) => {
      for (let i = 0; i < 100 && !check(); i += 1) {
        // eslint-disable-next-line no-await-in-loop
        await new Promise((resolve) => {
          setTimeout(resolve, 5);
        });
      }
    };
    let project: { name: string; path: string };

    beforeEach(() => {
      project = { name: 'shop', path: path.join(home, 'shop') };
    });

    it('replaces the models of the project with the generated ones', async () => {
      write('old', 'shop', 'models', 'old.sql');
      write('tables: []\n', 'shop', 'rosetta', 'shop', 'model.yaml');
      write('select 1', 'shop', 'rosetta', 'shop', 'dbt', 'models', 'a.sql');
      write(
        'select 2',
        'shop',
        'rosetta',
        'shop',
        'dbt',
        'models',
        'staging',
        'b.sql',
      );
      await startHost();

      await handlerFor('project:postRosettaDBTCopy')({}, project);

      expect(fs.existsSync(path.join(project.path, 'models', 'old.sql'))).toBe(
        false,
      );
      expect(read('shop', 'models', 'model.yaml')).toBe('tables: []\n');
      expect(read('shop', 'models', 'a.sql')).toBe('select 1');
      expect(read('shop', 'models', 'staging', 'b.sql')).toBe('select 2');
    });

    it('reads the tables and views of the extracted schema', async () => {
      await startHost();
      const handler = handlerFor('project:extractSchemaFromModelYaml');

      // Nothing extracted yet.
      await expect(handler({}, project)).resolves.toEqual([]);

      write(
        'tables:\n  - name: orders\nviews:\n  - name: daily\n',
        'shop',
        'rosetta',
        'shop',
        'model.yaml',
      );
      await expect(handler({}, project)).resolves.toEqual([
        { name: 'orders' },
        { name: 'daily' },
      ]);

      write(': not yaml: [', 'shop', 'rosetta', 'shop', 'model.yaml');
      await expect(handler({}, project)).resolves.toEqual([]);
    });

    it('saves a model the user saved in the generated copy too, and the other way round', async () => {
      const generated = write(
        'old',
        'shop',
        'rosetta',
        'shop',
        'dbt',
        'models',
        'a.sql',
      );
      const model = write('select 1', 'shop', 'models', 'a.sql');
      const host = await startHost();

      emitFileDidSave(model, 'user');
      await waitFor(() => fs.readFileSync(generated, 'utf8') === 'select 1');
      expect(fs.readFileSync(generated, 'utf8')).toBe('select 1');

      fs.writeFileSync(generated, 'select 2');
      emitFileDidSave(generated, 'user');
      await waitFor(() => fs.readFileSync(model, 'utf8') === 'select 2');
      expect(fs.readFileSync(model, 'utf8')).toBe('select 2');

      // What an agent writes goes through its own tools.
      fs.writeFileSync(model, 'select 3');
      emitFileDidSave(model, 'agent');
      // Once the extension has stopped nothing is mirrored.
      await host.deactivateAll();
      emitFileDidSave(model, 'user');
      await new Promise((resolve) => {
        setTimeout(resolve, 50);
      });
      expect(fs.readFileSync(generated, 'utf8')).toBe('select 2');
    });

    it('leaves a project without a generated copy alone', async () => {
      const model = write('select 1', 'shop', 'models', 'a.sql');
      const other = write('notes', 'shop', 'README.md');
      await startHost();

      emitFileDidSave(model, 'user');
      emitFileDidSave(other, 'user');
      await new Promise((resolve) => {
        setTimeout(resolve, 50);
      });

      expect(fs.existsSync(path.join(project.path, 'rosetta'))).toBe(false);
    });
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

  describe('release names', () => {
    const realPlatform = process.platform;
    const realArch = process.arch;
    const pretend = (platform: string, arch: string) => {
      Object.defineProperty(process, 'platform', { value: platform });
      Object.defineProperty(process, 'arch', { value: arch });
    };

    afterEach(() => pretend(realPlatform, realArch));

    it('asks for the Linux package by the name each release has: a dash from 3.0.0, an underscore before', async () => {
      pretend('linux', 'x64');
      setSettings({ rosettaVersion: '2.10.1', rosettaPath: '/bin/rosetta' });
      (axios.get as jest.Mock).mockResolvedValue({
        data: [
          { tag_name: 'v3.0.0', prerelease: false, published_at: 'b' },
          { tag_name: 'v2.10.1', prerelease: false, published_at: 'a' },
        ],
      });
      await startHost();

      const info = await handlerFor('version:rosetta:check')({});

      expect(info.availableVersions[0].downloadUrl).toBe(
        'https://github.com/rosettadb/rosetta/releases/download/v3.0.0/rosetta-3.0.0-linux-x64-with-drivers.zip',
      );
      expect(info.availableVersions[1].downloadUrl).toBe(
        'https://github.com/rosettadb/rosetta/releases/download/v2.10.1/rosetta-2.10.1-linux_x64-with-drivers.zip',
      );
    });

    it('keeps the names of the other platforms as they are', async () => {
      pretend('darwin', 'arm64');
      setSettings({ rosettaVersion: '2.10.1', rosettaPath: '/bin/rosetta' });
      (axios.get as jest.Mock).mockResolvedValue({
        data: [{ tag_name: 'v3.0.0', prerelease: false, published_at: 'b' }],
      });
      await startHost();

      const info = await handlerFor('version:rosetta:check')({});

      expect(info.availableVersions[0].downloadUrl).toBe(
        'https://github.com/rosettadb/rosetta/releases/download/v3.0.0/rosetta-3.0.0-mac_aarch64-with-drivers.zip',
      );
    });
  });

  // A stand-in for the CLI: a shell script, so nothing here runs on Windows.
  describeOffWindows('what the installed CLI can do', () => {
    const CAPABILITIES = {
      schemaVersion: 1,
      version: '3.0.0',
      commands: ['capabilities', 'transfer'],
      features: { transfer: true, transferProgressJson: true },
      databases: {
        postgres: {
          extract: 'dedicated',
          apply: true,
          translatesTo: ['mysql'],
          transferDialect: 'dedicated',
          drivers: [],
        },
      },
      transfer: {
        pairs: [{ source: 'postgres', target: 'mysql', verified: true }],
      },
      driversFolder: { path: null, installed: [] },
    };

    /** Installs a script as the CLI. It notes every call next to itself. */
    const installCli = (script: string, version = '3.0.0'): string => {
      const binary = path.join(
        home,
        '.rosetta',
        `rosetta-${version}-test`,
        `rosetta-${version}-test`,
        'bin',
        'rosetta',
      );
      fs.ensureDirSync(path.dirname(binary));
      fs.writeFileSync(
        binary,
        `#!/bin/sh\necho "$*" >> "$0.calls"\n${script}\n`,
      );
      fs.chmodSync(binary, 0o755);
      setSettings({
        isSetup: 'true',
        rosettaVersion: version,
        rosettaPath: binary,
      });
      return binary;
    };

    const exportsOf = (host: ExtensionHostMain) =>
      host.getExports<RosettaCliMainExports>('rosetta.rosetta-cli')!;

    it('asks the CLI what it supports, once per installed binary', async () => {
      const binary = installCli(
        [
          'if [ "$1" = "capabilities" ]; then',
          // A driver may print a line of its own before the answer.
          '  echo "a line some driver printed"',
          `  cat <<'JSON'`,
          JSON.stringify(CAPABILITIES, null, 2),
          'JSON',
          '  exit 0',
          'fi',
          'exit 2',
        ].join('\n'),
      );
      const host = await startHost();

      await expect(exportsOf(host).getCapabilities()).resolves.toEqual(
        CAPABILITIES,
      );
      await expect(exportsOf(host).getCapabilities()).resolves.toEqual(
        CAPABILITIES,
      );
      expect(fs.readFileSync(`${binary}.calls`, 'utf8')).toBe('capabilities\n');
    });

    it('has no answer for a CLI without the capabilities command, or without a CLI', async () => {
      // Rosetta 2.x: "Unmatched argument", exit code 2.
      installCli('echo "Unmatched argument at index 0" >&2\nexit 2', '2.10.1');
      const host = await startHost();
      await expect(exportsOf(host).getCapabilities()).resolves.toBeNull();

      setSettings({ isSetup: 'true', rosettaPath: '', rosettaVersion: '' });
      await expect(exportsOf(host).getCapabilities()).resolves.toBeNull();
    });

    it('has no answer for a CLI that prints something else', async () => {
      installCli('echo "not json"\nexit 0', '3.0.1');
      const host = await startHost();
      await expect(exportsOf(host).getCapabilities()).resolves.toBeNull();
    });

    it('runs a command of the CLI in a folder, with its lines and its exit code', async () => {
      installCli(
        'echo "in $(basename "$PWD") with $ROSETTA_TEST_VALUE: $*"\necho "Error: nothing to do" >&2\nexit 3',
      );
      const host = await startHost();
      const folder = path.join(home, 'run-folder');
      fs.ensureDirSync(folder);
      const lines: string[] = [];

      const run = await exportsOf(host).run(
        ['transfer', '-s', 'a', '-t', 'b'],
        {
          cwd: folder,
          env: { ROSETTA_TEST_VALUE: 'secret-from-env' },
          onLine: (line, stream) => lines.push(`${stream}: ${line}`),
        },
      );

      await expect(run.result).resolves.toEqual({ code: 3, stopped: false });
      expect(lines.sort()).toEqual([
        'stderr: Error: nothing to do',
        'stdout: in run-folder with secret-from-env: transfer -s a -t b',
      ]);
    });

    it('stops a command that is running', async () => {
      // `exec` as the real launcher does: the process that is stopped is the one that waits.
      installCli('echo "started"\nexec sleep 30');
      const host = await startHost();
      let started: () => void = () => undefined;
      const hasStarted = new Promise<void>((resolve) => {
        started = resolve;
      });

      const run = await exportsOf(host).run(['transfer'], {
        cwd: home,
        onLine: () => started(),
      });
      await hasStarted;
      run.stop();

      await expect(run.result).resolves.toEqual({ code: null, stopped: true });
    });

    it('cannot run without a CLI', async () => {
      setSettings({ isSetup: 'true', rosettaPath: '', rosettaVersion: '' });
      const host = await startHost();

      await expect(
        exportsOf(host).run(['extract'], { cwd: home }),
      ).rejects.toThrow('The Rosetta CLI is not installed.');
    });

    it('says when a version was installed or removed', async () => {
      installCli('exit 0');
      const host = await startHost();
      const changed = jest.fn();
      const stopListening = exportsOf(host).onDidChangeRuntime(changed);

      await handlerFor('version:rosetta:uninstall')({});
      expect(changed).toHaveBeenCalledTimes(1);

      downloadForInstall.mockResolvedValue({ data: releaseZip('2.8.6') });
      await handlerFor('version:rosetta:install')({}, '2.8.6');
      expect(changed).toHaveBeenCalledTimes(2);

      stopListening();
      await handlerFor('version:rosetta:uninstall')({});
      expect(changed).toHaveBeenCalledTimes(2);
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

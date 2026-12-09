import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { app } from 'electron';
import RunnerService from '../../../../src/extensions/pipeline/main/runner.service';
import SettingsService from '../../../../src/main/services/settings.service';

jest.mock('../../../../src/main/services/settings.service', () => ({
  __esModule: true,
  default: { loadSettings: jest.fn(), saveSettings: jest.fn() },
}));

const loadSettings = SettingsService.loadSettings as jest.Mock;
const saveSettings = SettingsService.saveSettings as jest.Mock;
const binaryName =
  process.platform === 'win32' ? 'rosetta-runner.exe' : 'rosetta-runner';

describe('RunnerService.copyBundledRunnerToUserData', () => {
  const originalResourcesPath = process.resourcesPath;
  let tempDir: string;
  let bundledRunnerDir: string;
  let projectDir: string;
  let runnerRoot: string;

  const setIsPackaged = (isPackaged: boolean) =>
    Object.defineProperty(app, 'isPackaged', {
      value: isPackaged,
      configurable: true,
    });

  // A runner as the publish workflow lays it out: inside the installed app,
  // or by default in bundledRunnerDir.
  const addBundledRunner = async (runnerDir = bundledRunnerDir) => {
    await fs.outputFile(path.join(runnerDir, binaryName), 'new runner');
    await fs.outputJson(
      path.join(runnerDir, 'plugins-home', 'plugins.json'),
      {},
    );
  };

  // A runner folder already in userData, as an older Studio left it.
  const addInstalledRunner = (version: string) =>
    fs.outputFile(path.join(runnerRoot, version, binaryName), 'old runner');

  const installedRunnerFolders = async () =>
    (await fs.readdir(runnerRoot)).sort();

  beforeEach(async () => {
    tempDir = await fs.mkdtemp(path.join(os.tmpdir(), 'runner-copy-'));
    const resourcesPath = path.join(tempDir, 'resources');
    bundledRunnerDir = path.join(resourcesPath, 'resources', 'runner');
    projectDir = path.join(tempDir, 'project');
    const userDataPath = path.join(tempDir, 'userData');
    runnerRoot = path.join(userDataPath, 'runner');

    Object.defineProperty(process, 'resourcesPath', {
      value: resourcesPath,
      configurable: true,
    });
    setIsPackaged(true);
    Object.defineProperty(app, 'getAppPath', {
      value: () => projectDir,
      configurable: true,
    });
    (app.getPath as jest.Mock).mockReturnValue(userDataPath);
    (app.getVersion as jest.Mock).mockReturnValue('1.7.7');
    loadSettings.mockReset();
    saveSettings.mockReset();
  });

  afterEach(async () => {
    Object.defineProperty(process, 'resourcesPath', {
      value: originalResourcesPath,
      configurable: true,
    });
    Reflect.deleteProperty(app, 'isPackaged');
    Reflect.deleteProperty(app, 'getAppPath');
    await fs.remove(tempDir);
  });

  it('copies the bundled runner after an update and deletes every other runner folder', async () => {
    await addBundledRunner();
    await addInstalledRunner('1.7.6');
    await addInstalledRunner('1.7.2');
    await addInstalledRunner('1.7.6-backup');

    await RunnerService.copyBundledRunnerToUserData();

    const copiedBinary = path.join(runnerRoot, '1.7.7', binaryName);
    expect(await fs.readFile(copiedBinary, 'utf8')).toBe('new runner');
    expect(saveSettings).not.toHaveBeenCalled();
    expect(await installedRunnerFolders()).toEqual(['1.7.7']);
  });

  it('does nothing when this app version already has the same runner', async () => {
    await addBundledRunner();
    await addBundledRunner(path.join(runnerRoot, '1.7.7'));
    await addInstalledRunner('1.7.2');

    await RunnerService.copyBundledRunnerToUserData();

    expect(
      await fs.readFile(path.join(runnerRoot, '1.7.7', binaryName), 'utf8'),
    ).toBe('new runner');
    expect(await installedRunnerFolders()).toEqual(['1.7.2', '1.7.7']);
  });

  it('replaces a different runner already in this app version folder', async () => {
    // e.g. npm start of the same version copied an older dev runner there.
    await addBundledRunner();
    await addInstalledRunner('1.7.7');
    await fs.outputJson(
      path.join(runnerRoot, '1.7.7', 'plugins-home', 'plugins.json'),
      { old: true },
    );

    await RunnerService.copyBundledRunnerToUserData();

    expect(
      await fs.readFile(path.join(runnerRoot, '1.7.7', binaryName), 'utf8'),
    ).toBe('new runner');
    expect(
      await fs.readJson(
        path.join(runnerRoot, '1.7.7', 'plugins-home', 'plugins.json'),
      ),
    ).toEqual({});
  });

  it('copies again when the files for this app version are gone', async () => {
    await addBundledRunner();

    await RunnerService.copyBundledRunnerToUserData();

    expect(
      await fs.readFile(path.join(runnerRoot, '1.7.7', binaryName), 'utf8'),
    ).toBe('new runner');
  });

  it('leaves no runner behind when a copy fails halfway, so the next start copies again', async () => {
    await addBundledRunner();
    // The first copy writes the binary, then fails before the plugins.
    const copySpy = jest.spyOn(fs, 'copy').mockImplementationOnce((async (
      _source: string,
      destination: string,
    ) => {
      await fs.outputFile(path.join(destination, binaryName), 'partial');
      throw new Error('disk full');
    }) as never);
    const copiedBinary = path.join(runnerRoot, '1.7.7', binaryName);

    await expect(RunnerService.copyBundledRunnerToUserData()).rejects.toThrow(
      'disk full',
    );
    expect(await fs.pathExists(copiedBinary)).toBe(false);

    await RunnerService.copyBundledRunnerToUserData();
    copySpy.mockRestore();

    expect(await fs.readFile(copiedBinary, 'utf8')).toBe('new runner');
    expect(
      await fs.pathExists(
        path.join(runnerRoot, '1.7.7', 'plugins-home', 'plugins.json'),
      ),
    ).toBe(true);
    expect(await installedRunnerFolders()).toEqual(['1.7.7']);
  });

  it('copies nothing when the app has no bundled runner', async () => {
    await addInstalledRunner('1.7.6');

    await RunnerService.copyBundledRunnerToUserData();

    expect(loadSettings).not.toHaveBeenCalled();
    expect(saveSettings).not.toHaveBeenCalled();
    expect(await installedRunnerFolders()).toEqual(['1.7.6']);
  });

  it('under npm start, sets up the runner a developer copied into the project', async () => {
    setIsPackaged(false);
    await addBundledRunner(path.join(projectDir, 'resources', 'runner'));

    await RunnerService.copyBundledRunnerToUserData();

    const copiedBinary = path.join(runnerRoot, '1.7.7', binaryName);
    expect(await fs.readFile(copiedBinary, 'utf8')).toBe('new runner');
    expect(saveSettings).not.toHaveBeenCalled();
  });

  describe('under npm start, when this version already has a runner', () => {
    const originalCopyDevRunner = process.env.ROSETTA_COPY_DEV_RUNNER;

    beforeEach(async () => {
      setIsPackaged(false);
      await addBundledRunner(path.join(projectDir, 'resources', 'runner'));
      // The installed app's runner, and another version's folder.
      await addInstalledRunner('1.7.7');
      await addInstalledRunner('1.7.6');
    });

    afterEach(() => {
      if (originalCopyDevRunner === undefined) {
        delete process.env.ROSETTA_COPY_DEV_RUNNER;
      } else {
        process.env.ROSETTA_COPY_DEV_RUNNER = originalCopyDevRunner;
      }
    });

    it('keeps it and copies nothing by default', async () => {
      delete process.env.ROSETTA_COPY_DEV_RUNNER;

      await RunnerService.copyBundledRunnerToUserData();

      expect(
        await fs.readFile(path.join(runnerRoot, '1.7.7', binaryName), 'utf8'),
      ).toBe('old runner');
      expect(await installedRunnerFolders()).toEqual(['1.7.6', '1.7.7']);
    });

    it('copies the project runner over it with ROSETTA_COPY_DEV_RUNNER=1', async () => {
      process.env.ROSETTA_COPY_DEV_RUNNER = '1';

      await RunnerService.copyBundledRunnerToUserData();

      expect(
        await fs.readFile(path.join(runnerRoot, '1.7.7', binaryName), 'utf8'),
      ).toBe('new runner');
      expect(await installedRunnerFolders()).toEqual(['1.7.7']);
    });
  });
});

describe('RunnerService runner location', () => {
  let userDataPath: string;
  const installDir = () => path.join(userDataPath, 'runner', '1.7.7');

  beforeEach(async () => {
    userDataPath = await fs.mkdtemp(path.join(os.tmpdir(), 'runner-where-'));
    (app.getPath as jest.Mock).mockReturnValue(userDataPath);
    (app.getVersion as jest.Mock).mockReturnValue('1.7.7');
    loadSettings.mockReset();
  });

  afterEach(async () => {
    await fs.remove(userDataPath);
  });

  it('is worked out from the app version, never from settings', async () => {
    loadSettings.mockResolvedValue({
      runnerPath: '/old/runner',
      runnerHome: '/old/plugins-home',
      runnerVersion: '1.7.6',
    });
    expect(RunnerService.getRunnerBinaryPath()).toBe(
      path.join(installDir(), binaryName),
    );
    expect(await RunnerService.getRunnerHome()).toBeNull();
    expect(await RunnerService.getRunnerInfo()).toBeNull();

    await fs.outputFile(path.join(installDir(), binaryName), 'runner');
    await fs.outputJson(
      path.join(installDir(), 'plugins-home', 'plugins.json'),
      [],
    );

    expect(await RunnerService.getRunnerHome()).toBe(
      path.join(installDir(), 'plugins-home'),
    );
    expect(await RunnerService.getRunnerInfo()).toEqual({
      path: path.join(installDir(), binaryName),
      version: '1.7.7',
    });
    expect(loadSettings).not.toHaveBeenCalled();
  });
});

import axios from 'axios';
import fs from 'fs-extra';
import path from 'path';
import os from 'os';
import { app } from 'electron';
import AdmZip from 'adm-zip';
import { downloadForInstall } from '../../../extensionApi/studioMain/installTask';
import { SettingsService } from '../../../extensionApi/studioMain/services';
import type {
  FactoryResetTarget,
  InstallResult,
} from '../../../extensionApi/studioMain';
import type {
  RosettaCliCapabilities,
  RosettaCliRun,
  RosettaCliRunOptions,
  RosettaCliRuntime,
} from '../../../extensionApi/rosettaCli';
import { runRosettaCli } from './rosettaCliRun';
import type {
  RosettaInstallOutcome,
  RosettaVersionInfo,
} from '../shared/rosettaCliTypes';

const RELEASES_URL = 'https://api.github.com/repos/rosettadb/rosetta/releases';
const DOWNLOAD_ROOT = 'https://github.com/rosettadb/rosetta/releases/download';

const OS_NAMES: Record<string, string> = {
  darwin: 'mac',
  win32: 'win',
  linux: 'linux',
};

const ARCH_NAMES: Record<string, string> = {
  arm64: 'aarch64',
  x64: 'x64',
};

/** How long the CLI gets to say what it can do: it starts a Java runtime. */
const CAPABILITIES_TIMEOUT_MS = 60_000;

/**
 * `mac_aarch64`, `linux_x64`, ...: how a release names this machine. From
 * 3.0.0 on the Linux packages are named with a dash (`linux-x64`,
 * `linux-aarch64`); older releases keep the underscore.
 */
const platformSuffix = (version?: string): string | null => {
  const osName = OS_NAMES[process.platform];
  const archName = ARCH_NAMES[process.arch];
  if (!osName || !archName) return null;
  const major = Number((version ?? '').replace(/^v/, '').split('.')[0]);
  const separator = osName === 'linux' && major >= 3 ? '-' : '_';
  return `${osName}${separator}${archName}`;
};

const requirePlatformSuffix = (version?: string): string => {
  const suffix = platformSuffix(version);
  if (!suffix) {
    throw new Error(
      `Unsupported OS or architecture: ${process.platform}-${process.arch}`,
    );
  }
  return suffix;
};

/** The folder every managed Rosetta CLI version is unpacked into. */
const managedRoot = (): string => {
  switch (process.platform) {
    case 'darwin':
    case 'linux':
      return path.join(os.homedir(), '.rosetta');
    case 'win32':
      return 'C:/rosetta';
    default:
      throw new Error(`Unsupported platform: ${process.platform}`);
  }
};

const compareVersions = (version1: string, version2: string): number => {
  const v1Parts = version1.split('.').map(Number);
  const v2Parts = version2.split('.').map(Number);
  const maxLength = Math.max(v1Parts.length, v2Parts.length);
  for (let i = 0; i < maxLength; i += 1) {
    const v1Part = v1Parts[i] || 0;
    const v2Part = v2Parts[i] || 0;
    if (v1Part > v2Part) return 1;
    if (v1Part < v2Part) return -1;
  }
  return 0;
};

/** Where the files of one version go. */
const layoutOf = (version: string) => {
  const suffix = requirePlatformSuffix(version);
  const basePath = managedRoot();
  const folder = `rosetta-${version}-${suffix}`;
  const zipName = `${folder}-with-drivers.zip`;
  const extractPath = path.join(basePath, folder);
  // The archive holds a folder of the same name.
  const binPath = path.join(extractPath, folder, 'bin');
  return {
    basePath,
    zipName,
    downloadUrl: `${DOWNLOAD_ROOT}/v${version}/${zipName}`,
    extractPath,
    binPath,
    binaryPath: path.join(binPath, 'rosetta'),
    zipPath: path.join(basePath, zipName),
  };
};

// Told when a CLI version was installed or removed.
const runtimeListeners = new Set<() => void>();

const runtimeDidChange = () => {
  runtimeListeners.forEach((listener) => {
    try {
      listener();
    } catch {
      // One listener that fails must not keep the others from hearing it.
    }
  });
};

/**
 * The JSON object in what the CLI printed. A driver may print a line of
 * its own before it, so the object is taken from its braces.
 */
const parseCapabilities = (output: string): RosettaCliCapabilities | null => {
  const start = output.indexOf('{');
  const end = output.lastIndexOf('}');
  if (start < 0 || end <= start) return null;
  try {
    const parsed = JSON.parse(output.slice(start, end + 1));
    return typeof parsed?.schemaVersion === 'number' &&
      typeof parsed?.databases === 'object'
      ? (parsed as RosettaCliCapabilities)
      : null;
  } catch {
    return null;
  }
};

/**
 * Removes the installed version, unpacks `archive` as the new one and saves
 * where it is.
 */
const replaceInstall = async (
  version: string,
  currentPath: string | undefined,
  download: (url: string) => Promise<{ data: Buffer }>,
): Promise<ReturnType<typeof layoutOf>> => {
  const layout = layoutOf(version);

  if (currentPath && fs.existsSync(currentPath)) {
    await fs.remove(path.resolve(currentPath, '../../'));
  }

  await fs.mkdirp(layout.basePath);
  const response = await download(layout.downloadUrl);
  await fs.writeFile(layout.zipPath, response.data);

  new AdmZip(layout.zipPath).extractAllTo(layout.extractPath, true);

  const binFiles = await fs.readdir(layout.binPath);
  await Promise.all(
    binFiles.map((file) => fs.chmod(path.join(layout.binPath, file), 0o755)),
  );

  await SettingsService.saveSettings({
    rosettaVersion: version,
    rosettaPath: layout.binaryPath,
  });
  await fs.remove(layout.zipPath);
  runtimeDidChange();
  return layout;
};

/**
 * The Rosetta CLI Studio manages: which version is installed, the releases
 * that can be installed, installing and removing one. Where it is installed
 * is kept in Studio's settings (`rosettaPath`, `rosettaVersion`), where it
 * has always been.
 */
export default class RosettaCliService {
  static async getRuntime(): Promise<RosettaCliRuntime> {
    const settings = await SettingsService.loadSettings();
    const executablePath = settings.rosettaPath || null;
    const installed = !!executablePath && fs.existsSync(executablePath);
    return {
      installed,
      version: installed ? settings.rosettaVersion || null : null,
      executablePath: installed ? executablePath : null,
    };
  }

  // What the installed binary said it can do, kept per binary.
  private static capabilities: {
    key: string;
    value: Promise<RosettaCliCapabilities | null>;
  } | null = null;

  /**
   * What the installed CLI can do, asked with `rosetta capabilities`. Null
   * without a CLI, and for a CLI that has no such command (before 3.0.0).
   * The CLI is asked once per installed binary.
   */
  static async getCapabilities(): Promise<RosettaCliCapabilities | null> {
    const runtime = await RosettaCliService.getRuntime();
    if (!runtime.installed || !runtime.executablePath) return null;
    const { executablePath } = runtime;
    let modified = 0;
    try {
      modified = fs.statSync(executablePath).mtimeMs;
    } catch {
      return null;
    }
    const key = `${executablePath}\n${runtime.version}\n${modified}`;
    if (RosettaCliService.capabilities?.key !== key) {
      RosettaCliService.capabilities = {
        key,
        value: RosettaCliService.askCapabilities(executablePath),
      };
    }
    return RosettaCliService.capabilities.value;
  }

  private static async askCapabilities(
    executablePath: string,
  ): Promise<RosettaCliCapabilities | null> {
    const lines: string[] = [];
    const run = runRosettaCli(executablePath, ['capabilities'], {
      // Not a project folder: the CLI reads a main.conf of the folder it runs in.
      cwd: os.tmpdir(),
      onLine: (line, stream) => {
        if (stream === 'stdout') lines.push(line);
      },
    });
    const timer = setTimeout(run.stop, CAPABILITIES_TIMEOUT_MS);
    const { code } = await run.result;
    clearTimeout(timer);
    return code === 0 ? parseCapabilities(lines.join('\n')) : null;
  }

  /** Runs `listener` after a CLI version was installed or removed. */
  static onDidChangeRuntime(listener: () => void): () => void {
    runtimeListeners.add(listener);
    return () => {
      runtimeListeners.delete(listener);
    };
  }

  /** Runs the installed CLI with `args`. */
  static async run(
    args: string[],
    options: RosettaCliRunOptions,
  ): Promise<RosettaCliRun> {
    const runtime = await RosettaCliService.getRuntime();
    if (!runtime.installed || !runtime.executablePath) {
      throw new Error(
        'The Rosetta CLI is not installed. Install it in Settings > Rosetta CLI.',
      );
    }
    return runRosettaCli(runtime.executablePath, args, options);
  }

  /** Installs the latest release unless it is the one already installed. */
  static async installLatest(): Promise<RosettaInstallOutcome> {
    if (process.env.E2E_TESTING === 'true') {
      const dummyName =
        process.platform === 'win32' ? 'dummy-rosetta.exe' : 'dummy-rosetta';
      const dummyPath = path.join(os.tmpdir(), dummyName);
      fs.ensureFileSync(dummyPath);
      if (process.platform !== 'win32') {
        fs.chmodSync(dummyPath, 0o755);
      }
      await SettingsService.saveSettings({
        rosettaVersion: '0.0.0-test',
        rosettaPath: dummyPath,
      });
      return {
        binaryPath: dummyPath,
        version: '0.0.0-test',
        binDirectory: path.dirname(dummyPath),
        status: 'installed',
      };
    }

    const settings = await SettingsService.loadSettings();
    requirePlatformSuffix();

    const latestRelease = await axios.get(`${RELEASES_URL}/latest`);
    const version = latestRelease.data.tag_name.replace(/^v/, '');

    const alreadyInstalled =
      fs.existsSync(settings.rosettaPath || '') &&
      settings.rosettaVersion === version;
    if (alreadyInstalled) {
      return {
        binaryPath: settings.rosettaPath,
        version,
        binDirectory: path.dirname(settings.rosettaPath),
        status: 'up-to-date',
      };
    }

    const layout = await replaceInstall(version, settings.rosettaPath, (url) =>
      axios.get(url, { responseType: 'arraybuffer' }),
    );
    return {
      binaryPath: layout.binaryPath,
      version,
      binDirectory: layout.binPath,
      status: 'installed',
    };
  }

  static async checkVersions(): Promise<RosettaVersionInfo> {
    const settings = await SettingsService.loadSettings();
    const currentVersion = settings.rosettaVersion;
    const currentPath = settings.rosettaPath;

    try {
      const response = await axios.get(RELEASES_URL);
      const releases = response.data;

      const availableVersions = releases.map((release: any) => {
        const version = release.tag_name.replace(/^v/, '');
        return {
          version,
          releaseDate: release.published_at,
          isPrerelease: release.prerelease,
          downloadUrl: RosettaCliService.downloadUrlOf(version),
          isNewer: compareVersions(version, currentVersion || '0.0.0') > 0,
          isOlder: compareVersions(version, currentVersion || '0.0.0') < 0,
          releaseNotes: release.body,
        };
      });

      const latestStable = releases
        .find((r: any) => !r.prerelease)
        ?.tag_name.replace(/^v/, '');
      const latestPrerelease = releases
        .find((r: any) => r.prerelease)
        ?.tag_name.replace(/^v/, '');

      return {
        currentVersion,
        currentPath,
        availableVersions,
        latestStable,
        latestPrerelease,
      };
    } catch (error) {
      // The list could not be read (offline): show what is installed.
      return {
        currentVersion,
        currentPath,
        availableVersions: [],
        latestStable: '',
        latestPrerelease: undefined,
      };
    }
  }

  static async installVersion(version: string): Promise<InstallResult> {
    try {
      const settings = await SettingsService.loadSettings();
      const layout = await replaceInstall(
        version,
        settings.rosettaPath,
        (url) => downloadForInstall(url, { responseType: 'arraybuffer' }),
      );
      return { success: true, version, path: layout.binaryPath };
    } catch (error) {
      return {
        success: false,
        version,
        path: '',
        error:
          error instanceof Error ? error.message : 'Unknown error occurred',
      };
    }
  }

  static async uninstall(): Promise<void> {
    const settings = await SettingsService.loadSettings();
    if (settings.rosettaPath && fs.existsSync(settings.rosettaPath)) {
      await fs.remove(path.resolve(settings.rosettaPath, '../../'));
    }
    await SettingsService.saveSettings({ rosettaVersion: '', rosettaPath: '' });
    runtimeDidChange();
  }

  /**
   * The installed version's folder, for a factory reset. Null when the
   * binary Studio's settings point at is not one Studio installed. Throws
   * when that folder is a symlink, which a reset must not follow.
   */
  static async factoryResetTargets(): Promise<FactoryResetTarget[]> {
    const { rosettaPath } = await SettingsService.loadSettings();
    if (!rosettaPath?.trim()) return [];

    const root =
      process.platform === 'win32'
        ? path.resolve('C:/rosetta')
        : path.resolve(app.getPath('home'), '.rosetta');
    // The stored path is the binary. The layout is
    // <root>/<version>/<version>/bin/rosetta, so climb from the binary
    // through bin and the nested archive folder to the version folder.
    const installPath = path.resolve(rosettaPath, '../../..');
    const relative = path.relative(root, installPath);
    const isManagedChild =
      relative !== '' &&
      !relative.startsWith('..') &&
      !path.isAbsolute(relative) &&
      path.basename(installPath).startsWith('rosetta-');
    if (!isManagedChild) return [];

    if (
      (await fs.pathExists(installPath)) &&
      (await fs.lstat(installPath)).isSymbolicLink()
    ) {
      throw new Error(
        'The managed Rosetta installation uses an unsafe symlink',
      );
    }
    return [{ category: 'managed Rosetta', target: installPath }];
  }

  private static downloadUrlOf(version: string): string {
    const suffix = platformSuffix(version);
    if (!suffix) return '';
    return `${DOWNLOAD_ROOT}/v${version}/rosetta-${version}-${suffix}-with-drivers.zip`;
  }
}

import axios from 'axios';
import fs from 'fs-extra';
import { spawn } from 'child_process';
import path from 'path';
import os from 'os';
import yaml from 'js-yaml';
import SettingsService from '../../../../extensionApi/studioMain/settingsService';
import { ProjectsService } from '../../../../extensionApi/studioMain/projectsService';
import type {
  DbtAdapterCapability,
  DbtAdapterCapabilityResponse,
  DbtAdapterCompatibility,
  DbtProjectAdapterCheck,
  DbtProjectCompatibilityResult,
  DbtCoreVersionListItem,
  DbtVersionChangePlan,
  DbtVersionChangePlanRequest,
  DbtVersionChangeRequest,
  DbtVersionListOptions,
  DbtVersionListResponse,
  InstalledDbtCoreInfo,
  InstalledPythonPackagesResponse,
  PythonPackageActionRequest,
  PythonPackageInstallVersionRequest,
  PythonPackageInstallVersionResponse,
  PythonPackageVersionListItem,
  PythonPackageVersionListResponse,
} from '../../shared/dbtRuntimeTypes';
import {
  DBT_ADAPTER_PACKAGES,
  getPackageInstallSource,
  getPipInstallRequirement,
  isSourceInstalledPackage,
} from '../../shared/dbtAdapterPackages';
import { listDeclaredAdapterPackages } from './declaredAdapters';
import { INSTALL_CANCELLED_MESSAGE } from '../../../../extensionApi/studioMain/installTasksShared';
import {
  INSTALL_TIMEOUT_MS,
  type InstallTaskControl,
} from '../../../../extensionApi/studioMain/installTask';

type VersionTriple = {
  major: number;
  minor: number;
  patch: number;
  preRank: number;
  preNumber: number;
};

type PypiProjectJson = {
  releases?: Record<string, { yanked?: boolean }[]>;
};

type ProcessResult = {
  exitCode: number | null;
  stdout: string;
  stderr: string;
};

type ProcessOptions = {
  cwd?: string;
  env?: Record<string, string | undefined>;
  // Passed by installs running in the task manager queue.
  control?: InstallTaskControl;
};

// pip prints this before it starts replacing files; stopping after it would
// leave a half-installed package.
const PIP_INSTALL_PHASE_MARKER = 'Installing collected packages';

const PROCESS_TIMEOUT_MS = 5 * 60 * 1000;

const ADAPTER_PACKAGES = DBT_ADAPTER_PACKAGES;

// Keep in sync with DBT_V2_BUILT_IN_ADAPTERS in shared/dbtAdapterPackages.ts.
const V2_ADAPTERS: Record<
  string,
  Omit<DbtAdapterCapability, 'adapter' | 'displayName' | 'source'>
> = {
  snowflake: {
    status: 'preview',
    driver: 'adbc',
    requiresNetworkOnFirstUse: true,
    canExecute: true,
    notes:
      'v2 preview adapter. Validate authentication and project behavior before production use.',
  },
  bigquery: {
    status: 'preview',
    driver: 'adbc',
    requiresNetworkOnFirstUse: true,
    canExecute: true,
    notes:
      'v2 preview adapter. Validate authentication and project behavior before production use.',
  },
  redshift: {
    status: 'preview',
    driver: 'adbc',
    requiresNetworkOnFirstUse: true,
    canExecute: true,
    notes:
      'v2 preview adapter. Validate authentication and project behavior before production use.',
  },
  databricks: {
    status: 'preview',
    driver: 'adbc',
    requiresNetworkOnFirstUse: true,
    canExecute: true,
    notes:
      'v2 preview adapter. Validate authentication and project behavior before production use.',
  },
  duckdb: {
    status: 'preview',
    driver: 'native',
    requiresNetworkOnFirstUse: false,
    canExecute: true,
    notes:
      'v2 preview adapter. Validate project behavior before production use.',
  },
};

const adapterDisplayName = (adapter: string | null): string => {
  if (!adapter) return 'Unknown adapter';
  const labels: Record<string, string> = {
    bigquery: 'BigQuery',
    databricks: 'Databricks',
    duckdb: 'DuckDB',
    kinetica: 'Kinetica',
    postgres: 'PostgreSQL',
    redshift: 'Redshift',
    snowflake: 'Snowflake',
  };
  return labels[adapter] ?? adapter;
};

const normalizeAdapter = (value: string | undefined | null): string | null => {
  const adapter = value?.trim().toLowerCase();
  if (!adapter) return null;
  return adapter === 'ducklake' ? 'duckdb' : adapter;
};

// dbt 1.x ships on PyPI as `dbt-core`. dbt 2.x ships as `dbt-oss` (Apache-2.0);
// `dbt-core` 2.x only ever published pre-releases whose prebuilt binary reports
// the matching dbt-oss version, so they can never pass executable verification.
const DBT_V1_PACKAGE = 'dbt-core';
const DBT_V2_PACKAGE = 'dbt-oss';
const DBT_RUNTIME_PACKAGES = [DBT_V1_PACKAGE, DBT_V2_PACKAGE] as const;
const MIN_PYTHON_MINOR_FOR_V2 = 11;

const STUDIO_PYTHON_PACKAGES = [
  ...DBT_RUNTIME_PACKAGES,
  ...ADAPTER_PACKAGES,
  'sqlglot',
] as const;

/**
 * The packages this service installs, removes and looks up: Studio's own
 * and the adapter packages the databases of extensions declared.
 */
const allowedPythonPackages = (): Set<string> =>
  new Set<string>([
    ...STUDIO_PYTHON_PACKAGES,
    ...listDeclaredAdapterPackages().map((declared) => declared.packageName),
  ]);

const VERSION_PATTERN =
  /^[0-9]+(?:\.[0-9]+)*(?:(?:a|b|rc)[0-9]+)?(?:\.post[0-9]+)?(?:\.dev[0-9]+)?$/i;

const normalizeVersion = (version: string): string =>
  version
    .trim()
    .toLowerCase()
    .replace(/^v/, '')
    .replace(/-alpha[.-]?/, 'a')
    .replace(/-beta[.-]?/, 'b')
    .replace(/-rc[.-]?/, 'rc');

const parseVersionTriple = (version: string): VersionTriple | null => {
  const cleaned = normalizeVersion(version);
  const match = cleaned.match(
    /^([0-9]+)(?:\.([0-9]+))?(?:\.([0-9]+))?(?:(a|b|rc)([0-9]+))?/,
  );
  if (!match) return null;

  const major = Number(match[1] ?? 0);
  const minor = Number(match[2] ?? 0);
  const patch = Number(match[3] ?? 0);
  const preLabel = match[4] ?? null;
  let preRank = 3;
  if (preLabel === 'a') preRank = 0;
  if (preLabel === 'b') preRank = 1;
  if (preLabel === 'rc') preRank = 2;
  const preNumber = Number(match[5] ?? 0);

  if (Number.isNaN(major) || Number.isNaN(minor) || Number.isNaN(patch)) {
    return null;
  }

  return { major, minor, patch, preRank, preNumber };
};

const compareVersions = (a: string, b: string): number => {
  const va = parseVersionTriple(a);
  const vb = parseVersionTriple(b);
  if (!va || !vb) return a.localeCompare(b);

  if (va.major !== vb.major) return va.major > vb.major ? 1 : -1;
  if (va.minor !== vb.minor) return va.minor > vb.minor ? 1 : -1;
  if (va.patch !== vb.patch) return va.patch > vb.patch ? 1 : -1;

  if (va.preRank !== vb.preRank) return va.preRank > vb.preRank ? 1 : -1;
  if (va.preNumber !== vb.preNumber) {
    return va.preNumber > vb.preNumber ? 1 : -1;
  }
  return 0;
};

const isPrerelease = (version: string): boolean => {
  const v = parseVersionTriple(version);
  return v ? v.preRank < 3 : false;
};

const isV2Version = (version: string): boolean =>
  (parseVersionTriple(version)?.major ?? 0) >= 2;

const getDbtPackageForVersion = (version: string): string =>
  isV2Version(version) ? DBT_V2_PACKAGE : DBT_V1_PACKAGE;

const releaseVersions = (
  releases: PypiProjectJson['releases'] | null,
  keep: (version: VersionTriple) => boolean,
): string[] =>
  Object.entries(releases ?? {})
    .filter(([, files]) =>
      files.some((releaseFile) => releaseFile.yanked !== true),
    )
    .map(([version]) => version)
    .filter((version) => {
      const parsed = parseVersionTriple(version);
      return parsed !== null && keep(parsed);
    });

const parsePipShowVersion = (output: string): string | null => {
  const versionMatch = output.match(/^Version:\s*(.+)$/m);
  return versionMatch ? versionMatch[1].trim() : null;
};

const isValidPackageVersion = (version: string): boolean =>
  VERSION_PATTERN.test(normalizeVersion(version));

const outputReportsVersion = (output: string, expected: string): boolean => {
  const expectedNormalized = normalizeVersion(expected);
  const reportedVersions =
    output.match(
      /\bv?[0-9]+\.[0-9]+(?:\.[0-9]+)?(?:-(?:alpha|beta|rc)[.-]?[0-9]+|(?:a|b|rc)[0-9]+)?\b/gi,
    ) ?? [];

  return reportedVersions.some(
    (reported) => normalizeVersion(reported) === expectedNormalized,
  );
};

const classifyVersionChange = (
  preview: boolean,
  comparison: number,
): DbtVersionChangePlan['direction'] => {
  if (preview) return 'preview-install';
  if (comparison > 0) return 'upgrade';
  if (comparison < 0) return 'downgrade';
  return 'reinstall';
};

const summarizeProcessResult = (
  command: 'parse' | 'compile',
  result: ProcessResult,
): string => {
  const output = (result.stderr || result.stdout || '').trim();
  if (output) return output.slice(-12000);
  if (result.exitCode === 0) return `${command} completed successfully.`;
  return `${command} failed without diagnostic output.`;
};

const getDbtExecutableForPython = (python: string): string => {
  return path.join(
    path.dirname(python),
    process.platform === 'win32' ? 'dbt.exe' : 'dbt',
  );
};

const runProcess = (
  command: string,
  args: string[],
  options?: ProcessOptions,
): Promise<ProcessResult> => {
  return new Promise((resolve, reject) => {
    const control = options?.control;
    const child = spawn(command, args, {
      shell: false,
      ...(options?.cwd ? { cwd: options.cwd } : {}),
      ...(options?.env ? { env: options.env } : {}),
      // Installs never wait for typed input (pip would otherwise hang on a
      // prompt nobody sees) and print unbuffered, so the install-phase marker
      // arrives as soon as pip writes it.
      ...(control
        ? {
            stdio: ['ignore', 'pipe', 'pipe'] as ['ignore', 'pipe', 'pipe'],
            env: {
              ...(options?.env ?? process.env),
              PIP_NO_INPUT: '1',
              PYTHONUNBUFFERED: '1',
            },
          }
        : {}),
    });
    let stdout = '';
    let stderr = '';
    let settled = false;
    let reachedInstallPhase = false;
    let stopRequested = false;
    // pip installs and uninstalls run in the background install queue and
    // can take several minutes (a chosen version reinstalls ~90
    // dependencies); quick commands (pip show, dbt --version/parse) keep 5.
    const timeoutMs = control ? INSTALL_TIMEOUT_MS : PROCESS_TIMEOUT_MS;

    const timeout = setTimeout(() => {
      if (settled) return;
      settled = true;
      try {
        child.kill('SIGTERM');
      } catch {
        // The process may have exited before the timeout callback ran.
      }
      reject(new Error(`Process timed out after ${timeoutMs}ms: ${command}`));
    }, timeoutMs);

    const finish = (callback: () => void) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      callback();
    };

    if (control) {
      // Settles only once pip has exited (see 'close' below), so its files
      // are released before anything deletes or reinstalls them.
      const stopProcess = () => {
        if (settled) return;
        stopRequested = true;
        try {
          child.kill('SIGTERM');
        } catch {
          // The process may already have exited.
        }
      };
      if (control.signal.aborted) stopProcess();
      else
        control.signal.addEventListener('abort', stopProcess, { once: true });
    }

    child.stdout?.on('data', (data) => {
      stdout += String(data);
      if (
        control &&
        !reachedInstallPhase &&
        stdout.includes(PIP_INSTALL_PHASE_MARKER)
      ) {
        reachedInstallPhase = true;
        control.markUnsafeToStop();
      }
    });

    child.stderr?.on('data', (data) => {
      stderr += String(data);
    });

    child.on('error', (error) => {
      finish(() =>
        reject(stopRequested ? new Error(INSTALL_CANCELLED_MESSAGE) : error),
      );
    });

    child.on('close', (exitCode) => {
      finish(() =>
        stopRequested
          ? reject(new Error(INSTALL_CANCELLED_MESSAGE))
          : resolve({ exitCode, stdout, stderr }),
      );
    });
  });
};

const getPythonExecutable = async (pythonPath?: string): Promise<string> => {
  const settings = await SettingsService.loadSettings();
  const configuredPython = settings.pythonPath?.trim();

  if (!configuredPython || !(await fs.pathExists(configuredPython))) {
    throw new Error(
      'Managed Python environment not found. Install Python from Settings first.',
    );
  }

  if (
    pythonPath &&
    path.resolve(pythonPath) !== path.resolve(configuredPython)
  ) {
    throw new Error(
      'The requested Python executable is not the app-managed environment.',
    );
  }

  return configuredPython;
};

export class DbtCoreVersionService {
  static async listDbtCoreVersions(
    options?: DbtVersionListOptions,
  ): Promise<DbtVersionListResponse> {
    const [coreReleases, ossReleases] = await Promise.all(
      DBT_RUNTIME_PACKAGES.map((packageName) =>
        this.fetchPypiProjectJson(packageName)
          .then((projectJson) => projectJson.releases ?? {})
          .catch(() => null),
      ),
    );

    if (!coreReleases && !ossReleases) {
      return {
        versions: [],
        latestStable: null,
        currentVersion:
          (await SettingsService.loadSettings()).dbtVersion || null,
      };
    }

    const includePrerelease = options?.includePrerelease ?? false;
    const limit = Math.min(Math.max(Math.floor(options?.limit ?? 5), 1), 100);

    const allVersions = [
      ...releaseVersions(coreReleases, (v) => v.major < 2),
      ...releaseVersions(ossReleases, (v) => v.major >= 2),
    ].sort((a, b) => compareVersions(b, a));

    const stableVersions = allVersions.filter((v) => !isPrerelease(v));
    const versions = (includePrerelease ? allVersions : stableVersions).slice(
      0,
      limit,
    );

    // v1 and v2 are separate runtimes, so each major line gets its own
    // "latest stable" marker.
    const latestStableByMajor = new Map<number, string>();
    stableVersions.forEach((v) => {
      const { major } = parseVersionTriple(v) as VersionTriple;
      if (!latestStableByMajor.has(major)) latestStableByMajor.set(major, v);
    });

    const latestStable = stableVersions.length > 0 ? stableVersions[0] : null;
    const settings = await SettingsService.loadSettings();

    const out: DbtCoreVersionListItem[] = versions.map((v) => ({
      version: v,
      isPrerelease: isPrerelease(v),
      isLatestStable:
        latestStableByMajor.get(
          (parseVersionTriple(v) as VersionTriple).major,
        ) === v,
      isInstalled: v === settings.dbtVersion,
      channel: isPrerelease(v) ? 'preview' : 'stable',
    }));

    return {
      versions: out,
      latestStable,
      currentVersion: settings.dbtVersion || null,
    };
  }

  static async listPackageVersions(
    packageName: string | undefined,
  ): Promise<PythonPackageVersionListResponse> {
    const safeName = String(packageName ?? '').trim();
    if (!allowedPythonPackages().has(safeName)) {
      return {
        packageName: safeName,
        versions: [],
        latestStable: null,
      };
    }

    if (!safeName) {
      return {
        packageName: '',
        versions: [],
        latestStable: null,
      };
    }

    // Source-installed adapters are not published on PyPI, so there is no
    // version list to offer. The UI falls back to "install latest from source".
    if (isSourceInstalledPackage(safeName)) {
      return {
        packageName: safeName,
        versions: [],
        latestStable: null,
      };
    }

    let projectJson: PypiProjectJson;

    try {
      projectJson = await this.fetchPypiProjectJson(safeName);
    } catch {
      return {
        packageName: safeName,
        versions: [],
        latestStable: null,
      };
    }

    const versions = Object.entries(projectJson.releases ?? {})
      .filter(([, files]) =>
        files.some((releaseFile) => releaseFile.yanked !== true),
      )
      .map(([version]) => version)
      .filter((v) => parseVersionTriple(v) !== null)
      .filter((v) => !isPrerelease(v))
      .sort((a, b) => compareVersions(b, a));

    const latestStable = versions.length > 0 ? versions[0] : null;
    const latestFive = versions.slice(0, 5);

    const out: PythonPackageVersionListItem[] = latestFive.map((v) => ({
      version: v,
      isPrerelease: false,
    }));

    return {
      packageName: safeName,
      versions: out,
      latestStable,
    };
  }

  static async getInstalledPackages(): Promise<InstalledPythonPackagesResponse> {
    const python = await getPythonExecutable();
    const entries = await Promise.all(
      [...allowedPythonPackages()].map(async (packageName) => {
        const result = await runProcess(python, [
          '-m',
          'pip',
          'show',
          packageName,
        ]);
        const version =
          result.exitCode === 0 ? parsePipShowVersion(result.stdout) : null;
        return version ? ([packageName, version] as const) : null;
      }),
    );
    const packages = Object.fromEntries(
      entries.filter((entry): entry is readonly [string, string] => !!entry),
    );

    return { packages };
  }

  static async installLatestPackage(
    req: PythonPackageActionRequest,
    control?: InstallTaskControl,
  ): Promise<PythonPackageInstallVersionResponse> {
    const packageName = String(req.packageName ?? '').trim();
    if (
      !allowedPythonPackages().has(packageName) ||
      (DBT_RUNTIME_PACKAGES as readonly string[]).includes(packageName)
    ) {
      return { ok: false, error: `Package not allowed: ${packageName}` };
    }

    try {
      const python = await getPythonExecutable(req.pythonPath);
      const install = await runProcess(
        python,
        [
          '-m',
          'pip',
          'install',
          '--upgrade',
          '--no-cache-dir',
          getPipInstallRequirement(packageName),
        ],
        { control },
      );
      if (install.exitCode !== 0) {
        return {
          ok: false,
          error: install.stderr || install.stdout || 'Package install failed.',
        };
      }

      const shown = await runProcess(python, [
        '-m',
        'pip',
        'show',
        packageName,
      ]);
      const installedVersion = parsePipShowVersion(shown.stdout);
      return installedVersion
        ? { ok: true, installedVersion }
        : { ok: false, error: `Unable to verify ${packageName}.` };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  static async uninstallPackage(
    req: PythonPackageActionRequest,
    control?: InstallTaskControl,
  ): Promise<PythonPackageInstallVersionResponse> {
    const packageName = String(req.packageName ?? '').trim();
    if (!allowedPythonPackages().has(packageName)) {
      return { ok: false, error: `Package not allowed: ${packageName}` };
    }

    try {
      const python = await getPythonExecutable(req.pythonPath);
      const uninstall = await runProcess(
        python,
        ['-m', 'pip', 'uninstall', '--yes', packageName],
        { control },
      );
      if (uninstall.exitCode !== 0) {
        return {
          ok: false,
          error:
            uninstall.stderr || uninstall.stdout || 'Package uninstall failed.',
        };
      }

      if ((DBT_RUNTIME_PACKAGES as readonly string[]).includes(packageName)) {
        const settings = await SettingsService.loadSettings();
        await SettingsService.saveSettings({
          ...settings,
          dbtPath: '',
          dbtVersion: '',
        });
      }
      return { ok: true };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  static async planVersionChange(
    request: DbtVersionChangePlanRequest,
  ): Promise<DbtVersionChangePlan> {
    const targetVersion = String(request.targetVersion ?? '').trim();
    if (!isValidPackageVersion(targetVersion)) {
      throw new Error(`Invalid dbt-core version: ${targetVersion}`);
    }

    const settings = await SettingsService.loadSettings();
    const managedPython = parseVersionTriple(settings.pythonVersion ?? '');
    if (
      isV2Version(targetVersion) &&
      managedPython &&
      (managedPython.major < 3 ||
        (managedPython.major === 3 &&
          managedPython.minor < MIN_PYTHON_MINOR_FOR_V2))
    ) {
      throw new Error(
        `dbt Core ${targetVersion} requires Python 3.${MIN_PYTHON_MINOR_FOR_V2} or newer; the managed Python is ${settings.pythonVersion}. Install a newer Python from the Python settings first.`,
      );
    }

    const currentVersion = settings.dbtVersion || null;
    const preview = isPrerelease(targetVersion);
    const comparison = currentVersion
      ? compareVersions(targetVersion, currentVersion)
      : 1;
    const direction = classifyVersionChange(preview, comparison);
    const currentParsed = currentVersion
      ? parseVersionTriple(currentVersion)
      : null;
    const targetParsed = parseVersionTriple(targetVersion);
    const isMajorVersionChange =
      !!currentParsed &&
      !!targetParsed &&
      currentParsed.major !== targetParsed.major;
    const adapters =
      request.includeAdapters === false
        ? []
        : await this.inspectAdapterCompatibility(targetVersion);
    const warnings = [
      ...(isMajorVersionChange
        ? [
            'This is a major dbt-core version change. Project parsing, CLI flags, packages, and adapters may require migration.',
          ]
        : []),
      ...(preview
        ? [
            'Preview releases can change without notice and should be tested before production use.',
            'Apache dbt-core package provenance is required for this v2/preview installation.',
          ]
        : []),
    ];

    return {
      currentVersion,
      targetVersion,
      direction,
      channel: preview ? 'preview' : 'stable',
      isMajorVersionChange,
      globalImpactWarning:
        'This changes the global dbt-core version used by all local projects. Projects that require another version may fail until you switch back.',
      warnings,
      adapters,
      rollbackVersion: currentVersion,
    };
  }

  static async installVersionChange(
    request: DbtVersionChangeRequest,
    control?: InstallTaskControl,
  ): Promise<PythonPackageInstallVersionResponse> {
    const previousSettings = await SettingsService.loadSettings();
    const plan = await this.planVersionChange(request);
    const result = await this.installDbtCoreVersion(
      {
        pythonPath: request.pythonPath,
        packageName: 'dbt-core',
        version: request.targetVersion,
      },
      control,
    );
    return {
      ...result,
      previousVersion: plan.currentVersion,
      previousDbtPath: previousSettings.dbtPath || null,
      adapterWarnings: plan.adapters,
    };
  }

  static async installPackageVersion(
    req: PythonPackageInstallVersionRequest,
    control?: InstallTaskControl,
  ): Promise<PythonPackageInstallVersionResponse> {
    const safeName = String(req.packageName ?? '').trim();

    if ((DBT_RUNTIME_PACKAGES as readonly string[]).includes(safeName)) {
      return this.installDbtCoreVersion(req, control);
    }

    return this.installGenericPythonPackageVersion(req, control);
  }

  static async installDbtCoreVersion(
    req: PythonPackageInstallVersionRequest,
    control?: InstallTaskControl,
  ): Promise<PythonPackageInstallVersionResponse> {
    const safeVersion = String(req.version ?? '').trim();

    if (!safeVersion) {
      return { ok: false, error: 'version is required' };
    }
    if (!isValidPackageVersion(safeVersion)) {
      return { ok: false, error: `Invalid dbt-core version: ${safeVersion}` };
    }

    const packageName = getDbtPackageForVersion(safeVersion);
    const otherRuntimePackage =
      packageName === DBT_V1_PACKAGE ? DBT_V2_PACKAGE : DBT_V1_PACKAGE;

    try {
      const python = await getPythonExecutable(req.pythonPath);
      // Both runtime packages own the `dbt` module and console script, so the
      // other one has to go before this install or the files get interleaved.
      await runProcess(
        python,
        ['-m', 'pip', 'uninstall', '--yes', otherRuntimePackage],
        { control },
      );
      const installResult = await runProcess(
        python,
        [
          '-m',
          'pip',
          'install',
          '--upgrade',
          '--force-reinstall',
          '--no-cache-dir',
          `${packageName}==${safeVersion}`,
        ],
        { control },
      );

      if (installResult.exitCode !== 0) {
        return {
          ok: false,
          error:
            installResult.stderr ||
            installResult.stdout ||
            `pip install failed with exit code ${installResult.exitCode}`,
        };
      }

      const installed = await this.verifyDbtInstall(python);
      if (
        !installed.isDbtCorePackage ||
        !installed.isExecutableVerified ||
        installed.version !== safeVersion
      ) {
        return {
          ok: false,
          error:
            `Installed dbt-core verification failed. Expected ${safeVersion}, found ${
              installed.version || 'unknown'
            }. ${installed.error ?? ''}`.trim(),
        };
      }

      if (installed.hasProprietaryDbtPackage) {
        return {
          ok: false,
          error:
            'Unsupported dbt distribution detected. Rosetta supports Apache dbt-core only.',
        };
      }

      const settings = await SettingsService.loadSettings();
      const { dbtPath } = installed;
      if (!dbtPath) {
        return {
          ok: false,
          error: 'Installed dbt-core executable was not found.',
        };
      }
      await SettingsService.saveSettings({
        ...settings,
        dbtPath,
        dbtVersion: installed.version,
      });

      return {
        ok: true,
        installedVersion: installed.version,
        dbtPath,
      };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  static async verifyDbtInstall(
    pythonPath?: string,
  ): Promise<InstalledDbtCoreInfo> {
    const python = await getPythonExecutable(pythonPath);
    const coreShow = await runProcess(python, [
      '-m',
      'pip',
      'show',
      DBT_V1_PACKAGE,
    ]);
    const ossShow = await runProcess(python, [
      '-m',
      'pip',
      'show',
      DBT_V2_PACKAGE,
    ]);
    const runtimeVersions = [coreShow, ossShow]
      .map((pipShow) =>
        pipShow.exitCode === 0 ? parsePipShowVersion(pipShow.stdout) : null,
      )
      .filter((shownVersion): shownVersion is string => !!shownVersion);
    const proprietaryDbt = await runProcess(python, [
      '-m',
      'pip',
      'show',
      'dbt',
    ]);
    // Exactly one runtime package may own the `dbt` executable.
    const version = runtimeVersions.length === 1 ? runtimeVersions[0] : null;

    const dbtExecutable = getDbtExecutableForPython(python);
    let dbtVersionOutput: string | undefined;
    let isExecutableVerified = false;
    let verificationError: string | undefined;

    if (runtimeVersions.length > 1) {
      verificationError = `Both ${DBT_RUNTIME_PACKAGES.join(' and ')} are installed in the managed environment. Reinstall the version you want from the list.`;
    } else if (await fs.pathExists(dbtExecutable)) {
      try {
        const dbtVersion = await runProcess(dbtExecutable, ['--version']);
        dbtVersionOutput = [dbtVersion.stdout, dbtVersion.stderr]
          .filter(Boolean)
          .join('\n')
          .trim();
        isExecutableVerified =
          dbtVersion.exitCode === 0 &&
          !!version &&
          outputReportsVersion(dbtVersionOutput, version);
        if (!isExecutableVerified) {
          verificationError =
            'The managed dbt executable did not report the installed dbt-core version.';
        }
      } catch (error) {
        verificationError =
          error instanceof Error
            ? error.message
            : 'Unable to run dbt --version.';
      }
    } else {
      verificationError = `dbt executable not found at ${dbtExecutable}`;
    }

    return {
      version,
      pythonPath: python,
      dbtPath: (await fs.pathExists(dbtExecutable)) ? dbtExecutable : null,
      dbtVersionOutput,
      isDbtCorePackage: !!version,
      isExecutableVerified,
      hasProprietaryDbtPackage: proprietaryDbt.exitCode === 0,
      error: verificationError,
    };
  }

  static async getInstalledDbtCore(): Promise<InstalledDbtCoreInfo> {
    try {
      return await this.verifyDbtInstall();
    } catch (error) {
      const settings = await SettingsService.loadSettings();
      return {
        version: null,
        pythonPath: settings.pythonPath || '',
        dbtPath: null,
        isDbtCorePackage: false,
        isExecutableVerified: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  static async checkCurrentProjectCompatibility(): Promise<DbtProjectCompatibilityResult> {
    const project = await ProjectsService.getSelectedProject();
    if (!project) {
      return {
        ok: false,
        diagnostics: [],
        recommendations: [],
        error: 'No current project is selected.',
      };
    }

    const installed = await this.getInstalledDbtCore();
    if (!installed.isExecutableVerified || !installed.dbtPath) {
      return {
        ok: false,
        projectName: project.name,
        projectPath: project.path,
        diagnostics: [],
        recommendations: [],
        error:
          installed.error ||
          'The active dbt-core installation is not verified.',
      };
    }

    const adapterCheck = await this.checkProjectAdapterCompatibility(
      project.path,
      installed.version,
    );
    if (!adapterCheck.adapter.canExecute) {
      return {
        ok: false,
        projectName: project.name,
        projectPath: project.path,
        diagnostics: [],
        recommendations: [
          'Switch the global dbt runtime to a stable v1 release in Settings before running this project.',
        ],
        error: `${adapterCheck.adapter.displayName}: ${adapterCheck.adapter.notes}`,
      };
    }

    const temporaryRoot = await fs.mkdtemp(
      path.join(os.tmpdir(), 'rosetta-dbt-compatibility-'),
    );
    const commandEnvironment = {
      ...process.env,
      DBT_TARGET_PATH: path.join(temporaryRoot, 'target'),
      DBT_LOG_PATH: path.join(temporaryRoot, 'logs'),
    };
    const diagnostics: DbtProjectCompatibilityResult['diagnostics'] = [];

    try {
      const parseResult = await runProcess(
        installed.dbtPath,
        ['parse', '--project-dir', project.path],
        { cwd: project.path, env: commandEnvironment },
      );
      diagnostics.push({
        command: 'parse',
        ok: parseResult.exitCode === 0,
        exitCode: parseResult.exitCode,
        summary: summarizeProcessResult('parse', parseResult),
      });

      if (parseResult.exitCode === 0) {
        const compileResult = await runProcess(
          installed.dbtPath,
          ['compile', '--project-dir', project.path],
          { cwd: project.path, env: commandEnvironment },
        );
        diagnostics.push({
          command: 'compile',
          ok: compileResult.exitCode === 0,
          exitCode: compileResult.exitCode,
          summary: summarizeProcessResult('compile', compileResult),
        });
      }

      return {
        ok: diagnostics.length === 2 && diagnostics.every((item) => item.ok),
        projectName: project.name,
        projectPath: project.path,
        diagnostics,
        recommendations: [
          'Run dbt deps manually if package dependencies need refreshing; it can modify dependency artifacts and require network access.',
          ...(installed.version?.startsWith('2.')
            ? [
                'Treat parse or compile failures as v2 migration diagnostics and resolve deprecated flags, macros, packages, and behavior changes before production use.',
              ]
            : []),
        ],
      };
    } catch (error) {
      return {
        ok: false,
        projectName: project.name,
        projectPath: project.path,
        diagnostics,
        recommendations: [],
        error:
          error instanceof Error
            ? error.message
            : 'Compatibility check failed.',
      };
    } finally {
      await fs.remove(temporaryRoot);
    }
  }

  private static async installGenericPythonPackageVersion(
    req: PythonPackageInstallVersionRequest,
    control?: InstallTaskControl,
  ): Promise<PythonPackageInstallVersionResponse> {
    const safeName = String(req.packageName ?? '').trim();
    const safeVersion = String(req.version ?? '').trim();

    if (!allowedPythonPackages().has(safeName)) {
      return {
        ok: false,
        error: `Package not allowed: ${safeName || '(empty)'}`,
      };
    }

    if (!safeName) {
      return { ok: false, error: 'packageName is required' };
    }
    if (!safeVersion) {
      return { ok: false, error: 'version is required' };
    }
    if (!isValidPackageVersion(safeVersion)) {
      return { ok: false, error: `Invalid package version: ${safeVersion}` };
    }
    const source = getPackageInstallSource(safeName);
    if (source) {
      return {
        ok: false,
        error: `${safeName} is installed from ${source.homepage} and does not publish versions on PyPI. Use "Install latest" instead.`,
      };
    }

    try {
      const python = await getPythonExecutable(req.pythonPath);
      const result = await runProcess(
        python,
        [
          '-m',
          'pip',
          'install',
          '--upgrade',
          '--force-reinstall',
          '--no-cache-dir',
          `${safeName}==${safeVersion}`,
        ],
        { control },
      );

      if (result.exitCode !== 0) {
        return {
          ok: false,
          error:
            result.stderr ||
            result.stdout ||
            `pip install failed with exit code ${result.exitCode}`,
        };
      }

      const shown = await runProcess(python, ['-m', 'pip', 'show', safeName]);
      const installedVersion =
        shown.exitCode === 0 ? parsePipShowVersion(shown.stdout) : null;
      if (installedVersion !== safeVersion) {
        return {
          ok: false,
          error: `Installed package verification failed. Expected ${safeVersion}, found ${installedVersion || 'unknown'}.`,
        };
      }

      return { ok: true, installedVersion };
    } catch (error) {
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  private static async resolveProjectAdapter(projectPath?: string): Promise<{
    adapter: string | null;
    source: DbtAdapterCapability['source'];
    projectPath?: string;
  }> {
    const selected = await ProjectsService.getSelectedProject();
    const resolvedPath = projectPath || selected?.path;
    if (selected && selected.path === resolvedPath && selected.connection?.type)
      return {
        adapter: normalizeAdapter(selected.connection.type),
        source: 'connection',
        projectPath: resolvedPath,
      };
    if (!resolvedPath) return { adapter: null, source: 'unresolved' };
    try {
      const projectConfig = yaml.load(
        await fs.readFile(path.join(resolvedPath, 'dbt_project.yml'), 'utf8'),
      ) as { profile?: string } | undefined;
      const profiles = yaml.load(
        await fs.readFile(path.join(resolvedPath, 'profiles.yml'), 'utf8'),
      ) as Record<string, any> | undefined;
      const profile =
        projectConfig?.profile && profiles?.[projectConfig.profile];
      const output = profile?.target
        ? profile?.outputs?.[profile.target]
        : Object.values(profile?.outputs ?? {})[0];
      return {
        adapter: normalizeAdapter(output?.type),
        source: output?.type ? 'profiles.yml' : 'unresolved',
        projectPath: resolvedPath,
      };
    } catch {
      return { adapter: null, source: 'unresolved', projectPath: resolvedPath };
    }
  }

  private static capabilityFor(
    adapter: string | null,
    source: DbtAdapterCapability['source'],
    isV2: boolean,
  ): DbtAdapterCapability {
    if (!isV2)
      return {
        adapter,
        displayName: adapterDisplayName(adapter),
        status: adapter ? 'supported' : 'unknown',
        driver: 'unknown',
        requiresNetworkOnFirstUse: false,
        canExecute: true,
        source,
        notes: adapter
          ? 'dbt Core v1 uses separately installed Python adapter packages. Confirm the matching package is installed.'
          : 'Could not determine the project adapter. Verify profiles.yml before running.',
      };
    if (!adapter)
      return {
        adapter: null,
        displayName: adapterDisplayName(null),
        status: 'unknown',
        driver: 'unknown',
        requiresNetworkOnFirstUse: false,
        canExecute: false,
        source,
        notes:
          'Rosetta could not determine this project adapter. v2 execution is blocked until the connection or profiles.yml identifies it.',
      };
    const capability = V2_ADAPTERS[adapter];
    if (capability)
      return {
        adapter,
        displayName: adapterDisplayName(adapter),
        source,
        ...capability,
      };
    return {
      adapter,
      displayName: adapterDisplayName(adapter),
      status: 'unsupported',
      driver: 'unknown',
      requiresNetworkOnFirstUse: false,
      canExecute: false,
      source,
      notes: `${adapterDisplayName(adapter)} is not available in Rosetta's dbt Core v2 compatibility table. Switch to dbt Core v1 for this project.`,
    };
  }

  static async getActiveAdapterCapabilities(
    projectPath?: string,
    detectedDbtCoreVersion?: string | null,
  ): Promise<DbtAdapterCapabilityResponse> {
    const dbtCoreVersion =
      detectedDbtCoreVersion === undefined
        ? ((await SettingsService.loadSettings()).dbtVersion ?? null)
        : detectedDbtCoreVersion;
    let runtime: DbtAdapterCapabilityResponse['runtime'] = 'unknown';
    if (dbtCoreVersion?.startsWith('2.')) runtime = 'v2';
    if (dbtCoreVersion?.startsWith('1.')) runtime = 'v1';
    const resolved = await this.resolveProjectAdapter(projectPath);
    const adapter = this.capabilityFor(
      resolved.adapter,
      resolved.source,
      runtime === 'v2',
    );
    return {
      dbtCoreVersion,
      runtime,
      packageProvenance:
        runtime === 'unknown' ? 'unverified' : 'apache-dbt-core',
      projectPath: resolved.projectPath,
      adapters: [adapter],
    };
  }

  /**
   * Whether a dbt adapter (`postgres`, `snowflake`, ...) can run on the
   * installed dbt, by its name alone: the same answer a project with that
   * adapter gets.
   */
  static async getAdapterCapability(
    adapterType: string,
  ): Promise<DbtAdapterCapability> {
    const dbtCoreVersion =
      (await SettingsService.loadSettings()).dbtVersion ?? null;
    return this.capabilityFor(
      normalizeAdapter(adapterType),
      'connection',
      dbtCoreVersion?.startsWith('2.') === true,
    );
  }

  static async checkProjectAdapterCompatibility(
    projectPath?: string,
    detectedDbtCoreVersion?: string | null,
  ): Promise<DbtProjectAdapterCheck> {
    const result = await this.getActiveAdapterCapabilities(
      projectPath,
      detectedDbtCoreVersion,
    );
    return { ...result, adapter: result.adapters[0] };
  }

  private static async inspectAdapterCompatibility(
    targetVersion: string,
  ): Promise<DbtAdapterCompatibility[]> {
    const python = await getPythonExecutable();
    const target = parseVersionTriple(targetVersion);
    const adapters: (DbtAdapterCompatibility | null)[] = await Promise.all(
      ADAPTER_PACKAGES.map(async (packageName) => {
        const result = await runProcess(python, [
          '-m',
          'pip',
          'show',
          packageName,
        ]);
        const installedVersion =
          result.exitCode === 0 ? parsePipShowVersion(result.stdout) : null;
        if (!installedVersion) return null;

        const adapter = parseVersionTriple(installedVersion);
        if (target && adapter && target.major === adapter.major) {
          return {
            packageName,
            installedVersion,
            status: 'likely-compatible' as const,
            message: `Installed major version matches dbt-core ${targetVersion}; verify the adapter's published compatibility range.`,
          };
        }
        if (target && target.major >= 2) {
          let message = `Compatibility with dbt-core ${targetVersion} is not proven. A v2-capable adapter may be required.`;
          if (packageName === 'dbt-postgres') {
            message = `Postgres is not supported safely by dbt-core ${targetVersion}. Rosetta blocks v2 Postgres execution; use a stable dbt-core v1 release for Postgres projects.`;
          } else if (packageName === 'dbt-kinetica') {
            message = `dbt-kinetica requires dbt-core 1.8 to 1.x and does not support dbt-core ${targetVersion}. Rosetta blocks v2 Kinetica execution; use a stable dbt-core v1 release for Kinetica projects.`;
          }
          return {
            packageName,
            installedVersion,
            status: 'warning' as const,
            message,
          };
        }
        return {
          packageName,
          installedVersion,
          status: 'unknown' as const,
          message: `Confirm this adapter supports dbt-core ${targetVersion} after the version change.`,
        };
      }),
    );

    return adapters.filter(
      (adapter): adapter is DbtAdapterCompatibility => adapter !== null,
    );
  }

  private static async fetchPypiProjectJson(
    packageName: string,
  ): Promise<PypiProjectJson> {
    const url = `https://pypi.org/pypi/${encodeURIComponent(packageName)}/json`;
    const res = await axios.get(url, { timeout: 15000 });
    return res.data as PypiProjectJson;
  }
}

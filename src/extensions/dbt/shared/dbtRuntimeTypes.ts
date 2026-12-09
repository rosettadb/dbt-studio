// What the dbt runtime channels (`dbt:*`) take and return: the dbt
// versions, switching between them, the adapter packages, and whether the
// adapter of a project can run on the installed dbt.

export type DbtCoreVersionListItem = {
  version: string;
  isPrerelease: boolean;
  isLatestStable: boolean;
  isInstalled: boolean;
  channel: 'stable' | 'preview';
};

export type DbtVersionListOptions = {
  includePrerelease?: boolean;
  limit?: number;
};

export type DbtVersionListResponse = {
  versions: DbtCoreVersionListItem[];
  latestStable: string | null;
  currentVersion: string | null;
};

export type PythonPackageVersionListItem = {
  version: string;
  isPrerelease?: boolean;
};

export type PythonPackageVersionListRequest = {
  packageName: string;
};

export type PythonPackageVersionListResponse = {
  packageName: string;
  versions: PythonPackageVersionListItem[];
  latestStable: string | null;
};

export type PythonPackageInstallVersionRequest = {
  pythonPath?: string;
  packageName: string;
  version: string;
};

export type DbtAdapterCompatibility = {
  packageName: string;
  installedVersion: string;
  status: 'likely-compatible' | 'warning' | 'unknown';
  message: string;
};

export type PythonPackageInstallVersionResponse = {
  ok: boolean;
  error?: string;
  installedVersion?: string;
  dbtPath?: string;
  previousVersion?: string | null;
  previousDbtPath?: string | null;
  adapterWarnings?: DbtAdapterCompatibility[];
};

export type PythonPackageActionRequest = {
  pythonPath?: string;
  packageName: string;
};

export type InstalledPythonPackagesResponse = {
  packages: Record<string, string>;
};

export type InstalledDbtCoreInfo = {
  version: string | null;
  pythonPath: string;
  dbtPath: string | null;
  dbtVersionOutput?: string;
  isDbtCorePackage: boolean;
  isExecutableVerified: boolean;
  hasProprietaryDbtPackage?: boolean;
  error?: string;
};

export type DbtVersionChangeDirection =
  | 'upgrade'
  | 'downgrade'
  | 'reinstall'
  | 'preview-install';

export type DbtVersionChangePlanRequest = {
  targetVersion: string;
  includeAdapters?: boolean;
};

export type DbtVersionChangePlan = {
  currentVersion: string | null;
  targetVersion: string;
  direction: DbtVersionChangeDirection;
  channel: 'stable' | 'preview';
  isMajorVersionChange: boolean;
  globalImpactWarning: string;
  warnings: string[];
  adapters: DbtAdapterCompatibility[];
  rollbackVersion: string | null;
};

export type DbtVersionChangeRequest = DbtVersionChangePlanRequest & {
  pythonPath?: string;
};

export type DbtCompatibilityDiagnostic = {
  command: 'parse' | 'compile';
  ok: boolean;
  exitCode: number | null;
  summary: string;
};

export type DbtProjectCompatibilityResult = {
  ok: boolean;
  projectName?: string;
  projectPath?: string;
  diagnostics: DbtCompatibilityDiagnostic[];
  recommendations: string[];
  error?: string;
};

export type DbtAdapterSupportStatus =
  | 'supported'
  | 'preview'
  | 'experimental'
  | 'unsupported'
  | 'unknown';

export type DbtAdapterDriver = 'builtin' | 'adbc' | 'native' | 'unknown';

export type DbtAdapterCapability = {
  adapter: string | null;
  displayName: string;
  status: DbtAdapterSupportStatus;
  driver: DbtAdapterDriver;
  requiresNetworkOnFirstUse: boolean;
  canExecute: boolean;
  source: 'connection' | 'profiles.yml' | 'unresolved';
  notes: string;
};

export type DbtAdapterCapabilityResponse = {
  dbtCoreVersion: string | null;
  runtime: 'v1' | 'v2' | 'unknown';
  packageProvenance: 'apache-dbt-core' | 'unverified';
  projectPath?: string;
  adapters: DbtAdapterCapability[];
};

export type DbtProjectAdapterCheck = DbtAdapterCapabilityResponse & {
  adapter: DbtAdapterCapability;
};

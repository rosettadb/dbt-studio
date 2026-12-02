/**
 * Files Studio creates (main.duckdb on a fresh install, new warehouse files,
 * DuckDB-backed DuckLake catalogs) are written so DuckDB 1.4 and newer can
 * read them: dbt on Python duckdb 1.4 / 1.5 and Studio 1.8 keep working.
 * Existing files always keep their own storage version.
 */
export const STUDIO_STORAGE_COMPAT_VERSION = 'v1.4.0';

/** Folder next to main.duckdb holding the copy made before DuckDB 2.0. */
export const PRE_V2_BACKUP_DIRNAME = 'main.duckdb.pre-2.0-backup';

/** New DuckLake catalogs use the 1.0 spec, which DuckDB 1.5 can read. */
export const STUDIO_DUCKLAKE_SPEC_VERSION = '1.0';

/**
 * DuckDB 2.0 settings that bring back 1.x SQL behaviour, so saved 1.x SQL
 * runs unchanged in Studio. Applied to every instance Studio opens while
 * the "DuckDB 1.x SQL compatibility" switch is on (the default).
 */
export const LEGACY_SQL_COMPAT_SETTINGS: Readonly<Record<string, string>> = {
  // `x -> x + 1` lambdas (`lambda x: x + 1` keeps working too)
  lambda_syntax: 'enable_single_arrow',
  // `~` / `!~` match the whole string
  regex_match_operator_semantics: 'full',
  // `//` and `%` by zero give NULL instead of an error
  error_on_division_by_zero: 'false',
  // an error inside a transaction doesn't abort it
  default_transaction_invalidation_policy: 'SYNTACTIC_ERRORS_DO_NOT_INVALIDATE',
  // untyped NULL columns get the 1.x type
  legacy_disable_null_type: 'true',
};

/**
 * DuckDB engine version from the `@duckdb/node-api` package version: the
 * `-r.N` suffix is the node binding's release number, not DuckDB's.
 * (Reading the package itself happens in the main process,
 * `getDuckDbEngineVersion` in main/utils/duckdbEngineVersion.ts.)
 */
export function engineVersionFromPackage(packageVersion: string): string {
  return packageVersion.replace(/-r\.\d+$/, '');
}

/**
 * DuckDB storage version numbers as they appear in the "Trying to read a
 * database file with version number N" error. 999 is what DuckDB writes
 * for 2.0+ files in the header, so older builds print 999, not 69.
 */
const STORAGE_NUMBER_LABELS: Record<number, string> = {
  64: 'DuckDB 0.10 – 1.1',
  65: 'DuckDB 1.2',
  66: 'DuckDB 1.3',
  67: 'DuckDB 1.4',
  68: 'DuckDB 1.5',
  69: 'DuckDB 2.0',
  999: 'DuckDB 2.0 or newer',
};

export function storageNumberLabel(storageNumber: number): string {
  return (
    STORAGE_NUMBER_LABELS[storageNumber] ??
    (storageNumber > 69 ? 'a newer DuckDB' : `storage ${storageNumber}`)
  );
}

/**
 * Turns DuckDB's `storage_version` tag (e.g. `v1.4.0+`, read from
 * `duckdb_databases()`) into the text shown in Settings.
 */
export function storageVersionLabel(tag: string | undefined | null): string {
  if (!tag) return 'Unknown';
  const match = /^v?(\d+)\.(\d+)/.exec(tag);
  if (!match) return tag;
  return `${tag} (readable by DuckDB ${match[1]}.${match[2]} and newer)`;
}

export type DuckDbVersionMatch = {
  level: 'ok' | 'info' | 'warning';
  message: string;
};

const parseMajorMinor = (version: string): [number, number] | null => {
  const match = /^v?(\d+)\.(\d+)/.exec(version.trim());
  return match ? [Number(match[1]), Number(match[2])] : null;
};

/**
 * Compares the Python `duckdb` that dbt uses with the app's engine. Returns
 * null when there is nothing to compare (no Python duckdb, e.g. dbt-oss,
 * whose embedded engine version is not published).
 */
export function compareDuckDbVersions(
  pythonVersion: string | null | undefined,
  appVersion: string | null | undefined,
): DuckDbVersionMatch | null {
  if (!pythonVersion || !appVersion) return null;
  const python = parseMajorMinor(pythonVersion);
  const app = parseMajorMinor(appVersion);
  if (!python || !app) return null;
  const [pyMajor, pyMinor] = python;
  const [appMajor, appMinor] = app;
  const minCompat = parseMajorMinor(STUDIO_STORAGE_COMPAT_VERSION) ?? [1, 4];

  if (pyMajor === appMajor && pyMinor === appMinor) {
    return {
      level: 'ok',
      message: `dbt and Studio both use DuckDB ${appMajor}.${appMinor}.`,
    };
  }
  if (pyMajor > appMajor || (pyMajor === appMajor && pyMinor > appMinor)) {
    return {
      level: 'warning',
      message: `dbt uses DuckDB ${pythonVersion}, which is newer than Studio's DuckDB ${appVersion}. Files dbt creates may not open in Studio.`,
    };
  }
  if (
    pyMajor < minCompat[0] ||
    (pyMajor === minCompat[0] && pyMinor < minCompat[1])
  ) {
    return {
      level: 'warning',
      message: `dbt uses DuckDB ${pythonVersion}. Studio creates files that need DuckDB ${minCompat[0]}.${minCompat[1]} or newer, so dbt may not open them. Upgrade the duckdb Python package.`,
    };
  }
  return {
    level: 'info',
    message: `dbt uses DuckDB ${pythonVersion} and Studio uses DuckDB ${appVersion}. Files Studio creates stay readable by dbt. SQL that relies on DuckDB 1.x behaviour can give different results in dbt than in Studio when 1.x SQL compatibility is on.`,
  };
}

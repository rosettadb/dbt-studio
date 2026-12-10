import type { DbtEngine, DbtRuntime } from '../../../extensionApi/dbt';

/** The engine of a dbt version: 2.x is the Rust engine, 1.x dbt Core on Python. */
export const engineOfVersion = (
  version: string | null | undefined,
): DbtEngine | null => {
  if (!version) return null;
  return version.startsWith('2.') ? 'v2' : 'v1';
};

/**
 * The runtime as Studio's settings record it: where the installed dbt is
 * (`dbtPath`) and which version it reported when it was installed
 * (`dbtVersion`).
 */
export const runtimeFromSettings = (
  settings: { dbtPath?: string; dbtVersion?: string } | undefined | null,
): DbtRuntime => {
  const executablePath = settings?.dbtPath || null;
  const version = settings?.dbtVersion || null;
  return {
    installed: executablePath !== null,
    engine: executablePath ? engineOfVersion(version) : null,
    version: executablePath ? version : null,
    executablePath,
  };
};

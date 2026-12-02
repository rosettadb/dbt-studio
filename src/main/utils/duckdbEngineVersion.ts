import { engineVersionFromPackage } from '../../shared/duckdbVersion';

/** Used when the package version can't be read. */
const FALLBACK_ENGINE_VERSION = '2.0.1';

/** The bundled DuckDB engine version, e.g. `2.0.1`. */
export function getDuckDbEngineVersion(): string {
  try {
    // eslint-disable-next-line global-require, @typescript-eslint/no-var-requires
    const pkg = require('@duckdb/node-api/package.json');
    if (pkg?.version) return engineVersionFromPackage(String(pkg.version));
  } catch {
    // fall through
  }
  return FALLBACK_ENGINE_VERSION;
}

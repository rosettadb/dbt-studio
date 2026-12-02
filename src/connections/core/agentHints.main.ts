import { getDuckDbEngineVersion } from '../../main/utils/duckdbEngineVersion';

export type AgentName = 'sql' | 'analytics' | 'notebooks';

export type AgentHintContext = {
  agent: AgentName;
  /** The type string the agent received (may be an alias such as 'postgresql'). */
  requestedType: string;
  duckdbVersion: string;
  ducklakeVersion: string;
};

/** DuckLake is a DuckDB extension (not a JS package), version is fixed. */
export const DUCKLAKE_EXTENSION_VERSION = '1.1';

/** The lookup each agent does today (sqlAgent.ts lines 38-50). */
export function resolveDuckDbVersion(): string {
  return getDuckDbEngineVersion();
}

/**
 * DuckDB 2.0 syntax for agents. It runs whether Studio's 1.x SQL settings
 * are on or off, in dbt on DuckDB 2.x, and (`lambda`) on DuckDB 1.4+.
 */
export const DUCKDB_V2_DIALECT_HINT = `- Lambdas: write \`lambda x: x + 1\`, not \`x -> x + 1\` (the arrow form is deprecated in DuckDB 2.0).
- Integer division (\`//\`) and modulo (\`%\`) by zero raise an error: wrap them in \`TRY(...)\` when the divisor can be 0.
- S3 credentials go in a secret (\`CREATE SECRET\`), never in the URL (\`s3://...?s3_access_key_id=\` is refused).`;

/** Today's `default:` text in all three agents. */
export const defaultAgentHint = (type: string): string =>
  `\n\n## Dialect Specifics\nYou are connected to a ${type} database. Ensure all queries use the correct dialect for this database.`;

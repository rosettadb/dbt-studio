import {
  descriptorFor,
  type ConnectionInput,
  type SupportedConnectionTypes,
} from './registry.shared';
import {
  Connection,
  type MainConfEntry,
  type RosettaConfContext,
  type RosettaSupport,
  type SecretMaterializer,
} from './core/Connection.main';
import { defaultEnvFieldValue } from './core/envFields.shared';
import SecureStorageService from '../main/services/secureStorage.service';
import {
  connectorFromDefinition,
  getConnector,
  listConnectors,
  registerConnector,
  type ConnectionDefinition,
} from './core/connectorRegistry.main';
import { ConnectionDbt } from './core/ConnectionDbt.main';
import {
  defaultAgentHint,
  resolveDuckDbVersion,
  DUCKLAKE_EXTENSION_VERSION,
  type AgentName,
} from './core/agentHints.main';
import { PostgresConnector } from './postgres/PostgresConnector.main';
import { SnowflakeConnector } from './snowflake/SnowflakeConnector.main';
import { BigQueryConnector } from './bigquery/BigQueryConnector.main';
import { RedshiftConnector } from './redshift/RedshiftConnector.main';
import { DatabricksConnector } from './databricks/DatabricksConnector.main';
import { DuckDBConnector } from './duckdb/DuckDBConnector.main';
import { SQLiteConnector } from './sqlite/SQLiteConnector.main';
import { KineticaConnector } from './kinetica/KineticaConnector.main';
import { OracleConnector } from './oracle/OracleConnector.main';
import { MySqlConnector } from './mysql/MySqlConnector.main';
import { SpannerConnector } from './spanner/SpannerConnector.main';
import { DuckLakeConnector } from './ducklake/DuckLakeConnector.main';

/** Studio's own databases: one instance each. A missing key fails tsc. */
export const connectors: {
  readonly [K in SupportedConnectionTypes]: Connection<any>;
} = {
  postgres: new PostgresConnector(),
  snowflake: new SnowflakeConnector(),
  bigquery: new BigQueryConnector(),
  redshift: new RedshiftConnector(),
  databricks: new DatabricksConnector(),
  duckdb: new DuckDBConnector(),
  sqlite: new SQLiteConnector(),
  kinetica: new KineticaConnector(),
  oracle: new OracleConnector(),
  mysql: new MySqlConnector(),
  spanner: new SpannerConnector(),
  ducklake: new DuckLakeConnector(),
};

// Studio's own databases come in through the same call extensions use.
Object.values(connectors).forEach((connector) => registerConnector(connector));

export { connectorFromDefinition, getConnector, registerConnector };
export type { ConnectionDefinition };

/** Type or alias ('postgresql'). For the agents. */
export function findConnector(
  typeOrAlias: string | undefined,
): Connection<any> | undefined {
  const descriptor = descriptorFor(typeOrAlias);
  return descriptor ? getConnector(descriptor.type) : undefined;
}

/**
 * Whether the Rosetta CLI can reach a saved connection through Studio, and
 * why not when it cannot. A type nobody registered is not supported.
 */
export function rosettaSupportOf(conn: ConnectionInput): RosettaSupport {
  const connector = getConnector(conn?.type);
  if (!connector) {
    return {
      supported: false,
      reason: `Unsupported connection type: ${conn?.type}`,
    };
  }
  return connector.rosettaSupport(conn);
}

/**
 * A saved connection's entry in a Rosetta CLI config (main.conf), under the
 * name `entryName`. Secrets are references or files, never values.
 */
export async function rosettaConfEntryOf(
  conn: ConnectionInput,
  entryName: string,
  ctx: RosettaConfContext,
): Promise<MainConfEntry> {
  const connector = getConnector(conn?.type);
  if (!connector) {
    throw new Error(`Unsupported connection type: ${conn?.type}`);
  }
  const support = connector.rosettaSupport(conn);
  if (!support.supported) throw new Error(support.reason);
  const resolved = await connector.resolveSecrets(conn, () => conn.name);
  return connector.rosettaConfEntry(resolved, entryName, ctx);
}

export function isDbtConnector(
  connector: Connection<any> | undefined,
): connector is ConnectionDbt<any, any> {
  return connector instanceof ConnectionDbt;
}

export function getDbtConnector(
  type: string | undefined,
): ConnectionDbt<any, any> | undefined {
  const connector = getConnector(type);
  return isDbtConnector(connector) ? connector : undefined;
}

export function requireConnector(
  type: string | undefined,
  message: string,
): Connection<any> {
  const connector = getConnector(type);
  if (!connector) throw new Error(message);
  return connector;
}

export function requireDbtConnector(
  type: string | undefined,
  message: string,
): ConnectionDbt<any, any> {
  const connector = getDbtConnector(type);
  if (!connector) throw new Error(message);
  return connector;
}

/** The class that imports a profiles.yml output of this `type:`. Unique (tested). */
export function dbtConnectorForAdapter(
  adapterType: string,
): ConnectionDbt<any, any> | undefined {
  return listConnectors().find(
    (c): c is ConnectionDbt<any, any> =>
      isDbtConnector(c) && c.dbtAdapterType === adapterType,
  );
}

/** The agents' "## Dialect Specifics" block. */
export function agentHintFor(type: string, agent: AgentName): string {
  const ctx = {
    agent,
    requestedType: type,
    duckdbVersion: resolveDuckDbVersion(),
    ducklakeVersion: DUCKLAKE_EXTENSION_VERSION,
  };
  return findConnector(type)?.agentHint(ctx) ?? defaultAgentHint(type);
}

/** setConnectionEnvVariable: a secret written to a file instead of process.env. */
export function findSecretMaterializer(
  envKey: string,
):
  | { materialize: SecretMaterializer['materialize']; connectionName: string }
  | undefined {
  const match = listConnectors()
    .flatMap((connector) => connector.secretMaterializers)
    .find((m) => envKey.startsWith(m.prefix));
  return match
    ? {
        materialize: match.materialize,
        connectionName: envKey.slice(match.prefix.length),
      }
    : undefined;
}

/**
 * What a Rosetta CLI run needs in its environment to read an entry
 * `rosettaConfEntryOf` wrote: a value for every
 * `${db-<field>-<connection name>}` in it, from the keystore, or else from
 * the connection's own settings (its host, its database). A secret a
 * driver takes only as a file (BigQuery's service account key) is written
 * by its connector, which puts the variables into Studio's own
 * environment; those are not in the result.
 */
export async function rosettaEnvironmentOf(
  conn: ConnectionInput,
  entry: MainConfEntry,
): Promise<Record<string, string>> {
  const suffix = `-${conn.name}`;
  const keys = new Set<string>();
  JSON.stringify(entry).replace(/\$\{(db-[^}]+)\}/g, (_match, key: string) => {
    if (key.endsWith(suffix)) keys.add(key);
    return '';
  });

  const env: Record<string, string> = {};
  // One after the other: a connector that writes a key file does it once.
  // eslint-disable-next-line no-restricted-syntax
  for (const key of keys) {
    const field = key.slice('db-'.length, key.length - suffix.length);
    // eslint-disable-next-line no-await-in-loop
    const stored = await SecureStorageService.getCredential(key as any);
    const value = stored || defaultEnvFieldValue(conn as any, field);
    if (value) {
      const materializer = findSecretMaterializer(key);
      if (materializer) {
        // eslint-disable-next-line no-await-in-loop
        await materializer.materialize(materializer.connectionName, value);
      } else {
        env[key] = String(value);
      }
    }
  }
  return env;
}

/** Replaces sanitizeBigQueryKeyfile at every database.json write. Same signature. */
export function sanitizeForStorage<
  T extends { connection?: { type?: string } },
>(item: T): T {
  const { connection } = item;
  if (connection) {
    getConnector(connection.type)?.sanitizeStoredConnection(
      connection as ConnectionInput,
    );
  }
  return item;
}

export function disposeConnectors(): void {
  listConnectors().forEach((connector) => connector.dispose());
}

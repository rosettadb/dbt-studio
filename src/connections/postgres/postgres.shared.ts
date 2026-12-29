import type { ConnectionBase, DBTConnectionBase } from '../core/types.shared';
import {
  DEFAULT_SECRETS,
  type ConnectionDescriptor,
} from '../core/descriptor.shared';

export type PgSslMode = 'disable' | 'require' | 'verify-ca' | 'verify-full';

export const PG_SSL_MODES: PgSslMode[] = [
  'require',
  'verify-ca',
  'verify-full',
];

export type PostgresConnection = ConnectionBase & {
  type: 'postgres';
  host: string;
  port: number;
  keepalives_idle?: number;
  ssl?: boolean;
  sslMode?: PgSslMode;
  sslRootCert?: string;
  sslRejectUnauthorized?: boolean;
};

export function resolvePgSslMode(
  conn: Pick<PostgresConnection, 'ssl' | 'sslMode' | 'sslRejectUnauthorized'>,
): PgSslMode {
  if (conn.sslMode) return conn.sslMode;
  if (!conn.ssl) return 'disable';
  return conn.sslRejectUnauthorized ? 'verify-full' : 'require';
}

export type PostgresDBTConnection = DBTConnectionBase & {
  type: 'postgres';
  host: string;
  port: number;
  keepalives_idle?: number;
  ssl?: boolean;
};

export const postgresDescriptor: ConnectionDescriptor<
  'postgres',
  PostgresConnection
> = {
  type: 'postgres',
  displayName: 'PostgreSQL',
  aliases: ['postgresql'],
  capabilities: {
    dbt: true,
    nativeExport: false,
    icebergCatalog: true,
    listedByDefault: true,
    dbtV2: false,
  },
  secrets: DEFAULT_SECRETS,
  sql: {
    rules: { quote: 'double', folding: 'lower', limit: 'limit' },
    renameViewColumns: true,
  },
  lineageDialect: 'postgres',
  dbtAdapterLabel: 'Postgres',
};

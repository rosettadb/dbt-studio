import fs from 'fs';
import type { ConnectionOptions } from 'tls';
import { resolvePgSslMode, type PostgresConnection } from './postgres.shared';

export function buildPgSsl(
  conn: Pick<
    PostgresConnection,
    'ssl' | 'sslMode' | 'sslRootCert' | 'sslRejectUnauthorized'
  >,
): ConnectionOptions | undefined {
  const mode = resolvePgSslMode(conn);
  if (mode === 'disable') return undefined;
  if (mode === 'require') return { rejectUnauthorized: false };
  return {
    rejectUnauthorized: true,
    ...(conn.sslRootCert && { ca: fs.readFileSync(conn.sslRootCert, 'utf8') }),
    ...(mode === 'verify-ca' && { checkServerIdentity: () => undefined }),
  };
}

const mockClientConfigs: any[] = [];
jest.mock('pg', () => {
  class Client {
    constructor(config: unknown) {
      mockClientConfigs.push(config);
    }

    connect = jest.fn(async () => undefined);

    query = jest.fn(async () => ({
      rows: [{ connection_test: 1 }],
      fields: [],
      rowCount: 1,
    }));

    end = jest.fn(async () => undefined);
  }
  return { __esModule: true, Client, default: { Client } };
});

/* eslint-disable import/first */
import fs from 'fs';
import os from 'os';
import path from 'path';
import type { PostgresConnection } from '../../../src/types/backend';
import { buildPgSsl } from '../../../src/connections/postgres/postgres.ssl.main';
import { resolvePgSslMode } from '../../../src/connections/postgres/postgres.shared';
import {
  executePostgresQuery,
  testPostgresConnection,
} from '../../../src/connections/postgres/postgres.client.main';
import PGSchemaExtractor from '../../../src/connections/postgres/postgres.extractor.main';
import { PostgresConnector } from '../../../src/connections/postgres/PostgresConnector.main';
/* eslint-enable import/first */

const base = {
  type: 'postgres',
  name: 'rds',
  host: 'db.abc.us-east-1.rds.amazonaws.com',
  port: 5432,
  username: 'u',
  password: 'p',
  database: 'db',
  schema: 'public',
} as unknown as PostgresConnection;

describe('resolvePgSslMode', () => {
  it.each([
    [{}, 'disable'],
    [{ ssl: false }, 'disable'],
    [{ ssl: true }, 'require'],
    [{ ssl: true, sslRejectUnauthorized: true }, 'verify-full'],
    [{ ssl: true, sslMode: 'verify-ca' as const }, 'verify-ca'],
  ])('reads %j as %s (older saved connections too)', (conn, expected) => {
    expect(resolvePgSslMode(conn)).toBe(expected);
  });
});

describe('buildPgSsl', () => {
  const certFile = path.join(os.tmpdir(), 'pg-ssl-test-ca.pem');
  beforeAll(() => fs.writeFileSync(certFile, 'CERT'));
  afterAll(() => fs.rmSync(certFile, { force: true }));

  it('gives no SSL options for disable', () => {
    expect(buildPgSsl({ sslMode: 'disable' })).toBeUndefined();
    expect(buildPgSsl({})).toBeUndefined();
  });

  it('encrypts without a certificate check for require (works with RDS)', () => {
    expect(buildPgSsl({ sslMode: 'require' })).toEqual({
      rejectUnauthorized: false,
    });
  });

  it('checks CA and host name for verify-full, with the given CA', () => {
    const ssl = buildPgSsl({ sslMode: 'verify-full', sslRootCert: certFile });
    expect(ssl).toEqual({ rejectUnauthorized: true, ca: 'CERT' });
  });

  it('checks the CA but not the host name for verify-ca', () => {
    const ssl = buildPgSsl({ sslMode: 'verify-ca', sslRootCert: certFile });
    expect(ssl?.rejectUnauthorized).toBe(true);
    expect(ssl?.ca).toBe('CERT');
    expect(ssl?.checkServerIdentity?.('other.host', {} as any)).toBeUndefined();
  });

  it('returns a query error when the root certificate cannot be read', async () => {
    const result = await executePostgresQuery(
      {
        ...base,
        sslMode: 'verify-full',
        sslRootCert: path.join(os.tmpdir(), 'missing-pg-ca.pem'),
      },
      'select 1',
    );
    expect(result.success).toBe(false);
    expect(result.error).toMatch(/ENOENT/);
  });
});

describe('dbt profile carries the SSL mode', () => {
  const connector = new PostgresConnector();

  it('writes sslmode and sslrootcert to the dbt profile', async () => {
    const out = await connector.toProfileOutput({
      ...base,
      sslMode: 'verify-full',
      sslRootCert: '/certs/rds.pem',
    });
    expect(out.sslmode).toBe('verify-full');
    expect(out.sslrootcert).toBe('/certs/rds.pem');
  });

  it('writes no sslmode when SSL is off', async () => {
    const out = await connector.toProfileOutput(base);
    expect(out.sslmode).toBeUndefined();
  });
});

describe('Postgres SSL options are the same on every path', () => {
  const sslOfEveryPath = async (conn: PostgresConnection) => {
    mockClientConfigs.length = 0;
    await testPostgresConnection(conn);
    await executePostgresQuery(conn, 'select 1');
    // eslint-disable-next-line no-new
    new PGSchemaExtractor({
      user: conn.username,
      host: conn.host,
      database: conn.database,
      password: conn.password,
      port: conn.port,
      ssl: conn.ssl,
      sslMode: conn.sslMode,
      sslRootCert: conn.sslRootCert,
      sslRejectUnauthorized: conn.sslRejectUnauthorized,
    });
    return mockClientConfigs.map((c) => c.ssl);
  };

  it('uses the same options for test, query and schema loading with require', async () => {
    expect(
      await sslOfEveryPath({ ...base, ssl: true, sslMode: 'require' }),
    ).toEqual([
      { rejectUnauthorized: false },
      { rejectUnauthorized: false },
      { rejectUnauthorized: false },
    ]);
  });

  it('uses the same options on every path for an older connection set to verify', async () => {
    expect(
      await sslOfEveryPath({ ...base, ssl: true, sslRejectUnauthorized: true }),
    ).toEqual([
      { rejectUnauthorized: true },
      { rejectUnauthorized: true },
      { rejectUnauthorized: true },
    ]);
  });

  it('uses no SSL anywhere when SSL is off', async () => {
    expect(await sslOfEveryPath(base)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });
});

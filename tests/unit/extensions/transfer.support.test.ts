import type { RosettaCliCapabilities } from '../../../src/extensionApi/rosettaCli';
import {
  availabilityOf,
  driverFor,
  endpointsOf,
  type TransferConnection,
} from '../../../src/extensions/transfer/main/transferSupport';

// A cut of what `rosetta capabilities` prints.
const capabilities = (
  overrides: Partial<RosettaCliCapabilities> = {},
): RosettaCliCapabilities => ({
  schemaVersion: 1,
  version: '3.0.0',
  commands: ['apply', 'capabilities', 'extract', 'transfer'],
  features: {
    transfer: true,
    transferProgressJson: true,
    applySafeMode: true,
    applyDryRun: true,
    connectionDriver: true,
  },
  databases: {
    postgres: {
      extract: 'dedicated',
      apply: true,
      translatesTo: ['duckdb', 'mysql'],
      transferDialect: 'dedicated',
      drivers: [],
    },
    duckdb: {
      extract: 'dedicated',
      apply: true,
      translatesTo: ['postgres'],
      transferDialect: 'default',
      drivers: [],
    },
    databricks: {
      extract: 'dedicated',
      apply: false,
      translatesTo: [],
      transferDialect: 'default',
      drivers: [],
    },
  },
  transfer: {
    pairs: [
      { source: 'postgres', target: 'duckdb', verified: true },
      { source: 'duckdb', target: 'postgres', verified: true },
      { source: 'postgres', target: 'postgres', verified: false },
      { source: 'duckdb', target: 'duckdb', verified: true },
    ],
  },
  driversFolder: {
    path: '/opt/rosetta/drivers',
    installed: ['duckdb_jdbc-1.5.6.0.jar', 'duckdb_jdbc-2.0.1.0.jar'],
  },
  ...overrides,
});

const connection = (
  connectionId: string,
  type: string,
  label: string,
  reason?: string,
): TransferConnection => ({
  connectionId,
  name: `${connectionId}-name`,
  type,
  label,
  support: reason ? { supported: false, reason } : { supported: true },
});

describe('whether the installed Rosetta CLI can transfer', () => {
  it('is not available without a CLI, or with one that cannot say what it supports', () => {
    expect(availabilityOf(null, false)).toEqual({
      available: false,
      reason: 'The Rosetta CLI is not installed.',
    });
    // A 2.x CLI has no `capabilities` command.
    const old = availabilityOf(null, true);
    expect(old.available).toBe(false);
    expect(old.reason).toContain('3.0.0');
  });

  it('is available with everything the screen is built on', () => {
    expect(availabilityOf(capabilities(), true)).toEqual({
      available: true,
      cliVersion: '3.0.0',
    });
  });

  it('names what a CLI lacks', () => {
    const availability = availabilityOf(
      capabilities({
        features: { transfer: true, applySafeMode: true, applyDryRun: true },
      }),
      true,
    );
    expect(availability.available).toBe(false);
    expect(availability.reason).toContain('transfer --progress-json');
    expect(availability.cliVersion).toBe('3.0.0');
  });

  it('is not available when the CLI lists no pairs', () => {
    expect(
      availabilityOf(capabilities({ transfer: { pairs: [] } }), true).available,
    ).toBe(false);
  });
});

describe('which saved connections can be on which side', () => {
  const { endpoints, pairs } = endpointsOf(
    [
      connection('pg', 'postgres', 'PostgreSQL'),
      connection('duck', 'duckdb', 'DuckDB'),
      connection('dbx', 'databricks', 'Databricks'),
      connection('ch', 'clickhouse', 'ClickHouse'),
      connection(
        'ora',
        'oracle',
        'Oracle',
        'Oracle connections that use a wallet cannot be used with the Rosetta CLI.',
      ),
    ],
    capabilities(),
  );
  const endpoint = (connectionId: string) =>
    endpoints.find((candidate) => candidate.connectionId === connectionId)!;

  it('offers a connection the CLI can read and write on both sides', () => {
    expect(endpoint('pg')).toEqual({
      connectionId: 'pg',
      name: 'pg-name',
      type: 'postgres',
      source: { allowed: true },
      target: { allowed: true },
    });
  });

  it('says why a database the CLI knows cannot be on a side', () => {
    const databricks = endpoint('dbx');
    expect(databricks.source.allowed).toBe(false);
    expect(databricks.source.reason).toContain('cannot be a source');
    expect(databricks.target.allowed).toBe(false);
    expect(databricks.target.reason).toContain(
      'cannot create tables in Databricks',
    );
  });

  it('says when the CLI does not know a kind of database at all', () => {
    expect(endpoint('ch').source).toEqual({
      allowed: false,
      reason: 'The installed Rosetta CLI does not know ClickHouse databases.',
    });
  });

  it('passes on why Studio cannot hand a connection to the CLI', () => {
    expect(endpoint('ora').target).toEqual({
      allowed: false,
      reason:
        'Oracle connections that use a wallet cannot be used with the Rosetta CLI.',
    });
  });

  it('knows which kinds can be copied into which, and which were tested', () => {
    expect(pairs.postgres.duckdb).toEqual({ allowed: true, verified: true });
    expect(pairs.postgres.postgres).toEqual({ allowed: true, verified: false });
    expect(pairs.postgres.databricks.allowed).toBe(false);
    expect(pairs.postgres.databricks.reason).toBe(
      'The Rosetta CLI cannot translate PostgreSQL tables into Databricks tables yet.',
    );
  });
});

describe('the driver a DuckDB connection asks the CLI for', () => {
  it('is the 1.x driver, because Studio ships DuckDB 1.x', () => {
    expect(driverFor('duckdb', capabilities())).toBe('duckdb_jdbc-1');
  });

  it('is none for other databases, and none when the CLI has no 1.x driver', () => {
    expect(driverFor('postgres', capabilities())).toBeUndefined();
    expect(
      driverFor(
        'duckdb',
        capabilities({
          driversFolder: { path: '/d', installed: ['duckdb_jdbc-2.0.1.0.jar'] },
        }),
      ),
    ).toBeUndefined();
    // A CLI that cannot be told which driver to use is not told.
    expect(
      driverFor('duckdb', capabilities({ features: { transfer: true } })),
    ).toBeUndefined();
  });
});

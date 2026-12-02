import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import {
  createDuckDBDatabase,
  executeDuckDBQuery,
} from '../../../src/connections/duckdb/duckdb.client.main';
import type { DuckDBConnection } from '../../../src/types/backend';

const TEST_DIR = path.join(os.tmpdir(), 'dbt-studio-duckdb-client-test');
const DB_PATH = path.join(TEST_DIR, 'values.duckdb');

const connection: DuckDBConnection = {
  type: 'duckdb',
  name: 'client-test',
  database_path: DB_PATH,
  short_database_path: 'values.duckdb',
  database: DB_PATH,
  schema: 'main',
};

describe('executeDuckDBQuery result values', () => {
  beforeAll(() => {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
    fs.mkdirSync(TEST_DIR, { recursive: true });
  });

  afterAll(() => {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it('returns dates, times and decimals as the DuckDB CLI prints them', async () => {
    const result = await executeDuckDBQuery(
      connection,
      `SELECT DATE '2025-01-01' AS d,
              TIMESTAMP '2025-01-01 00:44:00' AS ts,
              TIME '12:30:00' AS t,
              INTERVAL 90 MINUTE AS iv,
              12345678901234567890::HUGEINT AS h,
              1.23::DECIMAL(10,2) AS n,
              NULL::DATE AS nd`,
    );

    expect(result.success).toBe(true);
    expect(result.data).toEqual([
      {
        d: '2025-01-01',
        ts: '2025-01-01 00:44:00',
        t: '12:30:00',
        iv: '01:30:00',
        h: BigInt('12345678901234567890'),
        n: '1.23',
        nd: null,
      },
    ]);
  });

  // The offset depends on the machine's time zone, so only the shape is fixed
  it('returns TIMESTAMPTZ as text with its offset', async () => {
    const result = await executeDuckDBQuery(
      connection,
      `SELECT TIMESTAMPTZ '2025-01-01 00:44:00+00' AS tz`,
    );

    expect(result.success).toBe(true);
    expect(result.data).toEqual([
      {
        tz: expect.stringMatching(
          /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}[+-]\d{2}/,
        ),
      },
    ]);
  });

  it('keeps numbers, text and booleans unchanged', async () => {
    const result = await executeDuckDBQuery(
      connection,
      `SELECT 42::BIGINT AS b, 7 AS i, 2.5::DOUBLE AS dbl, 'x' AS s, true AS bo`,
    );

    expect(result.data).toEqual([
      { b: BigInt(42), i: 7, dbl: 2.5, s: 'x', bo: true },
    ]);
  });

  it('returns column type names', async () => {
    const result = await executeDuckDBQuery(
      connection,
      `SELECT DATE '2025-01-01' AS d,
              TIMESTAMP '2025-01-01 00:44:00' AS ts,
              42::BIGINT AS b,
              2.5::DOUBLE AS dbl,
              1.23::DECIMAL(10,2) AS n`,
    );

    expect(result.fields).toEqual([
      { name: 'd', type: 'DATE' },
      { name: 'ts', type: 'TIMESTAMP' },
      { name: 'b', type: 'BIGINT' },
      { name: 'dbl', type: 'DOUBLE' },
      { name: 'n', type: 'DECIMAL(10,2)' },
    ]);
  });
});

// DuckDB 2.0 (plan 97). The file header stores the storage version as a
// little-endian number at byte 12: 67 is DuckDB 1.4, 999 means 2.0+.
const headerStorageNumber = (file: string) =>
  fs.readFileSync(file).readUInt32LE(12);

describe('DuckDB 2.0 compatibility', () => {
  beforeAll(() => {
    fs.mkdirSync(TEST_DIR, { recursive: true });
  });

  afterAll(() => {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it('creates new databases that DuckDB 1.4 can read', async () => {
    const created = await createDuckDBDatabase(path.join(TEST_DIR, 'new'));
    expect(created.created).toBe(true);
    expect(headerStorageNumber(created.path)).toBe(67);

    const result = await executeDuckDBQuery(
      { ...connection, database_path: created.path },
      "SELECT tags['storage_version'] AS v FROM duckdb_databases() WHERE database_name = current_database()",
    );
    expect(result.data).toEqual([{ v: 'v1.4.0+' }]);
  });

  it('runs DuckDB 1.x SQL by default and adds a hint when it fails', async () => {
    const legacy = await executeDuckDBQuery(
      connection,
      "SELECT list_transform([1, 2], x -> x + 1) AS arrow, 1 // 0 AS div, 'abc' ~ 'b' AS re",
    );
    expect(legacy.success).toBe(true);
    expect(legacy.data?.[0]).toMatchObject({ div: null, re: false });

    const failed = await executeDuckDBQuery(connection, 'SELECT 1 FROM nope');
    expect(failed.success).toBe(false);
    expect(failed.error).toContain('nope');
  });
});

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { executeDuckDBQuery } from '../../../src/connections/duckdb/duckdb.client.main';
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

describe('stopping a DuckDB query', () => {
  const LONG_QUERY =
    'SELECT count(*) FROM range(60000) a, range(60000) b WHERE (a.range * b.range) % 7 = 3';

  // Runs the long query and returns its Stop function with its pending result
  const startLongQuery = () => {
    let stop: () => void | Promise<void> = () => undefined;
    const stopped = executeDuckDBQuery(connection, LONG_QUERY, (cancel) => {
      stop = cancel;
    });
    return { stop: () => stop(), stopped };
  };

  beforeAll(async () => {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
    fs.mkdirSync(TEST_DIR, { recursive: true });
    await executeDuckDBQuery(
      connection,
      'CREATE TABLE orders AS SELECT 1 AS id',
    );
  });

  afterAll(() => {
    fs.rmSync(TEST_DIR, { recursive: true, force: true });
  });

  it.each([
    ['while it is running', 500],
    ['while the file is still opening', 0],
  ])('ends the query and frees the file %s', async (_when, delay) => {
    const { stop, stopped } = startLongQuery();
    if (delay) {
      await new Promise((resolve) => {
        setTimeout(resolve, delay);
      });
    }
    await stop();

    const next = await executeDuckDBQuery(connection, 'SELECT * FROM orders');
    expect(next.error).toBeUndefined();
    expect(next.data).toEqual([{ id: 1 }]);
    expect(await stopped).toEqual({
      success: false,
      error: 'Query cancelled',
    });
  });
});

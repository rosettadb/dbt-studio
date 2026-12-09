import type {
  PostgresConnection,
  RedshiftConnection,
} from '../../../src/types/backend';

// What the fake pg client's query() gives back on the next call
let mockQueryResponse: unknown;
jest.mock('pg', () => {
  class Client {
    connect = jest.fn(async () => undefined);

    query = jest.fn(async () => mockQueryResponse);

    end = jest.fn(async () => undefined);
  }
  return { __esModule: true, default: { Client } };
});

// eslint-disable-next-line import/first
import { executePostgresQuery } from '../../../src/connections/postgres/postgres.client.main';
// eslint-disable-next-line import/first
import { executeRedshiftQuery } from '../../../src/connections/redshift/redshift.client.main';

const resultOf = (column: string, value: number) => ({
  rows: [{ [column]: value }],
  fields: [{ name: column, dataTypeID: 23 }],
  rowCount: 1,
});

const postgres = {
  type: 'postgres',
  host: 'localhost',
  port: 5432,
  username: 'u',
  password: 'p',
  database: 'db',
} as unknown as PostgresConnection;

const redshift = {
  ...postgres,
  type: 'redshift',
  ssl: false,
} as unknown as RedshiftConnection;

describe.each([
  ['Postgres', (sql: string) => executePostgresQuery(postgres, sql)],
  ['Redshift', (sql: string) => executeRedshiftQuery(redshift, sql)],
])('%s query with several statements', (_name, runQuery) => {
  it('shows the last statement result, not an error', async () => {
    mockQueryResponse = [resultOf('first_one', 1), resultOf('second_one', 2)];

    const response = await runQuery('select 1 as first_one; select 2;');

    expect(response.success).toBe(true);
    expect(response.data).toEqual([{ second_one: 2 }]);
    expect(response.fields).toEqual([{ name: 'second_one', type: 23 }]);
  });

  it('keeps a single statement result as it was', async () => {
    mockQueryResponse = resultOf('only_one', 1);

    const response = await runQuery('select 1 as only_one');

    expect(response.success).toBe(true);
    expect(response.data).toEqual([{ only_one: 1 }]);
    expect(response.fields).toEqual([{ name: 'only_one', type: 23 }]);
  });
});

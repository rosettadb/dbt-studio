import PGSchemaExtractor from '../../../src/connections/postgres/postgres.extractor.main';

const mockPgQuery = jest.fn();
jest.mock('pg', () => ({
  Client: jest.fn(() => ({
    connect: jest.fn(),
    end: jest.fn(),
    query: (sql: string) => mockPgQuery(sql),
  })),
}));

const config = {
  user: 'u',
  host: 'db.abc.us-east-1.rds.amazonaws.com',
  database: 'shop',
  password: 'p',
  port: 5432,
};

const fakeDatabase = (count: number) => (sql: string) => {
  const tables = Array.from({ length: count }, (_, i) => `t${i}`);
  if (sql.includes('information_schema.tables')) {
    return {
      rows: [
        ...tables.map((name) => ({
          table_schema: 'public',
          table_name: name,
          table_type: 'BASE TABLE',
        })),
        { table_schema: 'public', table_name: 'v', table_type: 'VIEW' },
      ],
    };
  }
  if (sql.includes("contype = 'p'")) {
    return {
      rows: tables.map((name) => ({
        schema: 'public',
        table_name: name,
        column_name: 'id',
      })),
    };
  }
  if (sql.includes('information_schema.columns')) {
    return {
      rows: [...tables, 'v'].flatMap((name) => [
        {
          table_schema: 'public',
          table_name: name,
          column_name: 'id',
          data_type: 'integer',
          ordinal_position: 1,
          is_nullable: 'NO',
          numeric_precision: 32,
          numeric_scale: 0,
          column_default: `nextval('${name}_id_seq'::regclass)`,
        },
        {
          table_schema: 'public',
          table_name: name,
          column_name: 'label',
          data_type: 'character varying',
          ordinal_position: 2,
          is_nullable: 'YES',
          character_maximum_length: 50,
          column_default: null,
        },
      ]),
    };
  }
  if (sql.includes("contype = 'f'")) return { rows: [] };
  throw new Error(`Unexpected query: ${sql}`);
};

describe('Postgres schema loading', () => {
  beforeEach(() => mockPgQuery.mockReset());

  it('takes the same four queries for 3 tables or 500', async () => {
    mockPgQuery.mockImplementation(fakeDatabase(3));
    await new PGSchemaExtractor(config).extractSchema();
    const fewTables = mockPgQuery.mock.calls.length;

    mockPgQuery.mockReset();
    mockPgQuery.mockImplementation(fakeDatabase(500));
    const { tables } = await new PGSchemaExtractor(config).extractSchema();

    expect(fewTables).toBe(4);
    expect(mockPgQuery).toHaveBeenCalledTimes(4);
    expect(tables).toHaveLength(501);
  });

  it('builds tables, views and columns as before', async () => {
    mockPgQuery.mockImplementation(fakeDatabase(1));

    const { tables } = await new PGSchemaExtractor(config).extractSchema();

    expect(tables).toEqual([
      {
        name: 't0',
        type: 'TABLE',
        schema: 'public',
        columns: [
          {
            name: 'id',
            typeName: 'integer',
            ordinalPosition: 1,
            primaryKeySequenceId: 1,
            columnDisplaySize: 32,
            scale: 0,
            precision: 32,
            columnProperties: [],
            autoincrement: true,
            primaryKey: true,
            nullable: false,
            foreignKeys: [],
          },
          {
            name: 'label',
            typeName: 'character varying',
            ordinalPosition: 2,
            primaryKeySequenceId: 0,
            columnDisplaySize: 50,
            scale: 0,
            precision: 0,
            columnProperties: [],
            autoincrement: false,
            primaryKey: false,
            nullable: true,
            foreignKeys: [],
          },
        ],
      },
      {
        name: 'v',
        type: 'VIEW',
        schema: 'public',
        columns: [
          expect.objectContaining({ name: 'id', primaryKey: false }),
          expect.objectContaining({ name: 'label', primaryKey: false }),
        ],
      },
    ]);
    expect(tables[1].columns[0]).not.toHaveProperty('foreignKeys');
  });
});

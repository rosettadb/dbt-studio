import KineticaExtractor from '../../../src/connections/kinetica/kinetica.extractor.main';

// What Studio lists as the tables of a Kinetica connection. Kinetica hands
// out tables and schemas in one list of names; a schema is not a table.

/** What the stand-in database answers. */
let names: string[];
let schemata: string[] | Error;

jest.mock('../../../src/main/lib/GPUdb', () =>
  jest.fn().mockImplementation(() => ({
    show_table: (
      _name: string,
      _options: unknown,
      done: (error: unknown, response: unknown) => void,
    ) => done(null, { table_names: names }),
    execute_sql: (sql: string, ...rest: unknown[]) => {
      const done = rest[rest.length - 1] as (
        error: unknown,
        response?: unknown,
      ) => void;
      if (sql.includes('SCHEMATA')) {
        if (schemata instanceof Error) {
          done(schemata);
          return;
        }
        done(null, {
          data: { column_headers: ['SCHEMA_NAME'], column_1: schemata },
        });
        return;
      }
      if (sql.includes('information_schema.COLUMNS')) {
        done(null, {
          data: {
            column_headers: [
              'COLUMN_NAME',
              'DATA_TYPE',
              'ORDINAL_POSITION',
              'IS_NULLABLE',
            ],
            column_1: ['id'],
            column_2: ['integer'],
            column_3: [1],
            column_4: ['NO'],
          },
        });
        return;
      }
      done(null, { data: { column_headers: [] } });
    },
  })),
);

const listed = async () => {
  const extractor = new KineticaExtractor({ host: 'localhost', port: 9191 });
  const { tables } = await extractor.extractSchema();
  return tables.map((table) => `${table.schema}.${table.name}`);
};

beforeEach(() => {
  names = [
    'repro',
    'repro.customer',
    'ki_home',
    'ki_home.note',
    // Schemas that hold no table: nothing in the list has them as a prefix.
    'sys_security',
    'sys_sql_temp',
    'ki_catalog',
    'ki_catalog.ki_objects',
  ];
  schemata = ['repro', 'ki_home', 'sys_security', 'sys_sql_temp', 'ki_catalog'];
});

describe('the tables of a Kinetica connection', () => {
  it('lists the tables with their schema and no schema as a table', async () => {
    expect(await listed()).toEqual(['repro.customer', 'ki_home.note']);
  });

  it('keeps a name without a schema that is not a schema', async () => {
    names.push('legacy_table');

    expect(await listed()).toEqual([
      'repro.customer',
      'ki_home.note',
      'default.legacy_table',
    ]);
  });

  it('still lists the tables when the schemas cannot be read', async () => {
    schemata = new Error('not allowed');

    // Without the list of schemas an empty one cannot be told from a table.
    expect(await listed()).toEqual([
      'repro.customer',
      'ki_home.note',
      'default.sys_security',
      'default.sys_sql_temp',
    ]);
  });
});

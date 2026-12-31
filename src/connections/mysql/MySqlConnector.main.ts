import type { QueryResponseType, Table } from '../../types/backend';
import { Connection } from '../core/Connection.main';
import type {
  MainConfEntry,
  QueryContext,
  RosettaSupport,
  TestResult,
} from '../core/Connection.main';
import { mysqlDescriptor, type MySqlConnection } from './mysql.shared';
import { executeMySqlQuery, testMySqlConnection } from './mysql.client.main';
import MySqlExtractor from './mysql.extractor.main';

/**
 * No dbt members (D19): MySQL cannot back a dbt project. The Rosetta CLI
 * reaches it through JDBC (data transfer).
 */
export class MySqlConnector extends Connection<MySqlConnection> {
  readonly descriptor = mysqlDescriptor;

  // CS validateConnection, shared host/port block (1272-1277)
  async validate(conn: MySqlConnection): Promise<void> {
    if (!conn.host) throw new Error('Host is required');
    if (!conn.port) throw new Error('Port is required');
  }

  // CS testConnection (932-933)
  test(conn: MySqlConnection): Promise<TestResult> {
    return testMySqlConnection(conn);
  }

  // CS executeSelectStatement (1132-1134)
  query(
    conn: MySqlConnection,
    sql: string,
    ctx: QueryContext,
  ): Promise<QueryResponseType> {
    return executeMySqlQuery(conn, sql, ctx.onCancelable);
  }

  // CS extractSchemaFromConnection (2388-2405), `myConn` -> `conn`
  async extractSchema(conn: MySqlConnection): Promise<{ tables: Table[] }> {
    const extractor = new MySqlExtractor({
      user: conn.username,
      host: conn.host,
      database: conn.database,
      password: conn.password,
      port: conn.port,
      ssl: conn.ssl,
    });
    try {
      await extractor.connect();
      const schema = await extractor.extractSchema();
      return schema;
    } finally {
      await extractor.disconnect();
    }
  }

  // CS areConnectionConfigsEqual (341-353)
  sameTarget(a: MySqlConnection, b: MySqlConnection): boolean {
    return (
      a.host === b.host &&
      a.port === b.port &&
      a.database === b.database &&
      a.username === b.username &&
      a.schema === b.schema &&
      a.ssl === b.ssl
    );
  }

  // CS generateUniqueConnectionName
  nameHint(conn: MySqlConnection): string {
    return conn.database;
  }

  rosettaSupport(): RosettaSupport {
    return { supported: true };
  }

  /**
   * Host, port, database and login are references, like the other
   * databases write them (`envFields` of mysql.ui.tsx names them). In MySQL
   * a schema is a database, so both names are the database.
   */
  async rosettaConfEntry(
    conn: MySqlConnection,
    entryName: string,
  ): Promise<MainConfEntry> {
    const ref = (field: string) => `\${db-${field}-${conn.name}}`;
    return {
      name: entryName,
      databaseName: ref('dbname'),
      schemaName: ref('dbname'),
      dbType: 'mysql',
      url: `jdbc:mysql://${ref('host')}:${ref('port')}/${ref('dbname')}${
        conn.ssl ? '?sslMode=REQUIRED' : ''
      }`,
      userName: ref('user'),
      password: ref('password'),
    };
  }
}

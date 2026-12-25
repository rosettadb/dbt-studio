/* eslint-disable prefer-promise-reject-errors, consistent-return */
import mysql from 'mysql2/promise';
import { MySqlConnection, QueryResponseType } from '../../types/backend';

// MySQL connection functions using the official mysql2 driver
function createMySqlConfig(config: MySqlConnection) {
  return {
    host: config.host,
    port: config.port,
    user: config.username,
    password: config.password,
    database: config.database,
    connectTimeout: 5000,
    ...(config.ssl ? { ssl: { rejectUnauthorized: false } } : {}),
  };
}

export async function testMySqlConnection(
  config: MySqlConnection,
): Promise<boolean> {
  let connection: any = null;
  try {
    connection = await mysql.createConnection(createMySqlConfig(config));
    await connection.query('SELECT 1 AS connection_test');
    return true;
  } catch (error: any) {
    // eslint-disable-next-line no-console
    console.error('MySQL connection test failed:', error.message);
    return false;
  } finally {
    if (connection) {
      try {
        await connection.end();
      } catch {
        /* empty */
      }
    }
  }
}

// Closing our side of the connection doesn't stop the query, so MySQL has to be
// told to end it, over a second connection.
async function killMySqlQuery(config: MySqlConnection, threadId: number) {
  let connection: any = null;
  try {
    connection = await mysql.createConnection(createMySqlConfig(config));
    // Without a time limit, a server that never answers keeps this open forever.
    await connection.query({ sql: `KILL ${threadId}`, timeout: 5000 });
  } catch (error: any) {
    // "No such thread" only means that the query has already ended.
    if (error?.code !== 'ER_NO_SUCH_THREAD') {
      // eslint-disable-next-line no-console
      console.warn(
        `MySQL: could not end query ${threadId} on ${config.host}, it may still be running:`,
        error?.message,
      );
    }
  } finally {
    connection?.destroy();
  }
}

export const executeMySqlQuery = async (
  config: MySqlConnection,
  query: string,
  registerCancel?: (fn: () => void) => void,
): Promise<QueryResponseType> => {
  let connection: any = null;
  try {
    const connecting = mysql.createConnection(createMySqlConfig(config));

    // The driver can still return a result after Stop, so don't wait for it.
    const cancelled = new Promise<never>((_resolve, reject) => {
      registerCancel?.(() => {
        reject(new Error('Query cancelled'));
        if (!connection) {
          // Still connecting: no query to end, only a connection to close.
          connecting
            .then((lateConnection) => lateConnection.destroy())
            .catch(() => undefined);
          return;
        }
        // A host name can point to several servers, so go back to the same one.
        const host = connection.connection.stream.remoteAddress ?? config.host;
        connection.destroy();
        killMySqlQuery({ ...config, host }, connection.threadId);
      });
    });

    connection = await Promise.race([connecting, cancelled]);

    const [rows, rawFields] = await Promise.race([
      connection.query(query),
      cancelled,
    ]);

    if (Array.isArray(rows)) {
      const data = rows as any[];
      // mysql2 returns field metadata for SELECTs even when there are no rows.
      const fieldPackets = Array.isArray(rawFields) ? rawFields : [];

      let fields: { name: string; type: number }[] = [];
      if (fieldPackets.length > 0) {
        fields = fieldPackets.map((field: any) => ({
          name: field.name,
          type: 0,
        }));
      } else if (data.length > 0) {
        fields = Object.keys(data[0]).map((name) => ({ name, type: 0 }));
      }

      return {
        success: true,
        data,
        fields,
        rowCount: data.length,
      };
    }

    // Non-SELECT statement (ResultSetHeader)
    const statementType = query.trimStart().split(/\s+/, 1)[0]?.toUpperCase();
    const commandType = ['INSERT', 'UPDATE', 'DELETE', 'REPLACE'].includes(
      statementType,
    )
      ? 'DML'
      : 'DDL';
    return {
      success: true,
      data: [],
      fields: [],
      rowCount: (rows as any)?.affectedRows ?? 0,
      isCommand: true,
      commandType,
    };
  } catch (error: any) {
    return {
      success: false,
      error: error?.message || 'Unknown error occurred during query execution',
    };
  } finally {
    if (connection) {
      try {
        await connection.end();
      } catch {
        /* empty */
      }
    }
  }
};

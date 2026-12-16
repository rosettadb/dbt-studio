/* eslint-disable prefer-promise-reject-errors, consistent-return */
import pg, { QueryResult } from 'pg';
import { PostgresConnection, QueryResponseType } from '../../types/backend';
import { buildPgSsl } from './postgres.ssl.main';

export async function testPostgresConnection(
  config: PostgresConnection,
): Promise<boolean> {
  const clientConfig: any = {
    host: config.host,
    port: config.port,
    user: config.username,
    password: config.password,
    database: config.database,
    connectionTimeoutMillis: 5000,
  };

  const ssl = buildPgSsl(config);
  if (ssl) clientConfig.ssl = ssl;

  const client = new pg.Client(clientConfig);

  await client.connect();
  const result = await client.query('SELECT 1 as connection_test');
  await client.end();
  return result.rows[0]?.connection_test === 1;
}

export const executePostgresQuery = async (
  config: PostgresConnection,
  query: string,
  registerCancel?: (fn: () => void) => void,
): Promise<QueryResponseType> => {
  const clientConfig: any = {
    host: config.host,
    port: config.port,
    user: config.username,
    password: config.password,
    database: config.database,
    connectionTimeoutMillis: 5000,
  };

  try {
    const ssl = buildPgSsl(config);
    if (ssl) clientConfig.ssl = ssl;
  } catch (err: any) {
    return { success: false, error: err?.message };
  }

  const client = new pg.Client(clientConfig);

  if (registerCancel) {
    registerCancel(() => {
      client.end();
    });
  }

  try {
    await client.connect();
    // Several statements in one text give one result each, after all of
    // them ran: show the last one, as other database tools do.
    const results: QueryResult | QueryResult[] = await client.query(query);
    const result: QueryResult = Array.isArray(results)
      ? results[results.length - 1]
      : results;
    return {
      success: true,
      data: result.rows,
      fields: result.fields.map((f) => ({ name: f.name, type: f.dataTypeID })),
      rowCount: result.rowCount ?? undefined,
    };
  } catch (err: any) {
    return { success: false, error: err?.message };
  } finally {
    await client.end();
  }
};

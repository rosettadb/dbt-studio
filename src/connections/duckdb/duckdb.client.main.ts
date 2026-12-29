/* eslint-disable prefer-promise-reject-errors, consistent-return */
import { DuckDBInstance } from '@duckdb/node-api';
import fs from 'fs';
import path from 'path';
import { DuckDBConnection, QueryResponseType } from '../../types/backend';

/**
 * Creates an empty DuckDB database for the connection form. Adds `.duckdb`
 * when the name has no extension. Never overwrites: an existing DuckDB file
 * is reused unchanged, and any other existing file is refused.
 */
export async function createDuckDBDatabase(
  filePath: string,
): Promise<{ path: string; created: boolean }> {
  const databasePath = path.extname(filePath) ? filePath : `${filePath}.duckdb`;
  const fileName = path.basename(databasePath);
  const exists = fs.existsSync(databasePath);
  if (exists && fs.statSync(databasePath).isDirectory()) {
    throw new Error(`${fileName} is a folder. Choose a file name instead.`);
  }

  let instance: any = null;
  let connection: any = null;
  try {
    // DuckDB creates the file when it opens a missing path. An existing file
    // is opened read-only, which only checks that it is a DuckDB database.
    instance = exists
      ? await DuckDBInstance.create(databasePath, { access_mode: 'READ_ONLY' })
      : await DuckDBInstance.create(databasePath);
    connection = await instance.connect();
    if (!exists) {
      await connection.run('CHECKPOINT');
    }
  } catch (error: any) {
    if (error.message?.includes('not a valid DuckDB database file')) {
      throw new Error(
        `${fileName} already exists and is not a DuckDB database. Choose another file name.`,
      );
    }
    if (error.message?.includes('Conflicting lock')) {
      throw new Error(
        `${fileName} is locked by another process. Close any DuckDB CLI sessions and try again.`,
      );
    }
    throw error;
  } finally {
    try {
      connection?.closeSync?.();
    } catch {
      /* empty */
    }
    try {
      instance?.closeSync?.();
    } catch {
      /* empty */
    }
  }

  return { path: databasePath, created: !exists };
}

/**
 * The order unqualified names are looked up in for SQL Editor queries: the
 * connection's schema, then main, then the other schemas by name. The
 * connector lists tables in the same order, so autocomplete matches it.
 */
const asciiFold = (value: string) =>
  value.replace(/[A-Z]/g, (char) => char.toLowerCase());

export const duckDBSearchOrder = (
  defaultSchema: string,
  schemas: string[],
): string[] => {
  const resolveSchema = (name: string) =>
    schemas.find((schema) => asciiFold(schema) === asciiFold(name));
  return Array.from(
    new Set([
      resolveSchema(defaultSchema),
      resolveSchema('main'),
      ...[...schemas].sort(),
    ]),
  ).filter((schema): schema is string => typeof schema === 'string');
};

// The SQL Editor shows every schema, so a query can name any of their
// tables without the schema. Names are escaped because they come from the
// file.
const setSearchPath = async (connection: any, defaultSchema: string) => {
  const result = await connection.run(
    'SELECT schema_name FROM information_schema.schemata WHERE catalog_name = current_database()',
  );
  const rows = await result.getRows();
  const schemas = rows
    .map((row: any[]) => row[0])
    .filter((name: unknown): name is string => typeof name === 'string');
  const searchPath = duckDBSearchOrder(defaultSchema, schemas)
    .map((schema) => `"${schema.replace(/"/g, '""')}"`)
    .join(',');
  await connection.run(`SET search_path = '${searchPath.replace(/'/g, "''")}'`);
};

export async function testDuckDBConnection(
  config: DuckDBConnection,
): Promise<boolean> {
  let instance: any = null;
  let connection: any = null;

  try {
    if (!config.database_path) {
      return false;
    }

    // Opening a missing path would make DuckDB create an empty database, so a
    // mistyped path must fail here. New databases come from
    // createDuckDBDatabase.
    if (!fs.existsSync(config.database_path)) {
      throw new Error(
        `Database file not found: ${config.database_path}. Use the Create icon to make a new database.`,
      );
    }
    if (fs.statSync(config.database_path).isDirectory()) {
      return false;
    }
    instance = await DuckDBInstance.create(config.database_path);
    connection = await instance.connect();

    try {
      // First test basic connection
      const result = await connection.run('SELECT 1 as connection_test');
      const rows = await result.getRows();

      let success = false;
      if (rows.length > 0) {
        if (Array.isArray(rows[0])) {
          success = rows[0][0] === 1;
        } else if (typeof rows[0] === 'object' && rows[0] !== null) {
          success = (rows[0] as any).connection_test === 1;
        } else {
          success = rows[0] === 1;
        }
      }

      if (!success) {
        return false;
      }

      // If schema is specified and not 'main', validate it exists
      if (config.schema && config.schema !== 'main') {
        try {
          const schemaQuery = `SELECT schema_name FROM information_schema.schemata WHERE schema_name = '${config.schema}'`;
          const schemaResult = await connection.run(schemaQuery);
          const schemaRows = await schemaResult.getRows();

          if (schemaRows.length === 0) {
            throw new Error(
              `Schema '${config.schema}' does not exist in the DuckDB database. Available schemas can be viewed with: SHOW SCHEMAS;`,
            );
          }
        } catch (schemaError: any) {
          // If information_schema doesn't work, try alternative approach
          if (schemaError.message?.includes('does not exist')) {
            throw schemaError;
          }

          try {
            // Try to use the schema directly
            await connection.run(`USE ${config.schema}`);
          } catch (useError: any) {
            if (
              useError.message?.includes('does not exist') ||
              useError.message?.includes('not found')
            ) {
              throw new Error(
                `Schema '${config.schema}' does not exist in the DuckDB database. Available schemas can be viewed with: SHOW SCHEMAS;`,
              );
            }
            // If it's some other error, continue - the schema might exist but have other issues
          }
        }
      }

      return success;
    } catch (queryError: any) {
      // Re-throw schema validation errors
      if (
        queryError.message?.includes('Schema') &&
        queryError.message?.includes('does not exist')
      ) {
        throw queryError;
      }
      return false;
    }
  } catch (error: any) {
    if (error.message?.includes('Is a directory')) {
      const errorMsg =
        'The selected path is a directory. Please select a DuckDB file (.duckdb)';
      throw new Error(errorMsg);
    }

    if (error.message?.includes('Conflicting lock')) {
      const pidMatch = error.message.match(/PID (\d+)/);
      const pid = pidMatch ? pidMatch[1] : 'unknown';
      const errorMsg = `The DuckDB file is locked by another process (PID: ${pid}). Please close any DuckDB CLI sessions or run: kill ${pid}`;
      throw new Error(errorMsg);
    }

    if (error.message?.includes('Permission denied')) {
      const errorMsg =
        'Permission denied. Please check file permissions or select a different location.';
      throw new Error(errorMsg);
    }

    throw error;
  } finally {
    try {
      if (connection) {
        if (typeof connection.close === 'function') {
          await connection.close();
        } else if (typeof connection.closeSync === 'function') {
          connection.closeSync();
        }
      }
    } catch {
      /* empty */
    }

    try {
      if (instance) {
        if (typeof instance.close === 'function') {
          await instance.close();
        } else if (typeof instance.closeSync === 'function') {
          instance.closeSync();
        } else if (typeof instance.terminate === 'function') {
          await instance.terminate();
        }
      }
    } catch {
      /* empty */
    }
  }
}

// @duckdb/node-api returns dates, times, intervals, decimals, lists, structs
// and the like as value objects. Their toString() gives the text the DuckDB
// CLI prints, e.g. "2025-01-01 00:44:00". Numbers, bigints, strings,
// booleans and null are passed through unchanged.
export const toDisplayValue = (value: unknown): unknown =>
  value !== null && typeof value === 'object' ? String(value) : value;

export const executeDuckDBQuery = async (
  config: DuckDBConnection,
  query: string,
  registerCancel?: (fn: () => void) => void,
): Promise<QueryResponseType> => {
  let instance: any = null;
  let connection: any = null;

  let cancelled = false;
  let markClosed: () => void = () => undefined;
  const closed = new Promise<void>((resolve) => {
    markClosed = resolve;
  });

  // Closing the connection here would leave the query running with the file
  // open, which on Windows blocks the next query. Stop interrupts the query
  // and waits until the cleanup below has closed the file. DuckDB ignores an
  // interrupt that arrives just before the query starts, so it is repeated.
  registerCancel?.(() => {
    cancelled = true;
    const interruptQuery = () => connection?.interrupt();
    interruptQuery();
    const interruptTimer = setInterval(interruptQuery, 100);
    return closed.then(() => clearInterval(interruptTimer));
  });

  try {
    instance = await DuckDBInstance.create(config.database_path);
    connection = await instance.connect();

    // Set schema context if specified and not 'main'
    if (config.schema && config.schema !== 'main') {
      try {
        await connection.run(`USE ${config.schema}`);
      } catch (schemaError: any) {
        if (
          schemaError.message?.includes('does not exist') ||
          schemaError.message?.includes('not found')
        ) {
          return {
            success: false,
            error: `Schema '${config.schema}' does not exist in the DuckDB database. Available schemas can be viewed with: SHOW SCHEMAS;`,
          };
        }
        // If it's some other error, continue - might be a permission issue but schema exists
      }
    }

    try {
      await setSearchPath(connection, config.schema || 'main');
    } catch {
      // Keep DuckDB's default lookup: the connection's schema, then main
    }

    // Stop was clicked while the file was still opening
    if (cancelled) {
      return { success: false, error: 'Query cancelled' };
    }

    const result = await connection.run(query);
    const rows = await result.getRows();
    const columnNames: string[] = result.columnNames();
    const columnTypes: any[] = result.columnTypes();

    // Type names as DuckDB prints them, e.g. TIMESTAMP or DECIMAL(10,2)
    const fields: { name: string; type: string }[] = columnNames.map(
      (name, index) => ({
        name,
        type: columnTypes[index]?.toString() ?? 'UNKNOWN',
      }),
    );

    const mappedRows = rows.map((row: any[]) => {
      const r: any = {};
      fields.forEach((field, index) => {
        r[field.name] = toDisplayValue(row[index]);
      });
      return r;
    });

    return {
      success: true,
      data: mappedRows as any[],
      fields,
    };
  } catch (error: any) {
    return {
      success: false,
      error: cancelled
        ? 'Query cancelled'
        : error?.message || 'Unknown error occurred during query execution',
    };
  } finally {
    try {
      if (connection) {
        if (typeof connection.close === 'function') {
          await connection.close();
        } else if (typeof connection.closeSync === 'function') {
          connection.closeSync();
        }
      }
    } catch {
      /* empty */
    }

    try {
      if (instance) {
        if (typeof instance.close === 'function') {
          await instance.close();
        } else if (typeof instance.closeSync === 'function') {
          instance.closeSync();
        } else if (typeof instance.terminate === 'function') {
          await instance.terminate();
        }
      }
    } catch {
      /* empty */
    }
    markClosed();
  }
};

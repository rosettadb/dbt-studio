/* eslint-disable no-restricted-syntax, no-await-in-loop, consistent-return */
import { Client } from 'pg';
import { Column, ForeignKey, Table } from '../../types/backend';
import { buildPgSsl } from './postgres.ssl.main';
import type { PgSslMode } from './postgres.shared';

export default class PGSchemaExtractor {
  private client: Client;

  constructor(config: {
    user: string;
    host: string;
    database: string;
    password: string;
    port: number;
    ssl?: boolean;
    sslMode?: PgSslMode;
    sslRootCert?: string;
    sslRejectUnauthorized?: boolean;
  }) {
    const clientConfig: any = {
      user: config.user,
      host: config.host,
      database: config.database,
      password: config.password,
      port: config.port,
    };

    const ssl = buildPgSsl(config);
    if (ssl) clientConfig.ssl = ssl;

    this.client = new Client(clientConfig);
  }

  async connect() {
    await this.client.connect();
  }

  async disconnect() {
    await this.client.end();
  }

  private async getRelations(): Promise<
    { schema: string; name: string; type: 'TABLE' | 'VIEW' }[]
  > {
    const res = await this.client.query(`
      SELECT table_schema, table_name, table_type
      FROM information_schema.tables
      WHERE table_schema NOT IN ('pg_catalog', 'information_schema')
        AND table_type IN ('BASE TABLE', 'VIEW')
      ORDER BY table_schema, table_type, table_name;
    `);
    return res.rows.map((row) => ({
      schema: row.table_schema,
      name: row.table_name,
      type: row.table_type === 'VIEW' ? 'VIEW' : 'TABLE',
    }));
  }

  private async getPrimaryKeyColumns(): Promise<Set<string>> {
    const res = await this.client.query(`
      SELECT ns.nspname AS schema, cl.relname AS table_name,
        att.attname AS column_name
      FROM pg_constraint con
      JOIN pg_class cl ON cl.oid = con.conrelid
      JOIN pg_namespace ns ON ns.oid = cl.relnamespace
      CROSS JOIN LATERAL unnest(con.conkey) AS k(col)
      JOIN pg_attribute att
        ON att.attrelid = con.conrelid AND att.attnum = k.col
      WHERE con.contype = 'p'
        AND ns.nspname NOT IN ('pg_catalog', 'information_schema');
    `);
    return new Set(
      res.rows.map(
        (row) => `${row.schema}\0${row.table_name}\0${row.column_name}`,
      ),
    );
  }

  private async getColumns(
    primaryKeys: Set<string>,
  ): Promise<Map<string, Column[]>> {
    const res = await this.client.query(`
      SELECT
        c.table_schema,
        c.table_name,
        c.column_name,
        c.data_type,
        c.ordinal_position,
        c.is_nullable,
        c.character_maximum_length,
        c.numeric_precision,
        c.numeric_scale,
        c.column_default
      FROM information_schema.columns c
      WHERE c.table_schema NOT IN ('pg_catalog', 'information_schema')
      ORDER BY c.table_schema, c.table_name, c.ordinal_position;
    `);

    const byTable = new Map<string, Column[]>();
    for (const row of res.rows) {
      const tableKey = `${row.table_schema}\0${row.table_name}\0`;
      const columns = byTable.get(tableKey) ?? [];
      const isPrimary = primaryKeys.has(tableKey + row.column_name);
      columns.push({
        name: row.column_name,
        typeName: row.data_type,
        ordinalPosition: row.ordinal_position,
        primaryKeySequenceId: isPrimary ? columns.length + 1 : 0,
        columnDisplaySize:
          row.character_maximum_length || row.numeric_precision || 0,
        scale: row.numeric_scale || 0,
        precision: row.numeric_precision || 0,
        columnProperties: [],
        autoincrement: row.column_default?.includes('nextval') || false,
        primaryKey: isPrimary,
        nullable: row.is_nullable === 'YES',
      });
      byTable.set(tableKey, columns);
    }
    return byTable;
  }

  /**
   * Every foreign key in the database in one query, keyed by
   * `schema\0table\0column`. A key over several columns gives one entry per
   * column pair. Empty when the query fails, so the schema still loads.
   */
  private async getForeignKeys(): Promise<Map<string, ForeignKey[]>> {
    const byColumn = new Map<string, ForeignKey[]>();
    try {
      const res = await this.client.query(`
        SELECT
          con.conname AS name,
          ns.nspname AS schema,
          cl.relname AS table_name,
          att.attname AS column_name,
          CASE con.confdeltype
            WHEN 'c' THEN 'CASCADE'
            WHEN 'n' THEN 'SET NULL'
            WHEN 'd' THEN 'SET DEFAULT'
            WHEN 'r' THEN 'RESTRICT'
            ELSE 'NO ACTION'
          END AS delete_rule,
          fns.nspname AS primary_schema,
          fcl.relname AS primary_table,
          fatt.attname AS primary_column
        FROM pg_constraint con
        JOIN pg_class cl ON cl.oid = con.conrelid
        JOIN pg_namespace ns ON ns.oid = cl.relnamespace
        JOIN pg_class fcl ON fcl.oid = con.confrelid
        JOIN pg_namespace fns ON fns.oid = fcl.relnamespace
        CROSS JOIN LATERAL unnest(con.conkey, con.confkey) AS k(col, fcol)
        JOIN pg_attribute att
          ON att.attrelid = con.conrelid AND att.attnum = k.col
        JOIN pg_attribute fatt
          ON fatt.attrelid = con.confrelid AND fatt.attnum = k.fcol
        WHERE con.contype = 'f'
          AND ns.nspname NOT IN ('pg_catalog', 'information_schema');
      `);
      for (const row of res.rows) {
        const key = `${row.schema}\0${row.table_name}\0${row.column_name}`;
        const list = byColumn.get(key) ?? [];
        list.push({
          name: row.name,
          schema: row.schema,
          tableName: row.table_name,
          columnName: row.column_name,
          deleteRule: row.delete_rule,
          primaryTableSchema: row.primary_schema,
          primaryTableName: row.primary_table,
          primaryColumnName: row.primary_column,
        });
        byColumn.set(key, list);
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.warn('Postgres: could not read foreign keys', error);
    }
    return byColumn;
  }

  async extractSchema(): Promise<{ tables: Table[] }> {
    const relations = await this.getRelations();
    const primaryKeys = await this.getPrimaryKeyColumns();
    const columnsByTable = await this.getColumns(primaryKeys);
    const foreignKeys = await this.getForeignKeys();

    const tables = relations.map(({ schema, name, type }): Table => {
      const columns = columnsByTable.get(`${schema}\0${name}\0`) ?? [];
      return {
        name,
        type,
        schema,
        columns:
          type === 'TABLE'
            ? columns.map((column) => ({
                ...column,
                foreignKeys:
                  foreignKeys.get(`${schema}\0${name}\0${column.name}`) ?? [],
              }))
            : columns,
      };
    });

    return { tables };
  }
}

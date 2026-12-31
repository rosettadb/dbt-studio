/**
 * The value of a `db-<field>-<connection name>` variable when the keystore
 * has none: read from the connection's own settings. dbt and the Rosetta
 * CLI read their config with these variables, so that a project's files
 * hold no host names or logins. Used by both processes.
 */
export function defaultEnvFieldValue(
  conn: Record<string, any>,
  field: string,
): string | undefined {
  const valueMap: Record<string, string | undefined> = {
    host: conn.host ? String(conn.host) : undefined,
    port: conn.port ? String(conn.port) : undefined,
    dbname: conn.database,
    schema: conn.schema,
    account: conn.account,
    warehouse: conn.warehouse,
    role: conn.role,
    project: conn.project,
    dataset: conn.dataset || conn.schema,
    httppath: conn.httpPath,
    catalog: conn.database,
  };
  return valueMap[field];
}

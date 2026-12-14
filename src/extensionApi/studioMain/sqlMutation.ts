/**
 * Whether a SQL statement changes data or the schema (INSERT, DROP, ...),
 * without the SQL tools and what they load.
 */
export { getFirstSqlVerb, isMutationSql } from '../../shared/sqlMutation';

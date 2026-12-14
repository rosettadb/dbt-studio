/** Splits editor text into the SQL statements it holds. */
export * from '../../connections/core/sqlStatements.shared';
/** Whether a statement changes data or the schema: the chat asks before it runs one. */
export { isMutationSql } from '../../shared/sqlMutation';

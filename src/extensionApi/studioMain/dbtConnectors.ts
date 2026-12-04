/**
 * The databases dbt projects can use, as dbt connectors: Studio's own and
 * those of extensions that declared dbt support. A dbt connector writes and
 * reads the connection's part of a project's profiles.yml and gives its
 * JDBC URL and main.conf entry for the Rosetta CLI.
 */
export {
  dbtConnectorForAdapter,
  getDbtConnector,
  requireDbtConnector,
} from '../../connections/registry.main';
export type {
  ConnectionDbt,
  MainConfEntry,
  ProfileImportContext,
} from '../../connections/core/ConnectionDbt.main';
export type { DBTConnection } from '../../connections/registry.shared';

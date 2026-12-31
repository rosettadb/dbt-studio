/**
 * How the Rosetta CLI reaches Studio's saved connections: whether it can,
 * the connection's entry in a CLI config (main.conf), and the environment
 * a CLI run needs to read that entry. A database says how in its connector
 * (`rosettaSupport`, `rosettaConfEntry`); one an extension adds declares its
 * JDBC URL under `rosetta.rosetta-cli` (extensionApi/rosettaCli.ts).
 */
export {
  rosettaConfEntryOf,
  rosettaEnvironmentOf,
  rosettaSupportOf,
} from '../../connections/registry.main';
export type {
  MainConfEntry,
  RosettaConfContext,
  RosettaSupport,
} from '../../connections/core/Connection.main';

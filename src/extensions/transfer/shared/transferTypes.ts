// What the two halves of the Transfer extension say to each other.

/** Whether the installed Rosetta CLI can transfer, and which of its options are there. */
export interface TransferAvailability {
  available: boolean;
  /** Why it is not available, for the log and the Extensions screen. */
  reason?: string;
  /** The version the CLI gives itself. */
  cliVersion?: string;
}

/** One side a saved connection can be of a transfer. */
export interface TransferEndpointRole {
  allowed: boolean;
  /** Why it is not allowed, for the user. */
  reason?: string;
}

/** A saved connection, as the Transfer screen offers it. */
export interface TransferEndpoint {
  connectionId: string;
  name: string;
  /** The connection's kind (`postgres`, `duckdb`, ...). */
  type: string;
  source: TransferEndpointRole;
  target: TransferEndpointRole;
}

/** Whether data can be copied from one kind of database into another. */
export interface TransferPairSupport {
  allowed: boolean;
  /** The CLI's own tests ran this pair against real databases. */
  verified: boolean;
  reason?: string;
}

export interface TransferEndpoints {
  endpoints: TransferEndpoint[];
  /** `pairs[sourceType][targetType]`, for the kinds the endpoints have. */
  pairs: Record<string, Record<string, TransferPairSupport>>;
}

/** A table of the source connection that can be picked. */
export interface TransferTable {
  name: string;
  schema?: string;
  columns: number;
}

/**
 * The tables of a source connection, of every schema. A transfer reads one
 * schema: the one that is picked from these is what the CLI is told to read.
 */
export interface TransferSourceTables {
  tables: TransferTable[];
  /**
   * The schema a new transfer starts with: the connection's own when it has
   * tables, else the first one that has. Null when the tables have no schema.
   */
  defaultSchema: string | null;
}

export interface TransferOptions {
  /**
   * Refuse to change the target when that would drop a table or a column
   * (`apply --safe-mode`). On unless the user switches it off.
   */
  safeMode: boolean;
  /** Rows read and written at a time (`transfer --batch-size`). */
  batchSize: number;
}

export const DEFAULT_TRANSFER_OPTIONS: TransferOptions = {
  safeMode: true,
  batchSize: 1000,
};

export interface TransferRequest {
  sourceConnectionId: string;
  targetConnectionId: string;
  /**
   * The schema of the source to read, one of those its tables are in. Left
   * out: the default one (`TransferSourceTables.defaultSchema`).
   */
  schema?: string;
  /** Names of the source tables to copy. Empty: every table of the schema. */
  tables: string[];
}

/**
 * Where a run is:
 * - `preparing`: reading the source and working out what the target needs
 * - `ready`: waiting for the user to look at the changes and start
 * - `running`: creating the tables, then copying the rows
 * - `completed`: the copy ran to its end (tables may still have failed)
 * - `failed`: a step could not be done
 * - `cancelled`: stopped by the user
 */
export type TransferRunStatus =
  | 'preparing'
  | 'ready'
  | 'running'
  | 'completed'
  | 'failed'
  | 'cancelled';

/** The step a run is in, or was in when it ended. */
export type TransferStep = 'extract' | 'plan' | 'apply' | 'copy';

export type TransferTableStatus =
  | 'pending'
  | 'counting'
  | 'copying'
  | 'copied'
  | 'skipped'
  | 'failed';

export interface TransferTableProgress {
  name: string;
  status: TransferTableStatus;
  /** Rows written so far; they are final only once the table is `copied`. */
  rows: number;
  /** Rows of the source table; null until counted, or when it could not be. */
  total: number | null;
  /** Why the table was skipped or failed. */
  message?: string;
}

/** What creating the tables on the target will do, before it is done. */
export interface TransferPlan {
  /** Changes to the target database, of every kind. */
  changes: number;
  /** How many of them drop a table, a column or a key. */
  drops: number;
  /** The statements that will be run. Empty when nothing has to change. */
  ddl: string;
  /** The tables of the target model, as `schema.table` (or `table`). */
  tables: string[];
}

export interface TransferSummary {
  copied: number;
  skipped: number;
  failed: number;
  rows: number;
}

export interface TransferRunEndpoint {
  connectionId: string;
  name: string;
  type: string;
}

/** One transfer, from picking the connections to its result. Kept on disk. */
export interface TransferRun {
  id: string;
  createdAt: number;
  startedAt?: number;
  finishedAt?: number;
  source: TransferRunEndpoint;
  target: TransferRunEndpoint;
  /**
   * The schema of the source the CLI reads, as the source names it. Not
   * there when the source's tables have no schema, and on runs made before
   * a schema could be picked.
   */
  sourceSchema?: string;
  /**
   * The schema the tables are created in on the target, read from the model
   * the CLI wrote for it. Not there when the target has no schemas, and
   * until the source was read.
   */
  targetSchema?: string;
  /** The tables that were picked. Empty: every table of the schema. */
  tables: string[];
  options: TransferOptions;
  status: TransferRunStatus;
  step: TransferStep;
  plan?: TransferPlan;
  progress: TransferTableProgress[];
  summary?: TransferSummary;
  /** Why the run failed. */
  error?: string;
}

/** Sent to the window while a run goes on. */
export interface TransferRunEvent {
  run: TransferRun;
}

export interface TransferLogEvent {
  runId: string;
  lines: string[];
}

/** Channels of the Transfer extension. */
export const TRANSFER_CHANNELS = {
  availability: 'transfer:availability',
  availabilityChanged: 'transfer:availability-changed',
  endpoints: 'transfer:endpoints',
  tables: 'transfer:tables',
  prepare: 'transfer:prepare',
  start: 'transfer:start',
  cancel: 'transfer:cancel',
  runs: 'transfer:runs',
  run: 'transfer:run',
  log: 'transfer:log',
  deleteRun: 'transfer:delete-run',
  runUpdated: 'transfer:run-updated',
  logAppended: 'transfer:log-appended',
} as const;

/** The task type of a running transfer in Studio's task manager. */
export const TRANSFER_TASK_TYPE = 'transfer';

export const isRunActive = (run: Pick<TransferRun, 'status'>): boolean =>
  run.status === 'preparing' || run.status === 'running';

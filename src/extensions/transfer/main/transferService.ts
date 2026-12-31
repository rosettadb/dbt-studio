import fs from 'fs';
import path from 'path';
import yaml from 'js-yaml';
import type {
  RosettaCliCapabilities,
  RosettaCliMainExports,
} from '../../../extensionApi/rosettaCli';
import type { ExtensionLogger } from '../../../extensionApi/shared';
import type {
  MainConfEntry,
  RosettaConfContext,
  RosettaSupport,
} from '../../../extensionApi/studioMain/rosettaConnections';
import type { ConnectionInput } from '../../../extensionApi/studioMain/types';
import {
  applyTransferEvent,
  errorOf,
  overallProgress,
  parseDryRun,
  parseTransferEvent,
  summaryOf,
} from '../shared/transferProgress';
import {
  DEFAULT_TRANSFER_OPTIONS,
  TRANSFER_TASK_TYPE,
  isRunActive,
  type TransferAvailability,
  type TransferEndpoints,
  type TransferOptions,
  type TransferRequest,
  type TransferRun,
  type TransferRunEndpoint,
  type TransferSourceTables,
  type TransferTable,
} from '../shared/transferTypes';
import { TransferFailure } from './transferFailure';
import { TransferRunStore, newRunId } from './transferRuns';
import {
  availabilityOf,
  driverFor,
  endpointsOf,
  type TransferConnection,
} from './transferSupport';

/** The names the two connections have in the CLI's config and folders. */
const SOURCE = 'source';
const TARGET = 'target';
const CONFIG_FILE = 'main.conf';
const MODEL_FILE = 'model.yaml';

/** How often the window hears about rows being copied, at most. */
const PROGRESS_INTERVAL_MS = 200;
/** How often log lines are handed on. */
const LOG_INTERVAL_MS = 250;
const MAX_BATCH_SIZE = 1_000_000;

const INTERRUPTED =
  'Studio was closed while this transfer was running. Start a new transfer; tables that were already copied are skipped.';

type SavedConnection = { id: string; connection: ConnectionInput };

/** The part of Studio's task manager a transfer uses. */
export interface TransferTasks {
  create: (params: {
    id: string;
    type: string;
    label: string;
    cancellable?: boolean;
  }) => unknown;
  updateProgress: (
    id: string,
    progress: { loaded: number; total: number; percentage: number },
  ) => void;
  complete: (id: string) => void;
  fail: (id: string, error: string) => void;
  registerCanceller: (id: string, fn: () => void) => void;
  cancel: (id: string) => boolean;
}

/** What the service needs from Studio and from the Rosetta CLI extension. */
export interface TransferServiceDeps {
  store: TransferRunStore;
  /** The Rosetta CLI extension, as it is at the moment of the call. */
  rosetta: () => RosettaCliMainExports | undefined;
  connections: {
    list: () => Promise<SavedConnection[]>;
    get: (connectionId: string) => Promise<SavedConnection | undefined>;
    tables: (connectionId: string) => Promise<{ tables: any[] }>;
    /** How a kind of connection is called (`PostgreSQL`). */
    labelOf: (type: string) => string;
    supportOf: (connection: ConnectionInput) => RosettaSupport;
    confEntryOf: (
      connection: ConnectionInput,
      entryName: string,
      ctx: RosettaConfContext,
    ) => Promise<MainConfEntry>;
    environmentOf: (
      connection: ConnectionInput,
      entry: MainConfEntry,
    ) => Promise<Record<string, string>>;
    /** Sign-ins that have to be refreshed before a run (Snowflake in the browser). */
    prepareSession: (connection: ConnectionInput) => Promise<void>;
  };
  tasks: TransferTasks;
  onRunChanged: (run: TransferRun) => void;
  onLog: (runId: string, lines: string[]) => void;
  log: ExtensionLogger;
}

interface ActiveRun {
  runId: string;
  taskId: string;
  cancelled: boolean;
  /**
   * The run as it is right now. Rows that are being copied are not written
   * to disk one batch at a time, so a window that asks for the run gets
   * this and not what was saved last.
   */
  current?: TransferRun;
  /** Stops the CLI command that is running right now. */
  stop?: () => void;
}

const taskIdOf = (run: TransferRun, phase: 'prepare' | 'run') =>
  `${TRANSFER_TASK_TYPE}:${run.id}:${phase}`;

/** One side of a new transfer, checked: the connection is there and may be on that side. */
const endpointOf = (
  connectionId: string,
  side: 'source' | 'target',
  endpoints: TransferEndpoints,
): TransferRunEndpoint => {
  const endpoint = endpoints.endpoints.find(
    (candidate) => candidate.connectionId === connectionId,
  );
  if (!endpoint) throw new Error(`The ${side} connection no longer exists.`);
  const role = endpoint[side];
  if (!role.allowed) {
    throw new Error(role.reason ?? `This connection cannot be the ${side}.`);
  }
  return { connectionId, name: endpoint.name, type: endpoint.type };
};

/** The schemas a list of tables is in, each once, in alphabetical order. */
const schemasOf = (tables: TransferTable[]): string[] =>
  Array.from(
    new Set(
      tables
        .map((table) => table.schema)
        .filter((schema): schema is string => Boolean(schema)),
    ),
  ).sort((first, second) => first.localeCompare(second));

/** Stops a run: the CLI command that is running, and the ones that would follow. */
const stopActive = (active: ActiveRun): void => {
  // eslint-disable-next-line no-param-reassign
  active.cancelled = true;
  active.stop?.();
};

/** Why a CLI command failed, in the CLI's own words where it gave any. */
const failureOf = (
  command: string,
  lines: string[],
  code: number | null,
): string =>
  errorOf(lines) ??
  (code === null
    ? `The Rosetta CLI could not run "${command}". See the log for details.`
    : `"rosetta ${command}" ended with code ${code}. See the log for details.`);

/**
 * The transfers of the Transfer screen. A transfer is three commands of
 * the Rosetta CLI in a folder of its own, with a pause for the user in
 * the middle:
 *
 *   prepare: `extract -s source -t target`, then `apply -s target --dry-run`
 *   (the user looks at what will change on the target)
 *   start:   `apply -s target [--safe-mode]`, then `transfer --progress-json`
 *
 * One transfer runs at a time. A run keeps going when the window that
 * started it moves to another screen; the window follows it through the
 * `onRunChanged` and `onLog` events.
 */
export class TransferService {
  private active: ActiveRun | null = null;

  /** True from the moment a transfer is asked for until it is the active one. */
  private claimed = false;

  private readonly deps: TransferServiceDeps;

  constructor(deps: TransferServiceDeps) {
    this.deps = deps;
  }

  private async capabilities(): Promise<RosettaCliCapabilities | null> {
    return (await this.deps.rosetta()?.getCapabilities()) ?? null;
  }

  async availability(): Promise<TransferAvailability> {
    const rosetta = this.deps.rosetta();
    if (!rosetta) {
      return {
        available: false,
        reason: 'The Rosetta CLI extension is not running.',
      };
    }
    const [runtime, capabilities] = await Promise.all([
      rosetta.getRuntime(),
      rosetta.getCapabilities(),
    ]);
    return availabilityOf(capabilities, runtime.installed);
  }

  private async requireCapabilities(): Promise<RosettaCliCapabilities> {
    const availability = await this.availability();
    const capabilities = await this.capabilities();
    if (!availability.available || !capabilities) {
      throw new Error(
        availability.reason ??
          'Transfer is not available with this Rosetta CLI.',
      );
    }
    return capabilities;
  }

  private describe(saved: SavedConnection): TransferConnection {
    const { connection } = saved;
    return {
      connectionId: saved.id,
      name: connection.name,
      type: connection.type,
      label: this.deps.connections.labelOf(connection.type),
      support: this.deps.connections.supportOf(connection),
    };
  }

  async endpoints(): Promise<TransferEndpoints> {
    const capabilities = await this.requireCapabilities();
    const connections = await this.deps.connections.list();
    return endpointsOf(
      connections.map((saved) => this.describe(saved)),
      capabilities,
    );
  }

  /**
   * The tables of a connection that can be picked, of every schema, and the
   * schema a transfer starts with. A transfer reads one schema, and the CLI
   * is told to read the one that was picked (`writeConfig`): what is listed
   * for a schema is what the CLI reads.
   */
  async tables(connectionId: string): Promise<TransferSourceTables> {
    const saved = await this.deps.connections.get(connectionId);
    if (!saved) throw new Error('The connection no longer exists.');
    const { schema } = saved.connection as { schema?: string };
    const { tables } = await this.deps.connections.tables(connectionId);
    const listed = (tables ?? [])
      .filter((table) => String(table.type ?? 'TABLE').toUpperCase() !== 'VIEW')
      .map(
        (table): TransferTable => ({
          name: table.name,
          schema: table.schema || undefined,
          columns: Array.isArray(table.columns) ? table.columns.length : 0,
        }),
      )
      .sort((first, second) => first.name.localeCompare(second.name));
    const schemas = schemasOf(listed);
    // The connection's schema as the source writes it: `Public` is `public`.
    const own = schema
      ? schemas.find((name) => name.toLowerCase() === schema.toLowerCase())
      : undefined;
    return { tables: listed, defaultSchema: own ?? schemas[0] ?? null };
  }

  /**
   * The schema of the source a new transfer reads: the one asked for, which
   * has to be one the source's tables are in, or else the default one.
   * Undefined when the source's tables have no schema.
   */
  private async sourceSchemaOf(
    connectionId: string,
    asked: string | undefined,
  ): Promise<string | undefined> {
    const { tables, defaultSchema } = await this.tables(connectionId);
    if (!asked) return defaultSchema ?? undefined;
    if (!schemasOf(tables).includes(asked)) {
      throw new Error(
        `The source connection has no tables in the schema "${asked}".`,
      );
    }
    return asked;
  }

  /** The run as the window should see it: one that Studio was closed on has ended. */
  private present(run: TransferRun): TransferRun {
    if (this.active?.runId === run.id) return this.active.current ?? run;
    if (isRunActive(run)) {
      return { ...run, status: 'failed', error: INTERRUPTED };
    }
    return run;
  }

  async runs(): Promise<TransferRun[]> {
    return (await this.deps.store.list()).map((run) => this.present(run));
  }

  async run(runId: string): Promise<TransferRun | undefined> {
    const run = await this.deps.store.get(runId);
    return run ? this.present(run) : undefined;
  }

  async log(runId: string): Promise<string[]> {
    return this.deps.store.readLog(runId);
  }

  async deleteRun(runId: string): Promise<void> {
    if (this.active?.runId === runId) {
      throw new Error('Stop the transfer before deleting it.');
    }
    await this.deps.store.delete(runId);
  }

  private async save(run: TransferRun): Promise<void> {
    if (this.active?.runId === run.id) this.active.current = run;
    await this.deps.store.save(run);
    this.deps.onRunChanged(run);
  }

  /**
   * Starts a transfer: reads the source, translates its tables for the
   * target and works out what has to change there. Returns at once with
   * the run; it is `ready` once the plan is there.
   */
  async prepare(request: TransferRequest): Promise<TransferRun> {
    return this.claim(() => this.beginPrepare(request));
  }

  /**
   * One transfer at a time: a second one that is asked for while the first
   * is still being set up is refused like one that comes while it runs.
   */
  private async claim<T>(begin: () => Promise<T>): Promise<T> {
    if (this.active || this.claimed) {
      throw new Error(
        'Another transfer is running. Wait for it to end, or stop it.',
      );
    }
    this.claimed = true;
    try {
      return await begin();
    } finally {
      this.claimed = false;
    }
  }

  private async beginPrepare(request: TransferRequest): Promise<TransferRun> {
    if (request.sourceConnectionId === request.targetConnectionId) {
      throw new Error(
        'The source and the target must be different connections.',
      );
    }
    const endpoints = await this.endpoints();
    const source = endpointOf(request.sourceConnectionId, SOURCE, endpoints);
    const target = endpointOf(request.targetConnectionId, TARGET, endpoints);
    const pair = endpoints.pairs[source.type]?.[target.type];
    if (!pair?.allowed) {
      throw new Error(
        pair?.reason ??
          'The Rosetta CLI cannot transfer between these two kinds of database.',
      );
    }

    const sourceSchema = await this.sourceSchemaOf(
      request.sourceConnectionId,
      request.schema,
    );

    const run: TransferRun = {
      id: newRunId(),
      createdAt: Date.now(),
      source,
      target,
      ...(sourceSchema ? { sourceSchema } : {}),
      tables: Array.from(new Set(request.tables ?? [])),
      options: { ...DEFAULT_TRANSFER_OPTIONS },
      status: 'preparing',
      step: 'extract',
      progress: [],
    };
    const active: ActiveRun = {
      runId: run.id,
      taskId: taskIdOf(run, 'prepare'),
      cancelled: false,
    };
    this.active = active;
    try {
      await this.save(run);
    } catch (error) {
      this.active = null;
      throw error;
    }
    this.beginTask(
      run,
      active,
      `Preparing transfer: ${source.name} → ${target.name}`,
    );
    this.runPrepare(run, active).catch((error) =>
      this.deps.log.error('Transfer: preparing failed unexpectedly', error),
    );
    return run;
  }

  /**
   * Creates the tables on the target and copies the rows. Returns at once
   * with the run; the window follows it through the run events.
   */
  async start(
    runId: string,
    options?: Partial<TransferOptions>,
  ): Promise<TransferRun> {
    return this.claim(() => this.beginStart(runId, options));
  }

  private async beginStart(
    runId: string,
    options?: Partial<TransferOptions>,
  ): Promise<TransferRun> {
    const stored = await this.deps.store.get(runId);
    if (!stored) throw new Error('This transfer no longer exists.');
    if (stored.status !== 'ready' || !stored.plan) {
      throw new Error('This transfer is not ready to start.');
    }
    await this.requireCapabilities();
    const batchSize = Math.trunc(
      Number(options?.batchSize ?? stored.options.batchSize),
    );
    if (
      !Number.isFinite(batchSize) ||
      batchSize < 1 ||
      batchSize > MAX_BATCH_SIZE
    ) {
      throw new Error(
        `The batch size must be between 1 and ${MAX_BATCH_SIZE}.`,
      );
    }
    const run: TransferRun = {
      ...stored,
      options: {
        safeMode: options?.safeMode ?? stored.options.safeMode,
        batchSize,
      },
      status: 'running',
      step: stored.plan.changes > 0 ? 'apply' : 'copy',
      startedAt: Date.now(),
      progress: [],
      summary: undefined,
      error: undefined,
    };
    const active: ActiveRun = {
      runId: run.id,
      taskId: taskIdOf(run, 'run'),
      cancelled: false,
    };
    this.active = active;
    try {
      await this.save(run);
    } catch (error) {
      this.active = null;
      throw error;
    }
    this.beginTask(
      run,
      active,
      `Transfer: ${run.source.name} → ${run.target.name}`,
    );
    this.runCopy(run, active).catch((error) =>
      this.deps.log.error('Transfer: copying failed unexpectedly', error),
    );
    return run;
  }

  /** Stops the transfer that is running. The table being copied is left empty. */
  async cancel(runId: string): Promise<void> {
    const { active } = this;
    if (!active || active.runId !== runId) return;
    // The task manager calls the canceller registered in `beginTask`.
    if (!this.deps.tasks.cancel(active.taskId)) stopActive(active);
  }

  /** Stops whatever is running; for when the extension is switched off or Studio quits. */
  dispose(): void {
    if (this.active) stopActive(this.active);
  }

  private beginTask(run: TransferRun, active: ActiveRun, label: string): void {
    this.deps.tasks.create({
      id: active.taskId,
      type: TRANSFER_TASK_TYPE,
      label,
      cancellable: true,
    });
    this.deps.tasks.registerCanceller(active.taskId, () => stopActive(active));
  }

  /** Ends a run and its task. A cancelled task was already ended by the task manager. */
  private async finish(
    run: TransferRun,
    active: ActiveRun,
    outcome: Pick<TransferRun, 'status'> & Partial<TransferRun>,
  ): Promise<TransferRun> {
    const ended: TransferRun = {
      ...run,
      ...outcome,
      finishedAt: outcome.status === 'ready' ? undefined : Date.now(),
    };
    if (this.active === active) this.active = null;
    await this.deps.store.removeSecrets(run.id).catch(() => undefined);
    if (!active.cancelled) {
      if (ended.status === 'failed') {
        this.deps.tasks.fail(
          active.taskId,
          ended.error ?? 'The transfer failed.',
        );
      } else {
        this.deps.tasks.complete(active.taskId);
      }
    }
    await this.save(ended);
    return ended;
  }

  /**
   * Writes the CLI's config for a run into its folder and returns what the
   * CLI needs in its environment to read it. A secret is never in the file.
   */
  private async writeConfig(run: TransferRun): Promise<Record<string, string>> {
    const capabilities = await this.requireCapabilities();
    const { connections, store } = this.deps;
    const env: Record<string, string> = {};
    const entries: MainConfEntry[] = [];

    // One after the other: a secret that becomes a file is written once.
    // eslint-disable-next-line no-restricted-syntax
    for (const [entryName, endpoint] of [
      [SOURCE, run.source],
      [TARGET, run.target],
    ] as const) {
      // eslint-disable-next-line no-await-in-loop
      const saved = await connections.get(endpoint.connectionId);
      if (!saved) {
        throw new TransferFailure(
          `The connection "${endpoint.name}" no longer exists.`,
        );
      }
      const { connection } = saved;
      // eslint-disable-next-line no-await-in-loop
      await connections.prepareSession(connection);
      // eslint-disable-next-line no-await-in-loop
      const entry = await connections.confEntryOf(connection, entryName, {
        secretFile: (label, content) =>
          store.writeSecret(run.id, `${entryName}-${label}`, content),
      });
      const driver = driverFor(connection.type, capabilities);
      if (driver) entry.driver = driver;
      if (entryName === SOURCE) {
        // The schema that was picked, by its name: the CLI reads the tables
        // the window listed, whatever schema the connection itself is set to.
        if (run.sourceSchema) entry.schemaName = run.sourceSchema;
        if (run.tables.length > 0) entry.tables = run.tables;
      }
      // The CLI looks for the tables that are on the target already in the
      // schema of its entry. They are in the schema the model creates them
      // in, which is not the one the target connection is set to.
      if (entryName === TARGET && run.targetSchema) {
        entry.schemaName = run.targetSchema;
      }
      // eslint-disable-next-line no-await-in-loop
      Object.assign(env, await connections.environmentOf(connection, entry));
      entries.push(entry);
    }

    const dir = store.dirOf(run.id);
    await fs.promises.mkdir(dir, { recursive: true });
    await fs.promises.writeFile(
      path.join(dir, CONFIG_FILE),
      yaml.dump({ connections: entries }, { lineWidth: -1, noRefs: true }),
      'utf8',
    );
    return env;
  }

  /**
   * Runs one CLI command in the run's folder. Its lines go to the run's
   * log; `onLine` sees them too. Returns the lines and how it ended.
   */
  private async cli(
    run: TransferRun,
    active: ActiveRun,
    args: string[],
    env: Record<string, string>,
    onLine?: (line: string) => boolean,
  ): Promise<{ code: number | null; lines: string[] }> {
    const { store, onLog } = this.deps;
    const rosetta = this.deps.rosetta();
    if (!rosetta)
      throw new TransferFailure('The Rosetta CLI extension is not running.');

    const lines: string[] = [];
    let pending: string[] = [];
    let writing: Promise<void> = Promise.resolve();
    const flush = () => {
      if (pending.length === 0) return;
      const batch = pending;
      pending = [];
      onLog(run.id, batch);
      writing = writing
        .then(() => store.appendLog(run.id, batch))
        .catch(() => undefined);
    };
    const timer = setInterval(flush, LOG_INTERVAL_MS);
    const note = (line: string) => {
      lines.push(line);
      pending.push(line);
    };

    try {
      note(`$ rosetta ${args.join(' ')}`);
      const started = await rosetta.run(args, {
        cwd: store.dirOf(run.id),
        env,
        // A progress line is for the window's table list, not for its log.
        onLine: (line) => {
          if (!onLine?.(line)) note(line);
        },
      });
      // eslint-disable-next-line no-param-reassign
      active.stop = started.stop;
      if (active.cancelled) started.stop();
      const result = await started.result;
      // eslint-disable-next-line no-param-reassign
      active.stop = undefined;
      if (result.error)
        note(`The Rosetta CLI could not be started: ${result.error}`);
      return { code: result.code, lines };
    } finally {
      clearInterval(timer);
      flush();
      await writing;
    }
  }

  /** The tables of a model the CLI wrote; empty when there is none. */
  private async modelOf(
    run: TransferRun,
    entryName: string,
  ): Promise<Array<{ name: string; schema?: string }>> {
    try {
      const text = await fs.promises.readFile(
        path.join(this.deps.store.dirOf(run.id), entryName, MODEL_FILE),
        'utf8',
      );
      const model = yaml.load(text) as {
        tables?: Array<{ name?: string; schema?: string }>;
      };
      return (model?.tables ?? [])
        .filter((table) => table?.name)
        .map((table) => ({
          name: String(table.name),
          schema: table.schema || undefined,
        }));
    } catch {
      return [];
    }
  }

  /** The tables of a model the CLI wrote, as `schema.table`; empty when there is none. */
  private async modelTables(
    run: TransferRun,
    entryName: string,
  ): Promise<string[]> {
    return (await this.modelOf(run, entryName)).map((table) =>
      table.schema ? `${table.schema}.${table.name}` : table.name,
    );
  }

  /**
   * The schema the tables of a model are in, when they are all in the same
   * one. Undefined for a model without schemas (SQLite) or with several.
   */
  private async modelSchema(
    run: TransferRun,
    entryName: string,
  ): Promise<string | undefined> {
    const schemas = new Set(
      (await this.modelOf(run, entryName)).map((table) => table.schema ?? ''),
    );
    const [only] = Array.from(schemas);
    return schemas.size === 1 && only ? only : undefined;
  }

  private async runPrepare(
    initial: TransferRun,
    active: ActiveRun,
  ): Promise<void> {
    let run = initial;
    try {
      let env = await this.writeConfig(run);

      const extract = await this.cli(
        run,
        active,
        ['extract', '-s', SOURCE, '-t', TARGET],
        env,
      );
      if (active.cancelled) {
        await this.finish(run, active, { status: 'cancelled' });
        return;
      }
      if (extract.code !== 0) {
        throw new TransferFailure(
          failureOf('extract', extract.lines, extract.code),
        );
      }
      const sourceTables = await this.modelTables(run, SOURCE);
      if (sourceTables.length === 0) {
        throw new TransferFailure(
          run.tables.length > 0
            ? 'None of the picked tables was found in the source connection.'
            : 'The source connection has no tables to transfer.',
        );
      }

      // From here on the CLI works on the target: it has to look for the
      // tables that are there already where the model creates them.
      const targetSchema = await this.modelSchema(run, TARGET);
      if (targetSchema) {
        run = { ...run, targetSchema };
        env = await this.writeConfig(run);
      }

      run = { ...run, step: 'plan' };
      await this.save(run);
      const dryRun = await this.cli(
        run,
        active,
        ['apply', '-s', TARGET, '--dry-run'],
        env,
      );
      if (active.cancelled) {
        await this.finish(run, active, { status: 'cancelled' });
        return;
      }
      if (dryRun.code !== 0) {
        throw new TransferFailure(
          failureOf('apply --dry-run', dryRun.lines, dryRun.code),
        );
      }
      await this.finish(run, active, {
        status: 'ready',
        plan: {
          ...parseDryRun(dryRun.lines),
          tables: await this.modelTables(run, TARGET),
        },
      });
    } catch (error) {
      await this.fail(run, active, error);
    }
  }

  private async runCopy(
    initial: TransferRun,
    active: ActiveRun,
  ): Promise<void> {
    let run = initial;
    try {
      // Written again: the run may have waited, and its secrets are removed after every step.
      const env = await this.writeConfig(run);

      if (run.step === 'apply') {
        const args = ['apply', '-s', TARGET];
        if (run.options.safeMode) args.push('--safe-mode');
        const apply = await this.cli(run, active, args, env);
        if (active.cancelled) {
          await this.finish(run, active, { status: 'cancelled' });
          return;
        }
        if (apply.code !== 0) {
          throw new TransferFailure(
            failureOf('apply', apply.lines, apply.code),
          );
        }
        run = { ...run, step: 'copy' };
        await this.save(run);
      }

      // Rows arrive fast: the window hears about them at most a few times a second.
      let lastSent = 0;
      let sendLater: ReturnType<typeof setTimeout> | undefined;
      const sendProgress = (now: boolean) => {
        const send = () => {
          sendLater = undefined;
          lastSent = Date.now();
          this.deps.onRunChanged(run);
          const done = overallProgress(run.progress);
          this.deps.tasks.updateProgress(active.taskId, {
            loaded: Math.round(done * 100),
            total: 100,
            percentage: Math.round(done * 100),
          });
        };
        if (now || Date.now() - lastSent >= PROGRESS_INTERVAL_MS) {
          if (sendLater) clearTimeout(sendLater);
          send();
        } else if (!sendLater) {
          sendLater = setTimeout(send, PROGRESS_INTERVAL_MS);
        }
      };

      const transfer = await this.cli(
        run,
        active,
        [
          'transfer',
          '-s',
          SOURCE,
          '-t',
          TARGET,
          '--batch-size',
          String(run.options.batchSize),
          '--progress-json',
        ],
        env,
        (line) => {
          const event = parseTransferEvent(line);
          if (!event) return false;
          const summary = summaryOf(event);
          run = summary
            ? { ...run, summary }
            : { ...run, progress: applyTransferEvent(run.progress, event) };
          // eslint-disable-next-line no-param-reassign
          active.current = run;
          sendProgress(event.event !== 'table.rows');
          return true;
        },
      );
      if (sendLater) clearTimeout(sendLater);

      if (active.cancelled) {
        await this.finish(run, active, {
          status: 'cancelled',
          // The table that was being copied was rolled back by the CLI.
          progress: run.progress.map((table) =>
            table.status === 'copying' || table.status === 'counting'
              ? { ...table, status: 'pending', rows: 0 }
              : table,
          ),
        });
        return;
      }
      if (!run.summary) {
        // The CLI ended before it copied anything it could report on.
        throw new TransferFailure(
          failureOf('transfer', transfer.lines, transfer.code),
        );
      }
      // The copy ran to its end. Tables that failed are in the summary and
      // the list; the CLI's exit code says the same and adds nothing.
      await this.finish(run, active, { status: 'completed' });
    } catch (error) {
      await this.fail(run, active, error);
    }
  }

  private async fail(
    run: TransferRun,
    active: ActiveRun,
    error: unknown,
  ): Promise<void> {
    if (active.cancelled) {
      await this.finish(run, active, { status: 'cancelled' }).catch(
        () => undefined,
      );
      return;
    }
    const message = error instanceof Error ? error.message : String(error);
    if (!(error instanceof TransferFailure)) {
      this.deps.log.error('Transfer failed', error);
    }
    await this.deps.store
      .appendLog(run.id, [`Transfer stopped: ${message}`])
      .catch(() => undefined);
    this.deps.onLog(run.id, [`Transfer stopped: ${message}`]);
    await this.finish(run, active, { status: 'failed', error: message }).catch(
      (saveError) =>
        this.deps.log.error(
          'Transfer: the failed run could not be saved',
          saveError,
        ),
    );
  }
}

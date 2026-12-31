// `${db-<field>-<name>}` is the Rosetta CLI's own way to write a reference.
/* eslint-disable no-template-curly-in-string */
import fs from 'fs';
import os from 'os';
import path from 'path';
import yaml from 'js-yaml';
import type {
  RosettaCliCapabilities,
  RosettaCliRunOptions,
} from '../../../src/extensionApi/rosettaCli';
import { TransferRunStore } from '../../../src/extensions/transfer/main/transferRuns';
import {
  TransferService,
  type TransferServiceDeps,
} from '../../../src/extensions/transfer/main/transferService';
import type {
  TransferRun,
  TransferRunStatus,
} from '../../../src/extensions/transfer/shared/transferTypes';

// The service drives the Rosetta CLI. Here the CLI is a stand-in that
// prints what the real one printed in a run by hand, and writes the two
// model files `extract` writes.

const capabilities: RosettaCliCapabilities = {
  schemaVersion: 1,
  version: '3.0.0',
  commands: ['apply', 'capabilities', 'extract', 'transfer'],
  features: {
    transfer: true,
    transferProgressJson: true,
    applySafeMode: true,
    applyDryRun: true,
    connectionDriver: true,
  },
  databases: {
    postgres: {
      extract: 'dedicated',
      apply: true,
      translatesTo: ['duckdb'],
      transferDialect: 'dedicated',
      drivers: [],
    },
    duckdb: {
      extract: 'dedicated',
      apply: true,
      translatesTo: ['postgres'],
      transferDialect: 'default',
      drivers: [],
    },
    databricks: {
      extract: 'dedicated',
      apply: false,
      translatesTo: [],
      transferDialect: 'default',
      drivers: [],
    },
  },
  transfer: {
    pairs: [
      { source: 'postgres', target: 'duckdb', verified: true },
      { source: 'duckdb', target: 'postgres', verified: true },
    ],
  },
  driversFolder: {
    path: '/opt/rosetta/drivers',
    installed: ['duckdb_jdbc-1.5.6.0.jar', 'duckdb_jdbc-2.0.1.0.jar'],
  },
};

const savedConnections = [
  {
    id: 'pg',
    connection: { type: 'postgres', name: 'shop', schema: 'public' } as any,
  },
  {
    id: 'duck',
    connection: {
      type: 'duckdb',
      name: 'lake',
      database_path: '/data/lake.duckdb',
    } as any,
  },
  { id: 'dbx', connection: { type: 'databricks', name: 'bricks' } as any },
];

const LABELS: Record<string, string> = {
  postgres: 'PostgreSQL',
  duckdb: 'DuckDB',
  databricks: 'Databricks',
};

/** What one CLI command does: prints lines, and says how it ended. */
type Command = (options: RosettaCliRunOptions) => number | Promise<number>;

interface CliCall {
  args: string[];
  cwd: string;
  env: Record<string, string> | undefined;
}

let root: string;
let calls: CliCall[];
let commands: {
  extract: Command;
  dryRun: Command;
  apply: Command;
  transfer: Command;
};
/** Stops the stand-in CLI command that is waiting to be stopped. */
let endWaitingCommand: (() => void) | undefined;
let stopped: number;
let runChanges: TransferRun[];
let logLines: string[];
let waiting: Array<{
  status: TransferRunStatus;
  resolve: (run: TransferRun) => void;
}>;
let tasks: Record<
  | 'create'
  | 'updateProgress'
  | 'complete'
  | 'fail'
  | 'registerCanceller'
  | 'cancel',
  jest.Mock
>;
let service: TransferService;

const writeModels = (cwd: string) => {
  fs.mkdirSync(path.join(cwd, 'source'), { recursive: true });
  fs.mkdirSync(path.join(cwd, 'target'), { recursive: true });
  fs.writeFileSync(
    path.join(cwd, 'source', 'model.yaml'),
    yaml.dump({
      databaseType: 'postgres',
      tables: [
        { name: 'customer', schema: 'public' },
        { name: 'note', schema: 'public' },
      ],
    }),
  );
  fs.writeFileSync(
    path.join(cwd, 'target', 'model.yaml'),
    yaml.dump({
      databaseType: 'duckdb',
      tables: [
        { name: 'customer', schema: 'public' },
        { name: 'note', schema: 'public' },
      ],
    }),
  );
};

const commandOf = (args: string[]): Command => {
  if (args[0] === 'extract') return commands.extract;
  if (args[0] === 'apply') {
    return args.includes('--dry-run') ? commands.dryRun : commands.apply;
  }
  return commands.transfer;
};

/** The first time a run reaches a state, heard through the service's own event. */
const reached = (status: TransferRunStatus): Promise<TransferRun> =>
  new Promise((resolve) => {
    waiting.push({ status, resolve });
  });

const deps = (): TransferServiceDeps => ({
  store: new TransferRunStore(root),
  rosetta: () => ({
    apiVersion: 1,
    getRuntime: async () => ({
      installed: true,
      version: '3.0.0',
      executablePath: '/opt/rosetta/bin/rosetta',
    }),
    getCapabilities: async () => capabilities,
    onDidChangeRuntime: () => () => undefined,
    run: async (args, options) => {
      calls.push({ args, cwd: options.cwd, env: options.env });
      const result = Promise.resolve(commandOf(args)(options)).then((code) => ({
        code: code < 0 ? null : code,
        stopped: code < 0,
      }));
      return {
        result,
        stop: () => {
          stopped += 1;
          endWaitingCommand?.();
        },
      };
    },
  }),
  connections: {
    list: async () => savedConnections,
    get: async (connectionId) =>
      savedConnections.find((saved) => saved.id === connectionId),
    tables: async () => ({
      tables: [
        { name: 'note', schema: 'public', type: 'TABLE', columns: [{}, {}] },
        { name: 'customer', schema: 'public', type: 'TABLE', columns: [{}] },
        { name: 'audit', schema: 'internal', type: 'TABLE', columns: [] },
        { name: 'customer_view', schema: 'public', type: 'VIEW', columns: [] },
      ],
    }),
    labelOf: (type) => LABELS[type] ?? type,
    supportOf: () => ({ supported: true }),
    confEntryOf: async (connection, entryName) => ({
      name: entryName,
      databaseName: `db-of-${connection.name}`,
      schemaName: (connection as any).schema ?? '',
      dbType: connection.type,
      url: `jdbc:${connection.type}://\${db-host-${connection.name}}`,
      password: `\${db-password-${connection.name}}`,
    }),
    environmentOf: async (connection) => ({
      [`db-password-${connection.name}`]: `secret-of-${connection.name}`,
    }),
    prepareSession: async () => undefined,
  },
  tasks,
  onRunChanged: (run) => {
    runChanges.push(run);
    const hit = waiting.filter((entry) => entry.status === run.status);
    waiting = waiting.filter((entry) => entry.status !== run.status);
    hit.map((entry) => entry.resolve(run));
  },
  onLog: (_runId, lines) => {
    logLines.push(...lines);
  },
  log: { info: jest.fn(), warn: jest.fn(), error: jest.fn() },
});

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-transfer-'));
  calls = [];
  stopped = 0;
  endWaitingCommand = undefined;
  runChanges = [];
  logLines = [];
  waiting = [];
  tasks = {
    create: jest.fn(),
    updateProgress: jest.fn(),
    complete: jest.fn(),
    fail: jest.fn(),
    registerCanceller: jest.fn(),
    cancel: jest.fn(() => false),
  };
  commands = {
    extract: (options) => {
      writeModels(options.cwd);
      options.onLine?.(
        'Successfully written input database yaml (./source/model.yaml).',
        'stdout',
      );
      return 0;
    },
    dryRun: (options) => {
      options.onLine?.('Found 2 changes', 'stdout');
      options.onLine?.('Changes: 2, drops: 0', 'stdout');
      options.onLine?.('CREATE SCHEMA IF NOT EXISTS "public";', 'stdout');
      options.onLine?.(
        'CREATE TABLE "public"."customer"("id" integer NOT NULL);',
        'stdout',
      );
      return 0;
    },
    apply: (options) => {
      options.onLine?.(
        'Successfully written ddl (./target/apply/ddl.sql).',
        'stdout',
      );
      return 0;
    },
    transfer: (options) => {
      const say = (line: string) => options.onLine?.(line, 'stdout');
      say('Copying 2 tables from source to target.');
      say(
        '{"event":"transfer.plan","source":"source","target":"target","tables":["customer","note"]}',
      );
      say('{"event":"table.start","table":"customer"}');
      say('{"event":"table.count.start","table":"customer"}');
      say('{"event":"table.count","table":"customer","total":5}');
      say('{"event":"table.rows","table":"customer","rows":5,"total":5}');
      say(
        '{"event":"table.end","table":"customer","status":"copied","rows":5,"message":null}',
      );
      say('customer: 5 rows copied');
      say('{"event":"table.start","table":"note"}');
      say(
        '{"event":"table.end","table":"note","status":"failed","rows":0,"message":"column \\"body\\": value too long"}',
      );
      options.onLine?.(
        'ERROR: note: failed, column "body": value too long',
        'stderr',
      );
      say(
        '{"event":"transfer.end","copied":1,"skipped":0,"failed":1,"rows":5}',
      );
      say('Transfer finished: 1 tables copied (5 rows), 0 skipped, 1 failed.');
      // The CLI ends with an error when a table failed.
      return 1;
    },
  };
  service = new TransferService(deps());
});

afterEach(() => {
  service.dispose();
  fs.rmSync(root, { recursive: true, force: true });
});

const prepared = async (tables: string[] = []): Promise<TransferRun> => {
  const ready = reached('ready');
  await service.prepare({
    sourceConnectionId: 'pg',
    targetConnectionId: 'duck',
    tables,
  });
  return ready;
};

describe('preparing a transfer', () => {
  it('reads the source, plans the changes and waits for the user', async () => {
    const run = await prepared(['customer']);

    expect(calls.map((call) => call.args.join(' '))).toEqual([
      'extract -s source -t target',
      'apply -s target --dry-run',
    ]);
    // Nothing was changed on the target yet.
    expect(run).toMatchObject({
      status: 'ready',
      step: 'plan',
      source: { connectionId: 'pg', name: 'shop', type: 'postgres' },
      target: { connectionId: 'duck', name: 'lake', type: 'duckdb' },
      // No schema was asked for: the connection's own, which has tables.
      sourceSchema: 'public',
      tables: ['customer'],
      options: { safeMode: true, batchSize: 1000 },
      plan: {
        changes: 2,
        drops: 0,
        ddl: 'CREATE SCHEMA IF NOT EXISTS "public";\nCREATE TABLE "public"."customer"("id" integer NOT NULL);',
        tables: ['public.customer', 'public.note'],
      },
    });
    // Kept on disk, where the list of earlier transfers reads it.
    expect((await service.runs())[0]).toMatchObject({
      id: run.id,
      status: 'ready',
    });
    expect(tasks.create).toHaveBeenCalledWith(
      expect.objectContaining({
        type: 'transfer',
        label: 'Preparing transfer: shop → lake',
        cancellable: true,
      }),
    );
    expect(tasks.complete).toHaveBeenCalledTimes(1);
  });

  it('writes the CLI config without a secret in it and hands the secrets over in the environment', async () => {
    const run = await prepared(['customer']);

    const config = yaml.load(
      fs.readFileSync(path.join(root, run.id, 'main.conf'), 'utf8'),
    ) as { connections: Array<Record<string, unknown>> };
    expect(config.connections).toEqual([
      {
        name: 'source',
        databaseName: 'db-of-shop',
        schemaName: 'public',
        dbType: 'postgres',
        url: 'jdbc:postgres://${db-host-shop}',
        password: '${db-password-shop}',
        // Only the picked tables are read.
        tables: ['customer'],
      },
      {
        name: 'target',
        databaseName: 'db-of-lake',
        // Where the model creates the tables, not what the connection says.
        schemaName: 'public',
        dbType: 'duckdb',
        url: 'jdbc:duckdb://${db-host-lake}',
        password: '${db-password-lake}',
        // Studio's DuckDB files are 1.x files.
        driver: 'duckdb_jdbc-1',
      },
    ]);
    expect(calls[0].cwd).toBe(path.join(root, run.id));
    expect(calls[0].env).toEqual({
      'db-password-shop': 'secret-of-shop',
      'db-password-lake': 'secret-of-lake',
    });
  });

  it('fails with the words of the CLI when the source cannot be read', async () => {
    commands.extract = (options) => {
      options.onLine?.('Error: Can not connect to the database.', 'stderr');
      options.onLine?.('Caused by: Connection refused', 'stderr');
      options.onLine?.(
        'Run the command again with --verbose to see the full error details.',
        'stderr',
      );
      return 1;
    };
    const failed = reached('failed');
    await service.prepare({
      sourceConnectionId: 'pg',
      targetConnectionId: 'duck',
      tables: [],
    });

    expect(await failed).toMatchObject({
      status: 'failed',
      step: 'extract',
      error: 'Can not connect to the database.\nCaused by: Connection refused',
    });
    expect(calls).toHaveLength(1);
    expect(tasks.fail).toHaveBeenCalledWith(
      expect.any(String),
      'Can not connect to the database.\nCaused by: Connection refused',
    );
  });

  it('can prepare another transfer after one failed', async () => {
    const working = commands.extract;
    commands.extract = () => 1;
    const failed = reached('failed');
    await service.prepare({
      sourceConnectionId: 'pg',
      targetConnectionId: 'duck',
      tables: [],
    });
    await failed;

    // The source can be read again.
    commands.extract = working;
    expect((await prepared()).status).toBe('ready');
  });

  it('refuses what cannot work before anything is run', async () => {
    await expect(
      service.prepare({
        sourceConnectionId: 'pg',
        targetConnectionId: 'pg',
        tables: [],
      }),
    ).rejects.toThrow(
      'The source and the target must be different connections.',
    );
    await expect(
      service.prepare({
        sourceConnectionId: 'pg',
        targetConnectionId: 'dbx',
        tables: [],
      }),
    ).rejects.toThrow('cannot create tables in Databricks');
    await expect(
      service.prepare({
        sourceConnectionId: 'gone',
        targetConnectionId: 'duck',
        tables: [],
      }),
    ).rejects.toThrow('The source connection no longer exists.');
    expect(calls).toEqual([]);
  });

  it('lists the tables of every schema without views, and the schema a transfer starts with', async () => {
    expect(await service.tables('pg')).toEqual({
      tables: [
        { name: 'audit', schema: 'internal', columns: 0 },
        { name: 'customer', schema: 'public', columns: 1 },
        { name: 'note', schema: 'public', columns: 2 },
      ],
      defaultSchema: 'public',
    });
  });

  it('starts with the connection schema as the source writes it, or else with the first schema that has tables', async () => {
    const { connection } = savedConnections[0];
    try {
      connection.schema = 'PUBLIC';
      expect((await service.tables('pg')).defaultSchema).toBe('public');
      // The connection names a schema none of its tables is in.
      connection.schema = 'sales';
      expect((await service.tables('pg')).defaultSchema).toBe('internal');
      // The connection names no schema.
      connection.schema = '';
      expect((await service.tables('pg')).defaultSchema).toBe('internal');
    } finally {
      connection.schema = 'public';
    }
  });

  it('tells the CLI to read the schema that was picked, not the one the connection is set to', async () => {
    const ready = reached('ready');
    await service.prepare({
      sourceConnectionId: 'pg',
      targetConnectionId: 'duck',
      schema: 'internal',
      tables: [],
    });
    const run = await ready;

    expect(run.sourceSchema).toBe('internal');
    const config = yaml.load(
      fs.readFileSync(path.join(root, run.id, 'main.conf'), 'utf8'),
    ) as { connections: Array<Record<string, unknown>> };
    expect(config.connections[0]).toMatchObject({
      name: 'source',
      schemaName: 'internal',
    });
  });

  it('tells the CLI to look for the tables of the target in the schema they are created in', async () => {
    const run = await prepared();

    // The target connection names no schema; the model puts them in `public`.
    expect(run.targetSchema).toBe('public');
    const targetOf = () =>
      (
        yaml.load(
          fs.readFileSync(path.join(root, run.id, 'main.conf'), 'utf8'),
        ) as { connections: Array<Record<string, unknown>> }
      ).connections[1];
    expect(targetOf()).toMatchObject({ name: 'target', schemaName: 'public' });

    // The config is written again for the copy, with the same schema.
    const completed = reached('completed');
    await service.start(run.id);
    expect((await completed).targetSchema).toBe('public');
    expect(targetOf()).toMatchObject({ name: 'target', schemaName: 'public' });
  });

  it('leaves the target entry as it is when the target has no schemas', async () => {
    commands.extract = (options) => {
      writeModels(options.cwd);
      // What the CLI writes for a target like SQLite: the tables by name.
      fs.writeFileSync(
        path.join(options.cwd, 'target', 'model.yaml'),
        yaml.dump({
          databaseType: 'sqlite',
          tables: [{ name: 'customer' }, { name: 'note' }],
        }),
      );
      return 0;
    };
    const run = await prepared();

    expect(run.targetSchema).toBeUndefined();
    const config = yaml.load(
      fs.readFileSync(path.join(root, run.id, 'main.conf'), 'utf8'),
    ) as { connections: Array<Record<string, unknown>> };
    expect(config.connections[1]).toMatchObject({
      name: 'target',
      schemaName: '',
    });
    expect(run.plan?.tables).toEqual(['customer', 'note']);
  });

  it('reads the schema the tables are in when the connection is set to another', async () => {
    const { connection } = savedConnections[0];
    try {
      connection.schema = 'sales';
      const run = await prepared();

      expect(run.sourceSchema).toBe('internal');
      const config = yaml.load(
        fs.readFileSync(path.join(root, run.id, 'main.conf'), 'utf8'),
      ) as { connections: Array<Record<string, unknown>> };
      expect(config.connections[0].schemaName).toBe('internal');
    } finally {
      connection.schema = 'public';
    }
  });

  it('refuses a schema the source has no tables in before anything is run', async () => {
    await expect(
      service.prepare({
        sourceConnectionId: 'pg',
        targetConnectionId: 'duck',
        schema: 'sales',
        tables: [],
      }),
    ).rejects.toThrow(
      'The source connection has no tables in the schema "sales".',
    );
    expect(calls).toEqual([]);
    // Nothing is left behind: the next transfer can be prepared.
    expect((await prepared()).status).toBe('ready');
  });
});

describe('running a transfer', () => {
  it('creates the tables in safe mode, copies the rows and follows every table', async () => {
    const run = await prepared();
    const completed = reached('completed');
    await service.start(run.id, { safeMode: true, batchSize: 500 });
    const done = await completed;

    expect(calls.slice(2).map((call) => call.args.join(' '))).toEqual([
      'apply -s target --safe-mode',
      'transfer -s source -t target --batch-size 500 --progress-json',
    ]);
    // The copy ran to its end: a table that failed is in the list and the
    // totals, the run itself is not a failure.
    expect(done).toMatchObject({
      status: 'completed',
      step: 'copy',
      options: { safeMode: true, batchSize: 500 },
      summary: { copied: 1, skipped: 0, failed: 1, rows: 5 },
      progress: [
        { name: 'customer', status: 'copied', rows: 5, total: 5 },
        {
          name: 'note',
          status: 'failed',
          rows: 0,
          message: 'column "body": value too long',
        },
      ],
    });
    // The window was told while the count ran, so that it does not look stuck.
    expect(
      runChanges.some((change) => change.progress[0]?.status === 'counting'),
    ).toBe(true);
    // Progress lines are for the table list; the log has the rest.
    expect(logLines).toContain('customer: 5 rows copied');
    expect(logLines).toContain(
      'ERROR: note: failed, column "body": value too long',
    );
    expect(logLines.some((line) => line.includes('"event"'))).toBe(false);
    expect(await service.log(done.id)).toEqual(logLines);
    expect(tasks.updateProgress).toHaveBeenCalled();
    expect(tasks.complete).toHaveBeenCalledTimes(2);
  });

  it('lets the target be changed freely when safe mode is switched off', async () => {
    const run = await prepared();
    const completed = reached('completed');
    await service.start(run.id, { safeMode: false, batchSize: 1000 });
    await completed;

    expect(calls[2].args.join(' ')).toBe('apply -s target');
  });

  it('does not run apply when nothing has to change on the target', async () => {
    commands.dryRun = (options) => {
      options.onLine?.('No changes detected. Command aborted', 'stdout');
      return 0;
    };
    const run = await prepared();
    expect(run.plan).toMatchObject({ changes: 0, drops: 0, ddl: '' });

    const completed = reached('completed');
    await service.start(run.id);
    await completed;

    expect(calls.map((call) => call.args[0])).toEqual([
      'extract',
      'apply',
      'transfer',
    ]);
    expect(calls[2].args).toContain('--progress-json');
  });

  it('fails with the refusal of the CLI when safe mode stops the changes', async () => {
    commands.apply = (options) => {
      options.onLine?.(
        'Error: Nothing was changed: applying the model would drop something in the database and safe mode is on.',
        'stderr',
      );
      return 1;
    };
    const run = await prepared();
    const failed = reached('failed');
    await service.start(run.id);

    expect(await failed).toMatchObject({
      status: 'failed',
      step: 'apply',
      error:
        'Nothing was changed: applying the model would drop something in the database and safe mode is on.',
    });
    // No rows were copied.
    expect(calls.map((call) => call.args[0])).toEqual([
      'extract',
      'apply',
      'apply',
    ]);
  });

  it('stops the CLI when the transfer is stopped, and says the table is empty again', async () => {
    commands.transfer = (options) => {
      const say = (line: string) => options.onLine?.(line, 'stdout');
      say(
        '{"event":"transfer.plan","source":"source","target":"target","tables":["customer","note"]}',
      );
      say('{"event":"table.start","table":"customer"}');
      say('{"event":"table.rows","table":"customer","rows":2000,"total":null}');
      // Goes on until it is stopped.
      return new Promise<number>((resolve) => {
        endWaitingCommand = () => resolve(-1);
      });
    };
    const run = await prepared();
    const copying = new Promise<void>((resolve) => {
      tasks.updateProgress.mockImplementation(() => resolve());
    });
    const cancelled = reached('cancelled');
    await service.start(run.id);
    await copying;

    // A window that comes back to the screen gets the rows copied so far,
    // not what was last written to disk.
    expect((await service.run(run.id))?.progress[0]).toMatchObject({
      name: 'customer',
      status: 'copying',
      rows: 2000,
    });

    await service.cancel(run.id);

    expect(await cancelled).toMatchObject({
      status: 'cancelled',
      progress: [
        { name: 'customer', status: 'pending', rows: 0 },
        { name: 'note', status: 'pending', rows: 0 },
      ],
    });
    expect(stopped).toBe(1);
    expect(tasks.fail).not.toHaveBeenCalled();
    // And another transfer can be prepared afterwards.
    commands.transfer = () => 0;
    expect((await prepared()).status).toBe('ready');
  });

  it('runs one transfer at a time', async () => {
    commands.extract = () =>
      new Promise<number>((resolve) => {
        endWaitingCommand = () => resolve(-1);
      });
    const first = await service.prepare({
      sourceConnectionId: 'pg',
      targetConnectionId: 'duck',
      tables: [],
    });
    await expect(
      service.prepare({
        sourceConnectionId: 'duck',
        targetConnectionId: 'pg',
        tables: [],
      }),
    ).rejects.toThrow('Another transfer is running.');

    const cancelled = reached('cancelled');
    await service.cancel(first.id);
    expect((await cancelled).status).toBe('cancelled');
  });

  it('refuses to start what is not ready, and a batch size that makes no sense', async () => {
    await expect(service.start('abcdef-123456')).rejects.toThrow(
      'This transfer no longer exists.',
    );
    await expect(service.start('../../etc')).rejects.toThrow();
    const run = await prepared();
    await expect(service.start(run.id, { batchSize: 0 })).rejects.toThrow(
      'The batch size must be between 1 and 1000000.',
    );
  });
});

describe('the list of earlier transfers', () => {
  it('shows a run Studio was closed on as ended', async () => {
    const store = new TransferRunStore(root);
    await store.save({
      id: 'abcdef-000001',
      createdAt: 1,
      source: { connectionId: 'pg', name: 'shop', type: 'postgres' },
      target: { connectionId: 'duck', name: 'lake', type: 'duckdb' },
      tables: [],
      options: { safeMode: true, batchSize: 1000 },
      status: 'running',
      step: 'copy',
      progress: [],
    });

    const [run] = await service.runs();
    expect(run.status).toBe('failed');
    expect(run.error).toContain(
      'Studio was closed while this transfer was running',
    );
    // What is on disk is left as it was.
    expect((await store.get('abcdef-000001'))?.status).toBe('running');
  });

  it('deletes a run with its folder', async () => {
    const run = await prepared();
    await service.deleteRun(run.id);

    expect(await service.runs()).toEqual([]);
    expect(fs.existsSync(path.join(root, run.id))).toBe(false);
  });
});

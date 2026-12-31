import {
  applyTransferEvent,
  errorOf,
  overallProgress,
  parseDryRun,
  parseTransferEvent,
  summaryOf,
} from '../../../src/extensions/transfer/shared/transferProgress';
import type { TransferTableProgress } from '../../../src/extensions/transfer/shared/transferTypes';

// What `rosetta transfer --progress-json` and `rosetta apply --dry-run`
// print, as the CLI's own run in a temp folder printed it.

describe('progress lines of rosetta transfer', () => {
  it('reads a progress line and leaves ordinary lines alone', () => {
    expect(
      parseTransferEvent(
        '{"event":"table.rows","table":"customer","rows":2,"total":5}',
      ),
    ).toEqual({ event: 'table.rows', table: 'customer', rows: 2, total: 5 });
    expect(parseTransferEvent('customer: 5 rows copied')).toBeNull();
    expect(parseTransferEvent('Copying 2 tables from src to tgt.')).toBeNull();
    // JSON that is not one of the events, and text that only looks like JSON.
    expect(parseTransferEvent('{"event":"something.else"}')).toBeNull();
    expect(parseTransferEvent('{not json}')).toBeNull();
  });

  it('follows a table from the plan to its end', () => {
    let progress: TransferTableProgress[] = [];
    progress = applyTransferEvent(progress, {
      event: 'transfer.plan',
      tables: ['customer', 'note'],
    });
    expect(progress).toEqual([
      { name: 'customer', status: 'pending', rows: 0, total: null },
      { name: 'note', status: 'pending', rows: 0, total: null },
    ]);

    progress = applyTransferEvent(progress, {
      event: 'table.start',
      table: 'customer',
    });
    progress = applyTransferEvent(progress, {
      event: 'table.count.start',
      table: 'customer',
    });
    // The count has a state of its own: on a large table it takes a while.
    expect(progress[0].status).toBe('counting');

    progress = applyTransferEvent(progress, {
      event: 'table.count',
      table: 'customer',
      total: 5,
    });
    expect(progress[0]).toMatchObject({ status: 'copying', rows: 0, total: 5 });

    progress = applyTransferEvent(progress, {
      event: 'table.rows',
      table: 'customer',
      rows: 4,
      total: 5,
    });
    expect(progress[0]).toMatchObject({ status: 'copying', rows: 4, total: 5 });
    expect(overallProgress(progress)).toBeCloseTo(0.4);

    progress = applyTransferEvent(progress, {
      event: 'table.end',
      table: 'customer',
      status: 'copied',
      rows: 5,
      message: null,
    });
    expect(progress[0]).toEqual({
      name: 'customer',
      status: 'copied',
      rows: 5,
      total: 5,
      message: undefined,
    });
    expect(overallProgress(progress)).toBeCloseTo(0.5);
    // The other table was not touched.
    expect(progress[1].status).toBe('pending');
  });

  it('leaves a failed table without rows: the CLI rolled it back', () => {
    let progress: TransferTableProgress[] = [
      { name: 'ledger', status: 'copying', rows: 9000, total: 12000 },
    ];
    progress = applyTransferEvent(progress, {
      event: 'table.end',
      table: 'ledger',
      status: 'failed',
      rows: 0,
      message: 'column "amount": the value would be rounded',
    });
    expect(progress[0]).toEqual({
      name: 'ledger',
      status: 'failed',
      rows: 0,
      total: 12000,
      message: 'column "amount": the value would be rounded',
    });
    expect(overallProgress(progress)).toBe(1);
  });

  it('keeps a table that was reported before the plan', () => {
    // A source table with no table to go into ends before anything is planned.
    let progress = applyTransferEvent([], {
      event: 'table.end',
      table: 'orphan',
      status: 'failed',
      rows: 0,
      message: 'no single table with this name in the target model',
    });
    progress = applyTransferEvent(progress, {
      event: 'transfer.plan',
      tables: ['customer'],
    });
    expect(progress.map((table) => `${table.name}:${table.status}`)).toEqual([
      'customer:pending',
      'orphan:failed',
    ]);
  });

  it('shows rows without a total when the source could not count', () => {
    let progress = applyTransferEvent([], {
      event: 'table.count',
      table: 'events',
      total: null,
    });
    progress = applyTransferEvent(progress, {
      event: 'table.rows',
      table: 'events',
      rows: 1000,
      total: null,
    });
    expect(progress[0]).toMatchObject({ rows: 1000, total: null });
    // Nothing to measure against: the table counts as not yet done.
    expect(overallProgress(progress)).toBe(0);
  });

  it('reads the totals of the run from its last line', () => {
    expect(
      summaryOf({
        event: 'transfer.end',
        copied: 2,
        skipped: 1,
        failed: 0,
        rows: 6,
      }),
    ).toEqual({ copied: 2, skipped: 1, failed: 0, rows: 6 });
    expect(summaryOf({ event: 'table.start', table: 'customer' })).toBeNull();
  });
});

describe('what rosetta apply --dry-run printed', () => {
  it('reads the number of changes, the drops and the statements', () => {
    expect(
      parseDryRun([
        '$ rosetta apply -s target --dry-run',
        'Found 2 changes',
        'Changes: 2, drops: 1',
        'DROP TABLE IF EXISTS "keep_me";',
        '',
        'CREATE TABLE "customer"("id" integer NOT NULL, PRIMARY KEY ("id"));',
      ]),
    ).toEqual({
      changes: 2,
      drops: 1,
      ddl: 'DROP TABLE IF EXISTS "keep_me";\nCREATE TABLE "customer"("id" integer NOT NULL, PRIMARY KEY ("id"));',
    });
  });

  it('is nothing to change when the CLI found no changes', () => {
    expect(
      parseDryRun([
        '$ rosetta apply -s target --dry-run',
        'No changes detected. Command aborted',
      ]),
    ).toEqual({ changes: 0, drops: 0, ddl: '' });
  });
});

describe('why a rosetta command failed', () => {
  it('is the CLI own error with its causes and hints, without the verbose advice', () => {
    expect(
      errorOf([
        '$ rosetta extract -s source -t target',
        'Error: Can not connect to the database.',
        'Caused by: Connection refused',
        'Hint: no JDBC driver is installed for this connection URL.',
        'Run the command again with --verbose to see the full error details.',
      ]),
    ).toBe(
      'Can not connect to the database.\nCaused by: Connection refused\nHint: no JDBC driver is installed for this connection URL.',
    );
    expect(errorOf(['Successfully written ddl'])).toBeUndefined();
  });
});

import type {
  TransferPlan,
  TransferSummary,
  TransferTableProgress,
  TransferTableStatus,
} from './transferTypes';

// Reading what the Rosetta CLI prints. `transfer --progress-json` writes
// one JSON object per line with an `event` field between its ordinary
// messages (the CLI's docs/markdowns/transfer.md); `apply --dry-run` writes
// "Changes: N, drops: M" and then the statements.

/** A progress line of `rosetta transfer --progress-json`. */
export type TransferCliEvent =
  | { event: 'transfer.plan'; tables: string[] }
  | { event: 'table.start'; table: string }
  | { event: 'table.count.start'; table: string }
  | { event: 'table.count'; table: string; total: number | null }
  | { event: 'table.rows'; table: string; rows: number; total: number | null }
  | {
      event: 'table.end';
      table: string;
      status: 'copied' | 'skipped' | 'failed';
      rows: number;
      message: string | null;
    }
  | {
      event: 'transfer.end';
      copied: number;
      skipped: number;
      failed: number;
      rows: number;
    };

const EVENTS = new Set([
  'transfer.plan',
  'table.start',
  'table.count.start',
  'table.count',
  'table.rows',
  'table.end',
  'transfer.end',
]);

/** The progress event a line of CLI output is, or null for an ordinary line. */
export const parseTransferEvent = (line: string): TransferCliEvent | null => {
  const text = line.trim();
  if (!text.startsWith('{') || !text.endsWith('}')) return null;
  try {
    const parsed = JSON.parse(text);
    return parsed && EVENTS.has(parsed.event)
      ? (parsed as TransferCliEvent)
      : null;
  } catch {
    return null;
  }
};

const upsert = (
  progress: TransferTableProgress[],
  name: string,
  change: (table: TransferTableProgress) => TransferTableProgress,
): TransferTableProgress[] => {
  const index = progress.findIndex((table) => table.name === name);
  const current: TransferTableProgress =
    index >= 0
      ? progress[index]
      : { name, status: 'pending', rows: 0, total: null };
  const next = change(current);
  if (index < 0) return [...progress, next];
  return progress.map((table, position) => (position === index ? next : table));
};

/**
 * The progress of the tables after one more event. A table that is not in
 * the plan (a source table with no table to go into) is added when it is
 * reported.
 */
export const applyTransferEvent = (
  progress: TransferTableProgress[],
  event: TransferCliEvent,
): TransferTableProgress[] => {
  switch (event.event) {
    case 'transfer.plan': {
      // Tables reported before the plan (they could not be planned) stay.
      const planned = new Set(event.tables);
      const reported = progress.filter((table) => !planned.has(table.name));
      return [
        ...event.tables.map(
          (name): TransferTableProgress => ({
            name,
            status: 'pending',
            rows: 0,
            total: null,
          }),
        ),
        ...reported,
      ];
    }
    case 'table.start':
      return upsert(progress, event.table, (table) => ({
        ...table,
        status: 'copying',
      }));
    case 'table.count.start':
      return upsert(progress, event.table, (table) => ({
        ...table,
        status: 'counting',
      }));
    case 'table.count':
      return upsert(progress, event.table, (table) => ({
        ...table,
        status: 'copying',
        total: event.total,
      }));
    case 'table.rows':
      return upsert(progress, event.table, (table) => ({
        ...table,
        status: 'copying',
        rows: event.rows,
        total: event.total ?? table.total,
      }));
    case 'table.end':
      return upsert(progress, event.table, (table) => ({
        ...table,
        status: event.status as TransferTableStatus,
        // A failed table was rolled back: it has no rows.
        rows: event.status === 'copied' ? event.rows : 0,
        total:
          event.status === 'copied' ? (table.total ?? event.rows) : table.total,
        message: event.message ?? undefined,
      }));
    default:
      return progress;
  }
};

export const summaryOf = (event: TransferCliEvent): TransferSummary | null =>
  event.event === 'transfer.end'
    ? {
        copied: event.copied,
        skipped: event.skipped,
        failed: event.failed,
        rows: event.rows,
      }
    : null;

/**
 * What `rosetta apply --dry-run` printed, without the tables (the caller
 * reads those from the model). No "Changes:" line means there is nothing
 * to change.
 */
export const parseDryRun = (
  lines: string[],
): Pick<TransferPlan, 'changes' | 'drops' | 'ddl'> => {
  const header = lines.findIndex((line) =>
    /^Changes: \d+, drops: \d+\s*$/.test(line),
  );
  if (header < 0) return { changes: 0, drops: 0, ddl: '' };
  const [, changes, drops] = lines[header].match(
    /^Changes: (\d+), drops: (\d+)/,
  ) as RegExpMatchArray;
  const ddl = lines
    .slice(header + 1)
    .filter((line) => line.trim() !== '')
    .join('\n');
  return { changes: Number(changes), drops: Number(drops), ddl };
};

/**
 * The CLI's own words for why a command failed: its "Error:" line and the
 * causes and hints under it, without the "run again with --verbose" line.
 */
export const errorOf = (lines: string[]): string | undefined => {
  const start = lines.findIndex((line) => line.startsWith('Error:'));
  if (start < 0) return undefined;
  return lines
    .slice(start)
    .filter(
      (line) =>
        line.trim() !== '' && !line.startsWith('Run the command again with'),
    )
    .map((line) => line.replace(/^Error:\s*/, ''))
    .join('\n');
};

/** How far the whole run is, from 0 to 1: finished tables, and the rows of the one being copied. */
export const overallProgress = (progress: TransferTableProgress[]): number => {
  if (progress.length === 0) return 0;
  const done = progress.reduce((sum, table) => {
    if (
      table.status === 'copied' ||
      table.status === 'skipped' ||
      table.status === 'failed'
    ) {
      return sum + 1;
    }
    if (table.status === 'copying' && table.total && table.total > 0) {
      return sum + Math.min(table.rows / table.total, 1);
    }
    return sum;
  }, 0);
  return done / progress.length;
};

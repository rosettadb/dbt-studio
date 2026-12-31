import type {
  TransferRun,
  TransferTableProgress,
} from '../../shared/transferTypes';

/**
 * A table of a run as the diagram and the table list show it: what is
 * happening to it, and the table it lands in on the target. Worked out
 * from the run alone, so there is nothing to keep in step with it.
 */
export interface TransferTableView extends TransferTableProgress {
  /** The table on the target, as `schema.table` or `table`. */
  targetName: string;
}

const lastPart = (qualified: string): string =>
  qualified.slice(qualified.lastIndexOf('.') + 1);

const same = (a: string, b: string): boolean =>
  a.toLowerCase() === b.toLowerCase();

/**
 * Every table of a run. The CLI names a table without its schema while it
 * copies; the plan has the target tables with theirs. Tables the copy has
 * not reached (or before it starts) are waiting.
 */
export const tablesOf = (run: TransferRun): TransferTableView[] => {
  const unmatched = [...(run.plan?.tables ?? [])];
  const take = (name: string): string | undefined => {
    const exact = unmatched.findIndex((planned) => same(planned, name));
    const index =
      exact >= 0
        ? exact
        : unmatched.findIndex((planned) => same(lastPart(planned), name));
    return index >= 0 ? unmatched.splice(index, 1)[0] : undefined;
  };
  const reached = run.progress.map((table) => ({
    ...table,
    targetName: take(table.name) ?? table.name,
  }));
  const waiting = unmatched.map(
    (targetName): TransferTableView => ({
      name: lastPart(targetName),
      status: 'pending',
      rows: 0,
      total: null,
      targetName,
    }),
  );
  return [...reached, ...waiting];
};

/**
 * How full the target table is, from 0 to 1. Null while rows arrive
 * without a total to measure them against.
 */
export const fractionOf = (table: TransferTableProgress): number | null => {
  if (table.status === 'copied') return 1;
  if (table.status !== 'copying') return 0;
  if (table.total === null) return null;
  if (table.total <= 0) return 1;
  return Math.min(1, table.rows / table.total);
};

/** The table that is being counted or copied right now, by its place in the list. */
export const activeIndexOf = (tables: TransferTableProgress[]): number =>
  tables.findIndex(
    (table) => table.status === 'counting' || table.status === 'copying',
  );

/** What the line between a source and a target table says. */
export const lineLabelOf = (table: TransferTableProgress): string => {
  switch (table.status) {
    case 'counting':
      return 'Counting rows…';
    case 'copying': {
      const fraction = fractionOf(table);
      return fraction === null
        ? 'Copying'
        : `Copying · ${Math.floor(fraction * 100)}%`;
    }
    case 'copied':
      return 'Copied';
    case 'skipped':
      return 'Skipped';
    case 'failed':
      return 'Failed';
    default:
      return '';
  }
};

// Where things are on the canvas: sources in a column on the left, each
// target on the same row on the right.
export const NODE_WIDTH = 240;
export const NODE_HEIGHT = 56;
export const ROW_GAP = 18;
export const COLUMN_GAP = 160;
export const HEADER_HEIGHT = 40;
export const HEADER_GAP = 16;

export const TARGET_X = NODE_WIDTH + COLUMN_GAP;
/** From the left edge of the sources to the right edge of the targets. */
export const CONTENT_WIDTH = TARGET_X + NODE_WIDTH;
export const rowY = (index: number): number => index * (NODE_HEIGHT + ROW_GAP);
/** The middle of a row, for moving the view to it. */
export const rowCenter = (index: number): { x: number; y: number } => ({
  x: (TARGET_X + NODE_WIDTH) / 2,
  y: rowY(index) + NODE_HEIGHT / 2,
});

export const sourceNodeId = (index: number): string => `source-${index}`;
export const targetNodeId = (index: number): string => `target-${index}`;
export const SOURCE_HEADER_ID = 'source-header';
export const TARGET_HEADER_ID = 'target-header';

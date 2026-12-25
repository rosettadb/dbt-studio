import {
  activeIndexOf,
  fractionOf,
  lineLabelOf,
  tablesOf,
} from '../../../src/extensions/transfer/renderer/diagram/transferDiagramModel';
import type {
  TransferRun,
  TransferTableProgress,
} from '../../../src/extensions/transfer/shared/transferTypes';

// What the diagram and the table list draw is worked out from the run.

const aRun = (patch: Partial<TransferRun>): TransferRun => ({
  id: 'abcdef-000001',
  createdAt: 1,
  source: { connectionId: 'pg', name: 'shop', type: 'postgres' },
  target: { connectionId: 'duck', name: 'lake', type: 'duckdb' },
  tables: [],
  options: { safeMode: true, batchSize: 1000 },
  status: 'running',
  step: 'copy',
  progress: [],
  ...patch,
});

const plan = (tables: string[]) => ({ changes: 1, drops: 0, ddl: '', tables });

const table = (
  patch: Partial<TransferTableProgress>,
): TransferTableProgress => ({
  name: 'customer',
  status: 'pending',
  rows: 0,
  total: null,
  ...patch,
});

describe('the tables of a run', () => {
  it('are the planned tables, all waiting, before the copy starts', () => {
    expect(
      tablesOf(
        aRun({
          status: 'ready',
          step: 'plan',
          plan: plan(['public.customer', 'public.note']),
        }),
      ),
    ).toEqual([
      {
        name: 'customer',
        targetName: 'public.customer',
        status: 'pending',
        rows: 0,
        total: null,
      },
      {
        name: 'note',
        targetName: 'public.note',
        status: 'pending',
        rows: 0,
        total: null,
      },
    ]);
  });

  it('are in the order they are copied, each with the table it lands in', () => {
    const tables = tablesOf(
      aRun({
        plan: plan(['public.customer', 'public.note', 'public.audit']),
        progress: [
          table({ name: 'note', status: 'copied', rows: 1, total: 1 }),
          table({ name: 'Customer', status: 'copying', rows: 2, total: 5 }),
        ],
      }),
    );

    expect(
      tables.map(({ name, targetName, status }) => [name, targetName, status]),
    ).toEqual([
      ['note', 'public.note', 'copied'],
      // The CLI and the plan may write a name in a different case.
      ['Customer', 'public.customer', 'copying'],
      // Not reached yet.
      ['audit', 'public.audit', 'pending'],
    ]);
  });

  it('keeps tables of the same name in two schemas apart', () => {
    const tables = tablesOf(
      aRun({
        plan: plan(['a.item', 'b.item']),
        progress: [
          table({ name: 'item', status: 'copied', rows: 1, total: 1 }),
          table({ name: 'item', status: 'copying', rows: 0, total: 9 }),
        ],
      }),
    );

    expect(tables.map((view) => view.targetName)).toEqual(['a.item', 'b.item']);
  });

  it('are those the CLI reports when there is no plan, or a target without schemas', () => {
    expect(
      tablesOf(aRun({ progress: [table({ status: 'counting' })] })).map(
        (view) => view.targetName,
      ),
    ).toEqual(['customer']);
    expect(
      tablesOf(
        aRun({
          plan: plan(['customer']),
          progress: [table({ status: 'counting' })],
        }),
      ).map((view) => view.targetName),
    ).toEqual(['customer']);
  });
});

describe('how full a target table is', () => {
  it('goes from nothing to all of it with the rows', () => {
    expect(fractionOf(table({ status: 'pending' }))).toBe(0);
    expect(fractionOf(table({ status: 'counting' }))).toBe(0);
    expect(
      fractionOf(table({ status: 'copying', rows: 1000, total: 2500 })),
    ).toBe(0.4);
    expect(fractionOf(table({ status: 'copied', rows: 5, total: 5 }))).toBe(1);
    // A table that failed or was skipped is left empty.
    expect(fractionOf(table({ status: 'failed', rows: 0, total: 5 }))).toBe(0);
    expect(fractionOf(table({ status: 'skipped' }))).toBe(0);
  });

  it('is not known while rows arrive without a total', () => {
    expect(
      fractionOf(table({ status: 'copying', rows: 10, total: null })),
    ).toBeNull();
  });

  it('never passes all of it, and an empty table is full at once', () => {
    expect(fractionOf(table({ status: 'copying', rows: 12, total: 10 }))).toBe(
      1,
    );
    expect(fractionOf(table({ status: 'copying', rows: 0, total: 0 }))).toBe(1);
  });
});

describe('what the line of a table says', () => {
  it('is what is happening to the table', () => {
    expect(lineLabelOf(table({ status: 'pending' }))).toBe('');
    expect(lineLabelOf(table({ status: 'counting' }))).toBe('Counting rows…');
    expect(
      lineLabelOf(table({ status: 'copying', rows: 999, total: 1000 })),
    ).toBe('Copying · 99%');
    expect(
      lineLabelOf(table({ status: 'copying', rows: 5, total: null })),
    ).toBe('Copying');
    expect(lineLabelOf(table({ status: 'copied' }))).toBe('Copied');
    expect(lineLabelOf(table({ status: 'skipped' }))).toBe('Skipped');
    expect(lineLabelOf(table({ status: 'failed' }))).toBe('Failed');
  });
});

describe('the table the view follows', () => {
  it('is the one being counted or copied', () => {
    expect(
      activeIndexOf([
        table({ status: 'copied' }),
        table({ status: 'counting' }),
        table({ status: 'pending' }),
      ]),
    ).toBe(1);
    expect(activeIndexOf([table({ status: 'copied' })])).toBe(-1);
  });
});

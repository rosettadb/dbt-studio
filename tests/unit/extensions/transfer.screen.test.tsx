import React from 'react';
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from 'react-query';
import { NewTransfer } from '../../../src/extensions/transfer/renderer/components/NewTransfer';
import { RunView } from '../../../src/extensions/transfer/renderer/components/RunView';
import { ipc } from '../../../src/extensions/transfer/renderer/ipc';
import { transferStore } from '../../../src/extensions/transfer/renderer/transferStore';
import {
  TRANSFER_CHANNELS,
  type TransferEndpoints,
  type TransferRun,
} from '../../../src/extensions/transfer/shared/transferTypes';

// The parts of the Transfer screen, drawn as the window draws them. The
// main half is a stand-in that answers each channel.

const endpoints: TransferEndpoints = {
  endpoints: [
    {
      connectionId: 'pg',
      name: 'shop',
      type: 'postgres',
      source: { allowed: true },
      target: { allowed: true },
    },
    {
      connectionId: 'duck',
      name: 'lake',
      type: 'duckdb',
      source: { allowed: true },
      target: { allowed: true },
    },
    {
      connectionId: 'ora',
      name: 'ledger',
      type: 'oracle',
      source: { allowed: true },
      target: { allowed: true },
    },
    {
      connectionId: 'dbx',
      name: 'bricks',
      type: 'databricks',
      source: { allowed: true },
      target: {
        allowed: false,
        reason: 'The Rosetta CLI cannot create tables on Databricks.',
      },
    },
  ],
  pairs: {
    postgres: {
      duckdb: { allowed: true, verified: true },
      oracle: { allowed: true, verified: false },
    },
    duckdb: { postgres: { allowed: true, verified: true } },
  },
};

const aRun = (patch: Partial<TransferRun>): TransferRun => ({
  id: 'abcdef-000001',
  createdAt: 1,
  source: { connectionId: 'pg', name: 'shop', type: 'postgres' },
  target: { connectionId: 'duck', name: 'lake', type: 'duckdb' },
  tables: [],
  options: { safeMode: true, batchSize: 1000 },
  status: 'ready',
  step: 'plan',
  progress: [],
  ...patch,
});

const plan = (drops: number) => ({
  changes: 2,
  drops,
  ddl:
    drops > 0
      ? 'DROP TABLE IF EXISTS "public"."old";\nCREATE TABLE "public"."customer"("id" integer NOT NULL);'
      : 'CREATE SCHEMA IF NOT EXISTS "public";\nCREATE TABLE "public"."customer"("id" integer NOT NULL);',
  tables: ['public.customer', 'public.note'],
});

/** What the main half answers, per channel. */
let answers: Record<string, (...args: any[]) => unknown>;
const invoke = jest.fn(async (channel: string, ...args: unknown[]) => {
  const answer = answers[channel];
  if (!answer) throw new Error(`No answer for ${channel}`);
  return answer(...args);
});

const callsTo = (channel: string) =>
  invoke.mock.calls
    .filter(([called]) => called === channel)
    .map(([, ...args]) => args);

const draw = (ui: React.ReactElement) =>
  render(
    <QueryClientProvider client={new QueryClient()}>
      <MemoryRouter>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );

beforeAll(() => {
  // jsdom lays nothing out, so it has no scrolling: the log follows its end.
  Element.prototype.scrollIntoView = jest.fn();
});

beforeEach(() => {
  invoke.mockClear();
  answers = {
    [TRANSFER_CHANNELS.endpoints]: () => endpoints,
    [TRANSFER_CHANNELS.tables]: () => [
      { name: 'customer', schema: 'public', columns: 4 },
      { name: 'note', schema: 'public', columns: 2 },
    ],
    [TRANSFER_CHANNELS.log]: () => [],
  };
  ipc.bind({ invoke: invoke as any, on: () => ({ dispose: () => undefined }) });
  act(() => transferStore.reset());
});

describe('the form for a new transfer', () => {
  it('asks for the two connections before anything can be prepared', async () => {
    draw(<NewTransfer />);

    expect(await screen.findByText('New transfer')).toBeTruthy();
    expect(screen.getByTestId('transfer-prepare')).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('lists a connection that cannot be the target with the reason, greyed out', async () => {
    draw(<NewTransfer />);
    await screen.findByText('New transfer');

    fireEvent.mouseDown(
      within(screen.getByTestId('transfer-target-select')).getByRole(
        'combobox',
      ),
    );
    const options = within(await screen.findByRole('listbox'));

    expect(
      options
        .getByTestId('transfer-target-option-lake')
        .getAttribute('aria-disabled'),
    ).toBeNull();
    const refused = options
      .getByText('The Rosetta CLI cannot create tables on Databricks.')
      .closest('li') as HTMLElement;
    expect(refused.getAttribute('aria-disabled')).toBe('true');
    expect(within(refused).getByText('bricks')).toBeTruthy();

    // Picking one of the others is kept as the target.
    fireEvent.click(options.getByTestId('transfer-target-option-lake'));
    expect(transferStore.getState().draft.targetId).toBe('duck');
  });

  it('says whether the CLI tests cover the picked combination', async () => {
    act(() => transferStore.setDraft({ sourceId: 'pg', targetId: 'duck' }));
    draw(<NewTransfer />);

    const chip = await screen.findByTestId('transfer-pair-chip');
    expect(chip.textContent).toBe('Tested combination');

    act(() => transferStore.setDraft({ targetId: 'ora' }));
    expect(screen.getByTestId('transfer-pair-chip').textContent).toBe(
      'Not tested yet',
    );
  });

  it('refuses a combination the CLI has nothing for, with the reason', async () => {
    act(() => transferStore.setDraft({ sourceId: 'duck', targetId: 'ora' }));
    draw(<NewTransfer />);

    await screen.findByText('New transfer');
    expect(screen.queryByTestId('transfer-pair-chip')).toBeNull();
    expect(screen.getByTestId('transfer-prepare')).toHaveProperty(
      'disabled',
      true,
    );
  });

  it('prepares the transfer of the picked tables and shows that run', async () => {
    const prepared = aRun({ status: 'preparing', step: 'extract' });
    answers[TRANSFER_CHANNELS.prepare] = () => prepared;
    act(() =>
      transferStore.setDraft({
        sourceId: 'pg',
        targetId: 'duck',
        tables: ['customer'],
      }),
    );
    draw(<NewTransfer />);

    const button = await screen.findByTestId('transfer-prepare');
    await waitFor(() => expect(button).toHaveProperty('disabled', false));
    fireEvent.click(button);

    await waitFor(() =>
      expect(transferStore.getState().selectedRunId).toBe(prepared.id),
    );
    expect(callsTo(TRANSFER_CHANNELS.prepare)).toEqual([
      [
        {
          sourceConnectionId: 'pg',
          targetConnectionId: 'duck',
          tables: ['customer'],
        },
      ],
    ]);
    expect(transferStore.getState().runs).toEqual([prepared]);
  });

  it('does not prepare a second transfer while one is running', async () => {
    act(() => {
      transferStore.setDraft({ sourceId: 'pg', targetId: 'duck' });
      transferStore.applyRun(aRun({ status: 'running', step: 'copy' }));
    });
    draw(<NewTransfer />);

    expect(await screen.findByTestId('transfer-prepare')).toHaveProperty(
      'disabled',
      true,
    );
  });
});

describe('the step before a transfer starts', () => {
  const safeMode = () =>
    screen.getByTestId('transfer-safe-mode') as HTMLInputElement;

  it('shows what will be created, with safe mode on', () => {
    draw(<RunView run={aRun({ plan: plan(0) })} />);

    expect(screen.getByTestId('transfer-plan-tables').textContent).toBe(
      'public.customer, public.note',
    );
    expect(screen.getByTestId('transfer-plan-ddl').textContent).toContain(
      'CREATE TABLE "public"."customer"',
    );
    expect(screen.queryByTestId('transfer-drop-warning')).toBeNull();
    expect(safeMode().checked).toBe(true);
    expect(screen.getByTestId('transfer-start')).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('starts in safe mode unless the user switches it off', async () => {
    const run = aRun({ plan: plan(0) });
    answers[TRANSFER_CHANNELS.start] = () =>
      aRun({ plan: plan(0), status: 'running', step: 'apply' });
    draw(<RunView run={run} />);

    fireEvent.click(screen.getByTestId('transfer-start'));
    await waitFor(() =>
      expect(callsTo(TRANSFER_CHANNELS.start)).toEqual([
        [run.id, { safeMode: true, batchSize: 1000 }],
      ]),
    );

    fireEvent.click(safeMode());
    expect(safeMode().checked).toBe(false);
    fireEvent.change(screen.getByTestId('transfer-batch-size'), {
      target: { value: '250' },
    });
    await waitFor(() =>
      expect(screen.getByTestId('transfer-start')).toHaveProperty(
        'disabled',
        false,
      ),
    );
    fireEvent.click(screen.getByTestId('transfer-start'));
    await waitFor(() =>
      expect(callsTo(TRANSFER_CHANNELS.start)[1]).toEqual([
        run.id,
        { safeMode: false, batchSize: 250 },
      ]),
    );
  });

  it('does not start a transfer that would drop something while safe mode is on', () => {
    draw(<RunView run={aRun({ plan: plan(1) })} />);

    expect(screen.getByTestId('transfer-drop-warning')).toBeTruthy();
    expect(
      screen.getByText(
        'With safe mode on this transfer will not start: 1 change drops something.',
      ),
    ).toBeTruthy();
    expect(screen.getByTestId('transfer-start')).toHaveProperty(
      'disabled',
      true,
    );

    // The user allows it.
    fireEvent.click(safeMode());
    expect(screen.getByTestId('transfer-start')).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('does not start with a batch size that makes no sense', () => {
    draw(<RunView run={aRun({ plan: plan(0) })} />);

    fireEvent.change(screen.getByTestId('transfer-batch-size'), {
      target: { value: '0' },
    });
    expect(screen.getByTestId('transfer-start')).toHaveProperty(
      'disabled',
      true,
    );
    expect(screen.getByText('A whole number from 1 to 1,000,000')).toBeTruthy();
  });

  it('says that nothing has to change when the tables are there already', () => {
    draw(<RunView run={aRun({ plan: { ...plan(0), changes: 0, ddl: '' } })} />);

    expect(screen.queryByTestId('transfer-plan-ddl')).toBeNull();
    expect(
      screen.getByText(/Nothing has to change\s+on the target/),
    ).toBeTruthy();
  });
});

describe('a transfer that is running', () => {
  it('says that the rows are being counted, so that it does not look stuck', () => {
    draw(
      <RunView
        run={aRun({
          status: 'running',
          step: 'copy',
          progress: [
            { name: 'customer', status: 'counting', rows: 0, total: null },
            { name: 'note', status: 'pending', rows: 0, total: null },
          ],
        })}
      />,
    );

    expect(screen.getByTestId('transfer-activity').textContent).toBe(
      'Getting the row count of customer…',
    );
    const row = screen.getByTestId('transfer-table-customer');
    expect(row.getAttribute('data-status')).toBe('counting');
    expect(within(row).getByText('Counting rows…')).toBeTruthy();
    // A bar that moves without a measure, for the table and for the run.
    expect(
      within(row).getByRole('progressbar').getAttribute('aria-valuenow'),
    ).toBeNull();
    expect(
      within(screen.getByTestId('transfer-table-note')).getByText('Waiting'),
    ).toBeTruthy();
  });

  it('shows the rows of the table being copied against its total', () => {
    draw(
      <RunView
        run={aRun({
          status: 'running',
          step: 'copy',
          progress: [
            { name: 'customer', status: 'copied', rows: 5, total: 5 },
            { name: 'note', status: 'copying', rows: 1000, total: 2500 },
          ],
        })}
      />,
    );

    expect(screen.getByTestId('transfer-activity').textContent).toBe(
      'Copying note…',
    );
    const row = within(screen.getByTestId('transfer-table-note'));
    expect(row.getByText('1,000 of 2,500 rows')).toBeTruthy();
    expect(row.getByRole('progressbar').getAttribute('aria-valuenow')).toBe(
      '40',
    );
    expect(
      within(screen.getByTestId('transfer-table-customer')).getByText(
        '5 rows copied',
      ),
    ).toBeTruthy();
  });

  it('stops only after the user has confirmed', async () => {
    answers[TRANSFER_CHANNELS.cancel] = () => undefined;
    const run = aRun({ status: 'running', step: 'copy' });
    draw(<RunView run={run} />);

    fireEvent.click(screen.getByTestId('transfer-stop'));
    expect(callsTo(TRANSFER_CHANNELS.cancel)).toEqual([]);
    expect(await screen.findByText('Stop the transfer?')).toBeTruthy();
  });
});

describe('a transfer that has ended', () => {
  it('shows what was copied, and the reason under a table that failed', () => {
    draw(
      <RunView
        run={aRun({
          status: 'completed',
          step: 'copy',
          startedAt: 1000,
          finishedAt: 43000,
          summary: { copied: 1, skipped: 0, failed: 1, rows: 5 },
          progress: [
            { name: 'customer', status: 'copied', rows: 5, total: 5 },
            {
              name: 'note',
              status: 'failed',
              rows: 0,
              total: 1,
              message: 'column "body": value too long',
            },
          ],
        })}
      />,
    );

    expect(screen.getByTestId('transfer-run-status').textContent).toBe(
      'Finished with failures',
    );
    expect(screen.getByTestId('transfer-summary').textContent).toContain(
      '1 table copied (5 rows), 0 skipped, 1 failed.',
    );
    expect(
      within(screen.getByTestId('transfer-table-note')).getByText(
        'column "body": value too long',
      ),
    ).toBeTruthy();
    expect(screen.queryByTestId('transfer-stop')).toBeNull();
  });

  it('shows why a transfer failed, in the words of the CLI, with the log open', async () => {
    answers[TRANSFER_CHANNELS.log] = () => [
      '$ rosetta apply -s target --safe-mode',
      'Error: Nothing was changed: applying the model would drop something in the database and safe mode is on.',
    ];
    draw(
      <RunView
        run={aRun({
          status: 'failed',
          step: 'apply',
          error:
            'Nothing was changed: applying the model would drop something in the database and safe mode is on.',
        })}
      />,
    );

    expect(screen.getByTestId('transfer-error').textContent).toContain(
      'safe mode is on',
    );
    await waitFor(() =>
      expect(screen.getByTestId('transfer-log').textContent).toContain(
        '$ rosetta apply -s target --safe-mode',
      ),
    );
  });

  it('fills the form with the same connections and tables for another go', () => {
    const run = aRun({
      status: 'completed',
      step: 'copy',
      tables: ['customer'],
      summary: { copied: 1, skipped: 0, failed: 0, rows: 5 },
    });
    act(() => {
      transferStore.applyRun(run);
      transferStore.select(run.id);
    });
    draw(<RunView run={run} />);

    fireEvent.click(screen.getByTestId('transfer-again'));

    expect(transferStore.getState().draft).toEqual({
      sourceId: 'pg',
      targetId: 'duck',
      tables: ['customer'],
    });
    expect(transferStore.getState().selectedRunId).toBeNull();
  });
});

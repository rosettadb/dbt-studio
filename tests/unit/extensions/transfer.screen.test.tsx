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

// React Flow needs a browser that lays things out. This stand-in draws the
// boxes and lines it is given with the extension's own components, without
// placing them.
const mockSetCenter = jest.fn();
jest.mock('reactflow', () => {
  // eslint-disable-next-line global-require
  const ReactInMock = require('react');
  const Passthrough = ({ children }: { children?: React.ReactNode }) =>
    ReactInMock.createElement(ReactInMock.Fragment, null, children);
  return {
    __esModule: true,
    default: ({ nodes, edges, nodeTypes, edgeTypes, children }: any) =>
      ReactInMock.createElement(
        'div',
        { 'data-testid': 'flow' },
        nodes.map((node: any) =>
          ReactInMock.createElement(nodeTypes[node.type], {
            key: node.id,
            id: node.id,
            data: node.data,
          }),
        ),
        ReactInMock.createElement(
          'svg',
          null,
          edges.map((edge: any) =>
            ReactInMock.createElement(edgeTypes[edge.type], {
              key: edge.id,
              id: edge.id,
              data: edge.data,
              sourceX: 0,
              sourceY: 0,
              targetX: 100,
              targetY: 0,
            }),
          ),
        ),
        children,
      ),
    ReactFlowProvider: Passthrough,
    Panel: Passthrough,
    EdgeLabelRenderer: Passthrough,
    Controls: () => null,
    Background: () => null,
    MiniMap: () =>
      ReactInMock.createElement('div', { 'data-testid': 'mini-map' }),
    Handle: () => null,
    Position: { Left: 'left', Right: 'right' },
    BaseEdge: ({ path }: any) => ReactInMock.createElement('path', { d: path }),
    getStraightPath: () => ['M 0 0 L 100 0', 50, 0],
    useReactFlow: () => ({
      setCenter: mockSetCenter,
      getZoom: () => 1,
      viewportInitialized: true,
    }),
    useStoreApi: () => ({ getState: () => ({ width: 480 }) }),
  };
});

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
  mockSetCenter.mockClear();
  answers = {
    [TRANSFER_CHANNELS.endpoints]: () => endpoints,
    [TRANSFER_CHANNELS.tables]: () => ({
      tables: [
        { name: 'audit', schema: 'internal', columns: 3 },
        { name: 'customer', schema: 'public', columns: 4 },
        { name: 'note', schema: 'public', columns: 2 },
      ],
      defaultSchema: 'public',
    }),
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
    // The tables are there: the schema they are listed for is known.
    await screen.findByTestId('transfer-table-list');
    fireEvent.click(button);

    await waitFor(() =>
      expect(transferStore.getState().selectedRunId).toBe(prepared.id),
    );
    expect(callsTo(TRANSFER_CHANNELS.prepare)).toEqual([
      [
        {
          sourceConnectionId: 'pg',
          targetConnectionId: 'duck',
          schema: 'public',
          tables: ['customer'],
        },
      ],
    ]);
    expect(transferStore.getState().runs).toEqual([prepared]);
  });

  it('lists the tables of one schema and asks for that schema to be read', async () => {
    const prepared = aRun({ status: 'preparing', step: 'extract' });
    answers[TRANSFER_CHANNELS.prepare] = () => prepared;
    act(() => transferStore.setDraft({ sourceId: 'pg', targetId: 'duck' }));
    draw(<NewTransfer />);

    // The schema the source starts with.
    const list = await screen.findByTestId('transfer-table-list');
    expect(list.textContent).toContain('customer');
    expect(list.textContent).toContain('note');
    expect(list.textContent).not.toContain('audit');

    act(() => transferStore.setDraft({ schema: 'internal', tables: null }));
    expect(list.textContent).toContain('audit');
    expect(list.textContent).not.toContain('customer');

    fireEvent.click(screen.getByTestId('transfer-prepare'));
    await waitFor(() =>
      expect(transferStore.getState().selectedRunId).toBe(prepared.id),
    );
    expect(callsTo(TRANSFER_CHANNELS.prepare)).toEqual([
      [
        {
          sourceConnectionId: 'pg',
          targetConnectionId: 'duck',
          schema: 'internal',
          tables: [],
        },
      ],
    ]);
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

  it('shows what will be copied where, with safe mode on', () => {
    draw(<RunView run={aRun({ plan: plan(0) })} />);

    expect(screen.getByTestId('transfer-plan-summary').textContent).toBe(
      '2 tables will be filled on lake',
    );
    // The diagram is in front: every table of the plan, still waiting.
    expect(screen.getByTestId('transfer-panel-diagram')).toBeTruthy();
    expect(
      screen.getByTestId('transfer-node-source-customer').textContent,
    ).toContain('customer');
    const target = screen.getByTestId('transfer-node-target-customer');
    expect(target.textContent).toContain('public.customer');
    expect(target.getAttribute('data-status')).toBe('pending');
    expect(target.getAttribute('data-fill')).toBe('0');
    expect(screen.getByTestId('transfer-node-target-note')).toBeTruthy();
    expect(screen.getByTestId('transfer-tab-tables').textContent).toBe(
      'Tables (2)',
    );
    expect(safeMode().checked).toBe(true);
    expect(screen.getByTestId('transfer-start')).toHaveProperty(
      'disabled',
      false,
    );
  });

  it('shows the statements that will be run in a tab of their own', () => {
    draw(<RunView run={aRun({ plan: plan(0) })} />);

    expect(screen.queryByTestId('transfer-plan-ddl')).toBeNull();
    fireEvent.click(screen.getByTestId('transfer-show-statements'));

    expect(screen.getByTestId('transfer-plan-ddl').textContent).toContain(
      'CREATE TABLE "public"."customer"',
    );
    expect(screen.queryByTestId('transfer-drop-warning')).toBeNull();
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

    expect(screen.getByTestId('transfer-plan-changes').textContent).toContain(
      '1 of the changes drops something that is on lake now.',
    );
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

    // What would be dropped is with the statements.
    fireEvent.click(screen.getByTestId('transfer-tab-statements'));
    expect(screen.getByTestId('transfer-drop-warning')).toBeTruthy();
    expect(screen.getByTestId('transfer-plan-ddl').textContent).toContain(
      'DROP TABLE IF EXISTS "public"."old"',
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

    expect(screen.queryByTestId('transfer-tab-statements')).toBeNull();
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
    // In the diagram: said on the line, and the target box is not filled yet.
    expect(screen.getByTestId('transfer-line-customer').textContent).toBe(
      'Counting rows…',
    );
    const box = screen.getByTestId('transfer-node-target-customer');
    expect(box.getAttribute('data-status')).toBe('counting');
    expect(box.getAttribute('data-fill')).toBe('0');
    expect(screen.queryByTestId('transfer-line-note')).toBeNull();

    // In the list: the same, in words.
    fireEvent.click(screen.getByTestId('transfer-tab-tables'));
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
    // In the diagram: the target box is filled as far as the rows have come,
    // and a dot runs along the line of the table being copied.
    const box = screen.getByTestId('transfer-node-target-note');
    expect(box.getAttribute('data-fill')).toBe('40');
    expect(within(box).getByText('1,000 of 2,500 rows')).toBeTruthy();
    expect(screen.getByTestId('transfer-line-note').textContent).toBe(
      'Copying · 40%',
    );
    expect(screen.getByTestId('transfer-pulse-note')).toBeTruthy();
    expect(
      screen
        .getByTestId('transfer-node-target-customer')
        .getAttribute('data-fill'),
    ).toBe('100');
    expect(screen.getByTestId('transfer-line-customer').textContent).toBe(
      'Copied',
    );
    expect(screen.queryByTestId('transfer-pulse-customer')).toBeNull();
    expect(
      within(screen.getByTestId('transfer-node-source-note')).getByText(
        '2,500 rows',
      ),
    ).toBeTruthy();

    fireEvent.click(screen.getByTestId('transfer-tab-tables'));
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
    const failed = screen.getByTestId('transfer-node-target-note');
    expect(failed.getAttribute('data-status')).toBe('failed');
    expect(
      within(failed).getByText('column "body": value too long'),
    ).toBeTruthy();
    expect(screen.getByTestId('transfer-line-note').textContent).toBe('Failed');

    fireEvent.click(screen.getByTestId('transfer-tab-tables'));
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

  it('fills the form with the same connections, schema and tables for another go', () => {
    const run = aRun({
      status: 'completed',
      step: 'copy',
      sourceSchema: 'public',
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
      schema: 'public',
      tables: ['customer'],
    });
    expect(transferStore.getState().selectedRunId).toBeNull();
  });
});

describe('the tables of a run as a list', () => {
  const run = () =>
    aRun({
      status: 'completed',
      step: 'copy',
      plan: {
        changes: 0,
        drops: 0,
        ddl: '',
        tables: [
          'public.customer',
          'public.customer_address',
          'public.note',
          'public.audit',
        ],
      },
      summary: { copied: 2, skipped: 1, failed: 1, rows: 12 },
      progress: [
        { name: 'customer', status: 'copied', rows: 5, total: 5 },
        { name: 'customer_address', status: 'copied', rows: 7, total: 7 },
        {
          name: 'note',
          status: 'skipped',
          rows: 0,
          total: null,
          message: 'the target table already has rows',
        },
        {
          name: 'audit',
          status: 'failed',
          rows: 0,
          total: 3,
          message: 'value too long',
        },
      ],
    });

  const shownTables = () =>
    within(screen.getByTestId('transfer-progress-list'))
      .getAllByTestId(/^transfer-table-(?!show-)/)
      .map((row) => row.getAttribute('data-testid'));

  it('finds a table by its name and narrows the list down by what happened', () => {
    draw(<RunView run={run()} />);
    fireEvent.click(screen.getByTestId('transfer-tab-tables'));

    expect(shownTables()).toEqual([
      'transfer-table-customer',
      'transfer-table-customer_address',
      'transfer-table-note',
      'transfer-table-audit',
    ]);
    expect(screen.getByTestId('transfer-tables-filter-all').textContent).toBe(
      'All (4)',
    );
    expect(
      screen.getByTestId('transfer-tables-filter-copied').textContent,
    ).toBe('Copied (2)');
    // Nothing is waiting or running any more: there is no filter for it.
    expect(screen.queryByTestId('transfer-tables-filter-waiting')).toBeNull();

    fireEvent.click(screen.getByTestId('transfer-tables-filter-failed'));
    expect(shownTables()).toEqual(['transfer-table-audit']);

    fireEvent.click(screen.getByTestId('transfer-tables-filter-all'));
    fireEvent.change(screen.getByTestId('transfer-tables-search'), {
      target: { value: 'CUSTOMER' },
    });
    expect(shownTables()).toEqual([
      'transfer-table-customer',
      'transfer-table-customer_address',
    ]);
    expect(screen.getByText('2 of 4 shown')).toBeTruthy();

    fireEvent.change(screen.getByTestId('transfer-tables-search'), {
      target: { value: 'nothing like it' },
    });
    expect(screen.getByText('No table matches.')).toBeTruthy();
  });

  it('shows a table of the list in the diagram', () => {
    draw(<RunView run={run()} />);
    fireEvent.click(screen.getByTestId('transfer-tab-tables'));

    fireEvent.click(screen.getByTestId('transfer-table-show-note'));

    // The diagram is in front again, moved to the row of that table.
    expect(screen.getByTestId('transfer-panel-diagram')).toBeTruthy();
    expect(mockSetCenter).toHaveBeenCalledTimes(1);
    const [, y, options] = mockSetCenter.mock.calls[0];
    // The third row: two boxes of 56 and two gaps of 18 above it, then half a box.
    expect(y).toBe(2 * (56 + 18) + 28);
    // Both columns (640 wide) side by side in a view of 480.
    expect(options.zoom).toBeCloseTo((480 * 0.94) / 640);
  });
});

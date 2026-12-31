import { ExtensionHostRenderer } from '../../../src/extensionHost/renderer/ExtensionHost.renderer';
import {
  dashboardCards,
  navigationItems,
  screens,
} from '../../../src/extensionHost/renderer/contributions.renderer';
import { parseExtensionManifest } from '../../../src/extensionHost/shared/manifest.shared';
import { getCommands } from '../../../src/renderer/components/commandPalette/commands';
import { transferManifest } from '../../../src/extensions/transfer/manifest.shared';
import { transferRenderer } from '../../../src/extensions/transfer/renderer';
import { transferStore } from '../../../src/extensions/transfer/renderer/transferStore';
import { TRANSFER_CHANNELS } from '../../../src/extensions/transfer/shared/transferTypes';

// The screen has heavy imports; here only what the extension adds to
// Studio, and when, is under test.
jest.mock('../../../src/extensions/transfer/renderer/TransferScreen', () => ({
  __esModule: true,
  default: () => null,
}));

const description = (state: 'active' | 'disabled') => {
  const parsed = parseExtensionManifest(transferManifest);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return {
    id: 'rosetta.transfer',
    // Its dependency, the Rosetta CLI extension, is not part of this test.
    manifest: { ...parsed.manifest, extensionDependencies: [] },
    source: 'builtin' as const,
    enabled: state === 'active',
    state,
    locked: false,
  };
};

const ipcRenderer = () => (window as any).electron.ipcRenderer;

/** What the main half answers when it is asked whether transfer is available. */
const answerAvailability = (answer: unknown) =>
  ipcRenderer().invoke.mockImplementation(async (channel: string) =>
    channel === TRANSFER_CHANNELS.availability ? answer : undefined,
  );

/** The listener the extension added for an event of its main half. */
const listenerOf = (channel: string): ((payload?: unknown) => void) => {
  const call = ipcRenderer().on.mock.calls.find(
    ([registered]: [string]) => registered === channel,
  );
  if (!call) throw new Error(`No listener for ${channel}`);
  return call[1];
};

/** Lets the answer of an `invoke` arrive. */
const settle = () =>
  new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });

const transferCommand = () =>
  getCommands().find((command) => command.id === 'transfer.new');

let host: ExtensionHostRenderer;

beforeEach(() => {
  ipcRenderer().invoke.mockReset();
  ipcRenderer().on.mockReset();
  ipcRenderer().on.mockImplementation(() => () => undefined);
  host = new ExtensionHostRenderer();
  host.registerBuiltin(transferManifest, transferRenderer);
});

afterEach(async () => {
  await host.apply([description('disabled')]);
});

describe('Transfer extension, UI half', () => {
  it('shows its sidebar entry, screen, Home card and command when the CLI can transfer', async () => {
    answerAvailability({ available: true, cliVersion: '3.0.0' });

    await host.apply([description('active')]);
    await settle();

    expect(navigationItems.get('transfer')).toMatchObject({
      path: '/app/transfer',
      label: 'Transfer',
      order: 475,
    });
    expect(screens.get('transfer')).toMatchObject({ paths: ['transfer'] });
    expect(dashboardCards.get('transfer')).toMatchObject({
      title: 'Transfer',
      path: '/app/transfer',
    });
    expect(transferCommand()).toMatchObject({
      label: 'Transfer: New transfer',
    });
    expect(transferStore.getState().availability).toEqual({
      available: true,
      cliVersion: '3.0.0',
    });

    await host.apply([description('disabled')]);
    expect(navigationItems.get('transfer')).toBeUndefined();
    expect(screens.get('transfer')).toBeUndefined();
    expect(dashboardCards.get('transfer')).toBeUndefined();
    expect(transferCommand()).toBeUndefined();
  });

  it('shows nothing with a CLI that cannot transfer', async () => {
    answerAvailability({
      available: false,
      reason: 'Transfer needs Rosetta CLI 3.0.0 or later.',
    });

    await host.apply([description('active')]);
    await settle();

    expect(navigationItems.get('transfer')).toBeUndefined();
    expect(screens.get('transfer')).toBeUndefined();
    expect(dashboardCards.get('transfer')).toBeUndefined();
    expect(transferCommand()).toBeUndefined();
  });

  it('shows nothing when its main half cannot be asked', async () => {
    ipcRenderer().invoke.mockRejectedValue(new Error('no handler'));

    await host.apply([description('active')]);
    await settle();

    expect(navigationItems.get('transfer')).toBeUndefined();
  });

  it('appears when a CLI that can transfer is installed, and goes when it is removed', async () => {
    answerAvailability({ available: false, reason: 'not installed' });
    await host.apply([description('active')]);
    await settle();
    expect(navigationItems.get('transfer')).toBeUndefined();

    // Settings > Rosetta CLI installed 3.0.0.
    answerAvailability({ available: true, cliVersion: '3.0.0' });
    listenerOf(TRANSFER_CHANNELS.availabilityChanged)();
    await settle();
    expect(navigationItems.get('transfer')).toBeDefined();
    expect(screens.get('transfer')).toBeDefined();

    // And was downgraded again.
    answerAvailability({ available: false, reason: 'too old' });
    listenerOf(TRANSFER_CHANNELS.availabilityChanged)();
    await settle();
    expect(navigationItems.get('transfer')).toBeUndefined();
    expect(screens.get('transfer')).toBeUndefined();
  });

  it('follows a transfer that runs while the user is on another screen', async () => {
    answerAvailability({ available: true, cliVersion: '3.0.0' });
    await host.apply([description('active')]);
    await settle();

    const run = {
      id: 'abcdef-000001',
      createdAt: 1,
      source: { connectionId: 'pg', name: 'shop', type: 'postgres' },
      target: { connectionId: 'duck', name: 'lake', type: 'duckdb' },
      tables: [],
      options: { safeMode: true, batchSize: 1000 },
      status: 'running',
      step: 'copy',
      progress: [
        { name: 'customer', status: 'counting', rows: 0, total: null },
      ],
    };
    listenerOf(TRANSFER_CHANNELS.runUpdated)({ run });
    listenerOf(TRANSFER_CHANNELS.logAppended)({
      runId: run.id,
      lines: ['Copying 1 tables from source to target.'],
    });

    expect(transferStore.getState().runs).toEqual([run]);
    expect(transferStore.getState().logs[run.id]).toEqual([
      'Copying 1 tables from source to target.',
    ]);

    // Switched off: nothing of it is kept.
    await host.apply([description('disabled')]);
    expect(transferStore.getState().runs).toEqual([]);
  });
});

import { ExtensionHostRenderer } from '../../../src/extensionHost/renderer/ExtensionHost.renderer';
import {
  consoleCommands,
  projectMenuItems,
  settingsPages,
  slotRegistry,
  statusBarItems,
} from '../../../src/extensionHost/renderer/contributions.renderer';
import { parseExtensionManifest } from '../../../src/extensionHost/shared/manifest.shared';
import { STUDIO_SLOTS } from '../../../src/extensionApi/renderer';
import { rosettaCliManifest } from '../../../src/extensions/rosetta-cli/manifest.shared';
import { rosettaCliRenderer } from '../../../src/extensions/rosetta-cli/renderer';
import { layerStore } from '../../../src/extensions/rosetta-cli/renderer/layers/layerStore';

// The dialogs and the settings page have heavy imports; here only what the
// extension adds to Studio, and takes back, is under test.
jest.mock(
  '../../../src/extensions/rosetta-cli/renderer/layers/RosettaLayerOverlays',
  () => ({ RosettaLayerOverlays: () => null }),
);
jest.mock(
  '../../../src/extensions/rosetta-cli/renderer/RosettaSettingsPage',
  () => ({ RosettaSettingsPage: () => null }),
);
jest.mock(
  '../../../src/extensions/rosetta-cli/renderer/RosettaStatusBarItem',
  () => ({
    rosettaStatusBarItem: { id: 'rosetta', order: 400, Component: () => null },
  }),
);
const toastInfo = jest.fn();
jest.mock('react-toastify', () => ({
  toast: { info: (message: string) => toastInfo(message) },
}));

const description = (state: 'active' | 'disabled') => {
  const parsed = parseExtensionManifest(rosettaCliManifest);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return {
    id: 'rosetta.rosetta-cli',
    // Its dependency, the dbt extension, is not part of this test.
    manifest: { ...parsed.manifest, extensionDependencies: [] },
    source: 'builtin' as const,
    enabled: state === 'active',
    state,
    locked: true,
  };
};

describe('Rosetta CLI extension, UI half', () => {
  it('adds the layers to the project run menu, its dialogs, settings page and status entry, and takes them back', async () => {
    const host = new ExtensionHostRenderer();
    host.registerBuiltin(rosettaCliManifest, rosettaCliRenderer);

    await host.apply([description('active')]);

    expect(settingsPages.get('rosetta')).toMatchObject({
      label: 'Rosetta CLI',
      category: 'Plugins',
      order: 300,
    });
    expect(statusBarItems.get('rosetta')).toMatchObject({ order: 400 });
    expect(
      slotRegistry(STUDIO_SLOTS.projectOverlays)
        .list()
        .map((contribution) => contribution.id),
    ).toEqual(['rosetta-cli.layer-dialogs']);

    // `rosetta ...` typed into the CONSOLE panel: the installed CLI, in the
    // project's rosetta folder. Listed before dbt.
    expect(consoleCommands.get('rosetta')).toMatchObject({ order: 100 });
    expect(
      consoleCommands.get('rosetta')?.resolve('rosetta extract -s shop', {
        project: { path: '/projects/shop' } as any,
        settings: { rosettaPath: '/bin/rosetta' } as any,
      }),
    ).toBe('cd "/projects/shop/rosetta" && "/bin/rosetta" extract -s shop');

    // Before the dbt commands (order below 0), local only, and offered in
    // the command palette under the ids and labels they always had.
    expect(
      projectMenuItems
        .list()
        .map((item) => [item.name, item.order, item.localOnly, item.command]),
    ).toEqual([
      [
        'Raw Layer',
        -300,
        true,
        { id: 'rosetta.layer.raw-layer', label: 'Rosetta: Generate Raw Layer' },
      ],
      [
        'Staging Layer',
        -200,
        true,
        {
          id: 'rosetta.layer.staging-layer',
          label: 'Rosetta: Generate Staging Layer',
        },
      ],
      [
        'Incremental/Enhanced Layer',
        -100,
        true,
        {
          id: 'rosetta.layer.incremental-enhanced-layer',
          label: 'Rosetta: Generate Incremental/Enhanced Layer',
        },
      ],
    ]);

    const [rawLayer] = projectMenuItems.list();
    const project = { id: 'p1', path: '/projects/shop' } as any;

    // Without the CLI the entry says so and opens nothing.
    rawLayer.onSelect({ project, settings: { rosettaPath: '' } as any });
    expect(toastInfo).toHaveBeenCalledWith(
      'Please configure RosettaDB path in settings',
    );
    expect(layerStore.getState().openLayer).toBeNull();

    rawLayer.onSelect({
      project,
      settings: { rosettaPath: '/bin/rosetta' } as any,
    });
    expect(layerStore.getState().openLayer).toBe('raw');

    await host.apply([description('disabled')]);
    expect(projectMenuItems.list()).toEqual([]);
    expect(consoleCommands.get('rosetta')).toBeUndefined();
    expect(settingsPages.get('rosetta')).toBeUndefined();
    expect(statusBarItems.get('rosetta')).toBeUndefined();
    expect(slotRegistry(STUDIO_SLOTS.projectOverlays).list()).toEqual([]);
    // Nothing stays open.
    expect(layerStore.getState().openLayer).toBeNull();
  });
});

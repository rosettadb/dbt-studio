import { ExtensionHostRenderer } from '../../../../src/extensionHost/renderer/ExtensionHost.renderer';
import {
  schemaViewRegistry,
  slotRegistry,
} from '../../../../src/extensionHost/renderer/contributions.renderer';
import { parseExtensionManifest } from '../../../../src/extensionHost/shared/manifest.shared';
import {
  STUDIO_SLOTS,
  STUDIO_WORKSPACES,
} from '../../../../src/extensionApi/renderer';
import { erDiagramManifest } from '../../../../src/extensions/er-diagram/manifest.shared';
import { erDiagramRenderer } from '../../../../src/extensions/er-diagram/renderer';
import { erDiagramSchemaView } from '../../../../src/extensions/er-diagram/renderer/ErDiagramSchemaView';
import { DataLakeInstanceErDiagram } from '../../../../src/extensions/er-diagram/renderer/DataLakeInstanceErDiagram';
import { TableErDiagramTab } from '../../../../src/extensions/er-diagram/renderer/TableErDiagramTab';

const description = (state: 'active' | 'disabled') => {
  const parsed = parseExtensionManifest(erDiagramManifest);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return {
    id: 'rosetta.er-diagram',
    manifest: parsed.manifest,
    source: 'builtin' as const,
    enabled: state === 'active',
    state,
  };
};

const contributed = () => ({
  schemaViews: schemaViewRegistry(STUDIO_WORKSPACES.sql).list(),
  instanceTab: slotRegistry(STUDIO_SLOTS.dataLakeInstanceErDiagram)
    .list()
    .map((contribution) => contribution.Component),
  tableTab: slotRegistry(STUDIO_SLOTS.dataLakeTableErDiagram)
    .list()
    .map((contribution) => contribution.Component),
});

describe('ER Diagram extension', () => {
  it('has a valid manifest with a UI half only', () => {
    const parsed = parseExtensionManifest(erDiagramManifest);
    expect(parsed).toMatchObject({ ok: true });
    expect(erDiagramManifest).not.toHaveProperty('main');
  });

  it('adds every ER diagram when on and takes them all away when off', async () => {
    const host = new ExtensionHostRenderer();
    host.registerBuiltin(erDiagramManifest, erDiagramRenderer);

    await host.apply([description('active')]);
    expect(contributed()).toEqual({
      schemaViews: [erDiagramSchemaView],
      instanceTab: [DataLakeInstanceErDiagram],
      tableTab: [TableErDiagramTab],
    });

    await host.apply([description('disabled')]);
    expect(contributed()).toEqual({
      schemaViews: [],
      instanceTab: [],
      tableTab: [],
    });
  });
});

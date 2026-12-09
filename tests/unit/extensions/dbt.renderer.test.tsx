import { ExtensionHostRenderer } from '../../../src/extensionHost/renderer/ExtensionHost.renderer';
import {
  consoleCommands,
  projectMenuGroups,
  settingsPages,
  setupItems,
  slotRegistry,
  statusBarItems,
} from '../../../src/extensionHost/renderer/contributions.renderer';
import { STUDIO_SLOTS } from '../../../src/extensionApi/renderer';
import { parseExtensionManifest } from '../../../src/extensionHost/shared/manifest.shared';
import { dbtManifest } from '../../../src/extensions/dbt/manifest.shared';
import { dbtRenderer } from '../../../src/extensions/dbt/renderer';
import type { DbtRendererExports } from '../../../src/extensionApi/dbt';
import { listTerminalPanels } from '../../../src/renderer/components/terminal/panels/registry';
import {
  registerFallbackFileView,
  resolveFileView,
} from '../../../src/renderer/components/fileViews/registry';
import {
  pythonCodeSnippets,
  pythonItemsAt,
} from '../../../src/renderer/lib/monaco/completions/pythonContributors';
import { listProjectTypes } from '../../../src/shared/projectTypes';

// Studio's plain editor, which takes what no other view does.
registerFallbackFileView({
  id: 'plain',
  matches: () => true,
  Component: () => null,
});

// The extension under test adds the dbt project type itself.
(global as any).removeDbtProjectType();

// The screens themselves have their own tests; here only what the extension
// adds to Studio, and takes back, is under test.
jest.mock('../../../src/extensions/dbt/renderer/lineage/LineagePanel', () => ({
  lineagePanel: {
    id: 'lineage',
    label: 'LINEAGE',
    useState: () => ({ visible: false }),
    Component: () => null,
  },
}));
jest.mock(
  '../../../src/extensions/dbt/renderer/settings/DbtSettingsPage',
  () => ({ DbtSettingsPage: () => null }),
);
jest.mock('../../../src/extensions/dbt/renderer/setup/dbtSetupItem', () => ({
  dbtSetupItem: {
    id: 'dbt',
    order: 100,
    initialState: {},
    choices: [],
    install: () => null,
  },
}));
jest.mock('../../../src/extensions/dbt/renderer/run/DbtSqlFileView', () => {
  // The real rule: .sql files, in projects with dbt.
  const { projectTypeOf } = jest.requireActual(
    '../../../src/shared/projectTypes',
  );
  return {
    dbtSqlFileView: {
      id: 'dbt-sql',
      priority: 10,
      matches: (tab: { path: string }, context: { project: any }) =>
        tab.path.endsWith('.sql') &&
        projectTypeOf(context.project).capabilities.dbt,
      Component: () => null,
    },
  };
});
jest.mock(
  '../../../src/extensions/dbt/renderer/runHistory/RunHistoryPanel',
  () => ({
    runHistoryPanel: {
      id: 'runHistory',
      label: 'RUN HISTORY',
      useState: () => ({ visible: false }),
      Component: () => null,
    },
  }),
);
jest.mock(
  '../../../src/extensions/dbt/renderer/run/plainSqlResults/PlainSqlResultsPanel',
  () => ({
    plainSqlResultsPanel: {
      id: 'dbt.plainSqlResults',
      label: 'SQL RESULTS',
      useState: () => ({ visible: false }),
      Component: () => null,
    },
  }),
);
jest.mock(
  '../../../src/extensions/dbt/renderer/data/ProjectDataSection',
  () => ({
    projectDataSection: {
      id: 'dbt.project-data-section',
      order: 100,
      Component: () => null,
    },
  }),
);
jest.mock('../../../src/extensions/dbt/renderer/dbtProjectTypeUi', () => ({
  dbtProjectTypeUi: { Icon: () => null },
}));
jest.mock(
  '../../../src/extensions/dbt/renderer/run/ProjectDbtRunOptions',
  () => ({
    dbtRunGroup: { id: 'dbt.commands', order: 0, Component: () => null },
  }),
);
jest.mock('../../../src/extensions/dbt/renderer/DbtStatusBarItem', () => ({
  dbtStatusBarItem: { id: 'dbt', order: 100, Component: () => null },
}));
// eslint-disable-next-line @typescript-eslint/no-unused-vars
const listModels = jest.fn(async (_projectId?: string) => ({
  models: [
    { name: 'stg_orders', packageName: 'shop', description: 'Orders' },
    { name: 'customers', packageName: 'shop' },
  ],
}));
jest.mock(
  '../../../src/extensions/dbt/renderer/languageIntelligence/languageIntelligence.service',
  () => ({
    listModels: (projectId?: string) => listModels(projectId),
    listSources: jest.fn(async () => ({ sources: [] })),
  }),
);
jest.mock('../../../src/renderer/controllers', () => ({
  useGetSettings: () => ({
    data: { dbtPath: '/venv/bin/dbt', dbtVersion: '1.10.4' },
  }),
}));

const description = (state: 'active' | 'disabled') => {
  const parsed = parseExtensionManifest(dbtManifest);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return {
    id: 'rosetta.dbt',
    manifest: parsed.manifest,
    source: 'builtin' as const,
    enabled: state === 'active',
    state,
    locked: true,
  };
};

const range = {
  startLineNumber: 1,
  endLineNumber: 1,
  startColumn: 1,
  endColumn: 1,
};

describe('dbt extension, UI half', () => {
  it('adds its settings page, setup questions, status entry, Lineage panel and autocomplete, and takes them back', async () => {
    const host = new ExtensionHostRenderer();
    host.registerBuiltin(dbtManifest, dbtRenderer);

    await host.apply([description('active')]);

    // dbt projects, first in the New Project wizard, and the dbt commands
    // in the dropdown of the project's Run button.
    expect(listProjectTypes().map((type) => type.id)).toEqual([
      'dbt',
      'analytics',
    ]);
    expect(projectMenuGroups.get('dbt.commands')).toBeDefined();

    // Where it always was: Settings → dbt™ Core, first of the Plugins.
    expect(settingsPages.get('dbt')).toMatchObject({
      label: 'dbt™ Core',
      category: 'Plugins',
      order: 100,
    });
    expect(setupItems.get('dbt')).toMatchObject({ order: 100 });
    expect(statusBarItems.get('dbt')).toMatchObject({ order: 100 });
    expect(
      listTerminalPanels().find((panel) => panel.id === 'lineage'),
    ).toMatchObject({ order: 300 });

    expect(
      listTerminalPanels().find((panel) => panel.id === 'runHistory'),
    ).toMatchObject({ order: 600 });

    // Plain .sql files: the Data section under the file tree, and their
    // results in a tab right after Studio's Query Results (500).
    expect(
      slotRegistry(STUDIO_SLOTS.projectExplorerFooter).get(
        'dbt.project-data-section',
      ),
    ).toMatchObject({ order: 100 });
    expect(
      listTerminalPanels().find((panel) => panel.id === 'dbt.plainSqlResults'),
    ).toMatchObject({ order: 550 });

    // A .sql file is dbt SQL in a dbt project, and nowhere else: there it
    // goes to whichever view handles it, ending at the plain editor.
    const sqlTab = { path: '/projects/shop/models/orders.sql' } as any;
    const dbtProject = { project: { type: 'dbt' } as any };
    expect(resolveFileView(sqlTab, dbtProject).id).toBe('dbt-sql');
    // A project saved before project types existed is a dbt project.
    expect(resolveFileView(sqlTab, { project: {} as any }).id).toBe('dbt-sql');
    expect(
      resolveFileView(sqlTab, { project: { type: 'analytics' } as any }).id,
    ).toBe('plain');
    expect(
      resolveFileView({ path: '/projects/shop/README.md' } as any, dbtProject)
        .id,
    ).toBe('plain');

    // `dbt ...` typed into the CONSOLE panel: the installed dbt, in the
    // project folder.
    expect(
      consoleCommands.get('dbt')?.resolve('dbt run --select orders', {
        project: { path: '/projects/shop' } as any,
        settings: { dbtPath: '/venv/bin/dbt' } as any,
      }),
    ).toBe('cd "/projects/shop" && "/venv/bin/dbt" run --select orders');

    // dbt in the Python autocomplete: model names inside dbt.ref(.
    await expect(
      pythonItemsAt({ lineUpToCursor: "df = dbt.ref('stg", range }),
    ).resolves.toMatchObject([{ label: 'stg_orders', detail: 'shop' }]);
    await expect(
      pythonItemsAt({ lineUpToCursor: 'df = ', range }),
    ).resolves.toBeNull();
    expect(pythonCodeSnippets(range).map((item) => item.label)).toContain(
      'dbt.ref',
    );

    // What other extensions ask it.
    const dbt = host.getExports<DbtRendererExports>('rosetta.dbt');
    expect(dbt?.apiVersion).toBe(1);
    expect(dbt?.useRuntime()).toEqual({
      installed: true,
      engine: 'v1',
      version: '1.10.4',
      executablePath: '/venv/bin/dbt',
    });

    await host.apply([description('disabled')]);
    expect(listProjectTypes().map((type) => type.id)).toEqual(['analytics']);
    expect(projectMenuGroups.get('dbt.commands')).toBeUndefined();
    expect(resolveFileView(sqlTab, dbtProject).id).toBe('plain');
    expect(
      listTerminalPanels().find((panel) => panel.id === 'runHistory'),
    ).toBeUndefined();
    expect(
      slotRegistry(STUDIO_SLOTS.projectExplorerFooter).get(
        'dbt.project-data-section',
      ),
    ).toBeUndefined();
    expect(
      listTerminalPanels().find((panel) => panel.id === 'dbt.plainSqlResults'),
    ).toBeUndefined();
    expect(consoleCommands.get('dbt')).toBeUndefined();
    expect(settingsPages.get('dbt')).toBeUndefined();
    expect(setupItems.get('dbt')).toBeUndefined();
    expect(statusBarItems.get('dbt')).toBeUndefined();
    expect(
      listTerminalPanels().find((panel) => panel.id === 'lineage'),
    ).toBeUndefined();
    await expect(
      pythonItemsAt({ lineUpToCursor: "df = dbt.ref('stg", range }),
    ).resolves.toBeNull();
    expect(pythonCodeSnippets(range)).toEqual([]);
    expect(host.getExports('rosetta.dbt')).toBeUndefined();
  });
});

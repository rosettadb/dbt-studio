import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { app, ipcMain } from 'electron';
import { ExtensionHostMain } from '../../../src/extensionHost/main/ExtensionHost.main';
import { ExtensionHostRenderer } from '../../../src/extensionHost/renderer/ExtensionHost.renderer';
import { fileTreeIcons } from '../../../src/extensionHost/renderer/contributions.renderer';
import { parseExtensionManifest } from '../../../src/extensionHost/shared/manifest.shared';
import { dbtChartsManifest } from '../../../src/extensions/dbt-charts/manifest.shared';
import { dbtChartsMain } from '../../../src/extensions/dbt-charts/main';
import { dbtChartsRenderer } from '../../../src/extensions/dbt-charts/renderer';
import {
  projectToolsetsFor,
  projectToolsetToolNames,
} from '../../../src/main/services/ai/agents/projectToolsets';
import { chatToolWidgets } from '../../../src/renderer/components/chat/contributions/registry';
import { listFileViews } from '../../../src/renderer/components/fileViews/registry';
import { listTerminalPanels } from '../../../src/renderer/components/terminal/panels/registry';

// Studio's side of the API and the pieces with heavy imports, stubbed: only
// what the extension adds to Studio is under test.
jest.mock('react-markdown', () => ({ __esModule: true, default: () => null }));
jest.mock('remark-gfm', () => () => undefined);
jest.mock('rehype-highlight', () => () => undefined);
jest.mock('../../../src/main/utils/installTask', () => ({
  downloadForInstall: jest.fn(),
  runInstallTask: jest.fn(),
}));
jest.mock('../../../src/extensions/dbt-charts/main/dbtCharts.service', () => ({
  DbtChartsService: { getStatus: jest.fn(async () => ({ installed: false })) },
}));
jest.mock('../../../src/extensions/dbt-charts/main/charts.tools', () => ({
  buildProjectChartsContext: jest.fn(async () => {
    throw new Error('dct is broken');
  }),
  createStudioChartsTools: jest.fn(() => ({})),
}));
jest.mock('../../../src/extensions/dbt-charts/main/dbtChartsServer', () => ({
  installServerQuitHook: jest.fn(),
  stopServer: jest.fn(async () => undefined),
  getRunningServerOrigin: jest.fn(),
}));
jest.mock('../../../src/extensions/dbt-charts/main/dbtChartsWebview', () => ({
  installDbtChartsWebviewGuard: jest.fn(),
}));
jest.mock('../../../src/extensions/dbt-charts/renderer/ChartsFileView', () => ({
  chartsFileView: {
    id: 'dbt-charts',
    priority: 100,
    matches: () => true,
    Component: () => null,
  },
}));
jest.mock(
  '../../../src/extensions/dbt-charts/renderer/chartsChatWidget',
  () => ({
    chartsChatWidget: {
      id: 'dbt-charts.board-card',
      tools: ['studio_charts_validate', 'studio_charts_refresh_preview'],
      Component: () => null,
    },
  }),
);
jest.mock(
  '../../../src/extensions/dbt-charts/renderer/ChartsServerPanel',
  () => ({
    chartsServerPanel: {
      id: 'dbt-charts-server',
      label: 'CHARTS SERVER',
      useState: () => ({ visible: false }),
      Component: () => null,
    },
  }),
);

const { stopServer } = jest.requireMock(
  '../../../src/extensions/dbt-charts/main/dbtChartsServer',
) as { stopServer: jest.Mock };

const dbtManifest = {
  name: 'dbt',
  publisher: 'rosetta',
  version: '1.0.0',
  engines: { rosettaStudio: '*' },
  main: 'main/index',
};

const description = (state: 'active' | 'disabled') => {
  const parsed = parseExtensionManifest(dbtChartsManifest);
  if (!parsed.ok) throw new Error(parsed.errors.join('; '));
  return {
    id: 'rosetta.dbt-charts',
    // Its dependency is not part of this test.
    manifest: { ...parsed.manifest, extensionDependencies: [] },
    source: 'builtin' as const,
    enabled: state === 'active',
    state,
  };
};

let userData: string;

describe('dbt Charts extension', () => {
  beforeEach(() => {
    // Where the host remembers what was switched off.
    userData = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-charts-'));
    (app.getPath as jest.Mock).mockReturnValue(userData);
    (ipcMain.handle as jest.Mock).mockClear();
    stopServer.mockClear();
  });

  afterEach(() => {
    fs.removeSync(userData);
  });

  describe('main half', () => {
    it('needs the dbt extension', async () => {
      const host = new ExtensionHostMain({ studioVersion: '1.8.0' });
      host.registerBuiltin(dbtChartsManifest, dbtChartsMain);
      await host.start();

      expect(host.list()).toMatchObject([
        { id: 'rosetta.dbt-charts', state: 'blocked' },
      ]);
      await host.deactivateAll();
    });

    it('answers the board channels and gives dbt projects the chart tools', async () => {
      const host = new ExtensionHostMain({ studioVersion: '1.8.0' });
      host.registerBuiltin(dbtManifest, { activate: jest.fn() });
      host.registerBuiltin(dbtChartsManifest, dbtChartsMain);
      await host.start();

      expect(host.list()).toMatchObject([
        { id: 'rosetta.dbt', state: 'active' },
        { id: 'rosetta.dbt-charts', state: 'active' },
      ]);
      expect(
        (ipcMain.handle as jest.Mock).mock.calls.map(([channel]) => channel),
      ).toEqual([
        'dbt-charts:getStatus',
        'dbt-charts:install',
        'dbt-charts:getProjectState',
        'dbt-charts:ensureServer',
        'dbt-charts:stopServer',
        'dbt-charts:restartServer',
        'dbt-charts:getServerLog',
        'dbt-charts:clearServerLog',
        'dbt-charts:getServerStatus',
        'dbt-charts:validate',
        'dbt-charts:runParse',
      ]);

      expect(projectToolsetToolNames()).toEqual([
        'studio_charts_validate',
        'studio_charts_refresh_preview',
      ]);
      expect(projectToolsetsFor('dbt').map((toolset) => toolset.id)).toEqual([
        'dbt-charts',
      ]);
      // Not for a project without dbt, nor for one of unknown type.
      expect(projectToolsetsFor('analytics')).toEqual([]);
      expect(projectToolsetsFor(undefined)).toEqual([]);

      // A failing context leaves the agent without the charts facts.
      jest.spyOn(console, 'warn').mockImplementation(() => undefined);
      await expect(
        projectToolsetsFor('dbt')[0].context?.build('/projects/shop', {
          hasDbt: true,
        }),
      ).resolves.toBeUndefined();
      jest.restoreAllMocks();

      // Switching it off stops the board server and takes the tools back.
      await host.setEnabled('rosetta.dbt-charts', false);
      expect(stopServer).toHaveBeenCalledTimes(1);
      expect(projectToolsetToolNames()).toEqual([]);
      await host.deactivateAll();
    });
  });

  describe('UI half', () => {
    it('adds the board view, the server panel and the board icon, and takes them back', async () => {
      const host = new ExtensionHostRenderer();
      host.registerBuiltin(dbtChartsManifest, dbtChartsRenderer);

      await host.apply([description('active')]);

      expect(
        listFileViews().find((view) => view.id === 'dbt-charts'),
      ).toMatchObject({ priority: 100 });
      expect(
        listTerminalPanels().find((panel) => panel.id === 'dbt-charts-server'),
      ).toMatchObject({ order: 900 });
      // The card of a board in the full-window chat
      expect(chatToolWidgets.list().map((widget) => widget.id)).toContain(
        'dbt-charts.board-card',
      );

      const [icon] = fileTreeIcons.list();
      const row = (relativePath: string, isFolder = false) => ({
        path: `/projects/shop/${relativePath}`,
        name: relativePath.split('/').pop() ?? '',
        isFolder,
        projectPath: '/projects/shop',
      });
      expect(icon.when(row('charts/sales.yml'))).toBe(true);
      // Partials, folders and files outside the project-root charts/ keep
      // their own icon.
      expect(icon.when(row('charts/_shared.yml'))).toBe(false);
      expect(icon.when(row('charts', true))).toBe(false);
      expect(icon.when(row('models/charts/sales.yml'))).toBe(false);
      expect(icon.when(row('models/orders.sql'))).toBe(false);

      await host.apply([description('disabled')]);
      expect(
        listFileViews().find((view) => view.id === 'dbt-charts'),
      ).toBeUndefined();
      expect(
        listTerminalPanels().find((panel) => panel.id === 'dbt-charts-server'),
      ).toBeUndefined();
      expect(fileTreeIcons.list()).toEqual([]);
      expect(chatToolWidgets.list().map((widget) => widget.id)).not.toContain(
        'dbt-charts.board-card',
      );
    });
  });
});

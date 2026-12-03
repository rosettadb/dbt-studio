import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { app, ipcMain } from 'electron';
import { ExtensionHostMain } from '../../../src/extensionHost/main/ExtensionHost.main';
import { dbtManifest } from '../../../src/extensions/dbt/manifest.shared';
import { dbtMain } from '../../../src/extensions/dbt/main';
import LineageService from '../../../src/extensions/dbt/main/lineage.service';
import SelectedFileContextProvider from '../../../src/main/services/selectedFileContextProvider.service';
import {
  getProjectAgentProfile,
  listProjectAgentProfileTools,
} from '../../../src/main/services/ai/agents/projectAgentProfiles';
import type { DbtMainExports } from '../../../src/extensionApi/dbt';
import {
  getProjectTypeMain,
  listProjectTypeMains,
} from '../../../src/main/services/projectTypeMains';
import { isProjectType, projectTypeOf } from '../../../src/shared/projectTypes';
import { listProjectParticipants } from '../../../src/extensions/dbt/main/project/projectParticipants';
import { collectDbtRuntimeEvidence } from '../../../src/main/services/ai/secondBrain/dbtRuntimeEvidence';

// The extension under test adds the dbt project type itself.
(global as any).removeDbtProjectType();

// Studio's side of the API, stubbed: only the extension is under test.
jest.mock('../../../src/main/services', () => ({
  SettingsService: {},
  TaskManagerService: {},
  ProjectsService: {
    loadProjects: jest.fn(async () => []),
    getProject: jest.fn(),
  },
}));
// The same projects, asked for without Studio's other services.
jest.mock('../../../src/main/services/projects.service', () => ({
  __esModule: true,
  default: jest.requireMock('../../../src/main/services').ProjectsService,
}));
// The built-in databases are not needed to read a project's own files.
jest.mock('../../../src/connections/registry.main', () => ({}));
jest.mock('../../../src/main/services/sqlParser.service', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../../src/main/services/settings.service', () => ({
  __esModule: true,
  default: {
    loadSettings: jest.fn(async () => ({
      dbtPath: '/venv/bin/dbt',
      dbtVersion: '2.0.1',
    })),
  },
}));
// The agent's dbt tools are built from the AI SDK and Studio's agent
// runtime; here only that the extension gives them to Studio matters.
jest.mock('../../../src/extensions/dbt/main/agent/dbt.tools', () => ({
  createDbtTools: jest.fn((projectPath: string) => ({
    readDbtModel: { description: `read models of ${projectPath}` },
  })),
  dbtTools: {},
}));
// The runtime service runs pip and dbt; here only that its channels are
// answered and its facts handed on matters.
jest.mock(
  '../../../src/extensions/dbt/main/runtime/dbtCoreVersion.service',
  () => ({
    DbtCoreVersionService: {
      getInstalledDbtCore: jest.fn(async () => ({
        version: '2.0.1',
        isDbtCorePackage: true,
        isExecutableVerified: true,
      })),
      listDbtCoreVersions: jest.fn(async () => ({ versions: [] })),
      getInstalledPackages: jest.fn(async () => ({
        packages: { 'dbt-oss': '2.0.1' },
      })),
      getAdapterCapability: jest.fn(async (adapter: string) => ({
        adapter,
        displayName: 'PostgreSQL',
        status: 'unsupported',
        driver: 'unknown',
        requiresNetworkOnFirstUse: false,
        canExecute: false,
        source: 'connection',
        notes: 'Switch to dbt Core v1 for this project.',
      })),
    },
  }),
);
jest.mock('../../../src/main/utils/installTask', () => ({
  downloadForInstall: jest.fn(),
  runInstallTask: jest.fn(),
  INSTALL_TIMEOUT_MS: 1,
}));
// What a dbt project does calls Studio's project and connection services.
jest.mock('../../../src/extensions/dbt/main/dbtProjectTypeMain', () => ({
  dbtProjectTypeMain: {
    scaffold: jest.fn(),
    onConnectionChanged: jest.fn(),
    readConnectionFiles: jest.fn(async () => ({})),
    detectRoot: jest.fn(async (folder: string) => `${folder}/dbt`),
  },
}));
jest.mock('../../../src/extensions/dbt/main/agent/cli.tools', () => ({
  createStudioCliTools: jest.fn(() => ({})),
}));

const { ProjectsService } = jest.requireMock('../../../src/main/services') as {
  ProjectsService: { loadProjects: jest.Mock; getProject: jest.Mock };
};

let projectPath: string;
const startedHosts: ExtensionHostMain[] = [];

const startHost = async () => {
  const host = new ExtensionHostMain({ studioVersion: '1.8.0' });
  host.registerBuiltin(dbtManifest, dbtMain, { locked: true });
  await host.start();
  startedHosts.push(host);
  return host;
};

const write = (relativePath: string, content: string): string => {
  const filePath = path.join(projectPath, relativePath);
  fs.ensureDirSync(path.dirname(filePath));
  fs.writeFileSync(filePath, content);
  return filePath;
};

beforeEach(() => {
  projectPath = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-dbt-'));
  (app.getPath as jest.Mock).mockReturnValue(projectPath);
  (ipcMain.handle as jest.Mock).mockClear();
  (ipcMain.removeHandler as jest.Mock).mockClear();
  ProjectsService.loadProjects.mockResolvedValue([]);
});

afterEach(async () => {
  await Promise.all(startedHosts.splice(0).map((host) => host.deactivateAll()));
  jest.restoreAllMocks();
  fs.removeSync(projectPath);
});

describe('dbt extension, main half', () => {
  it('answers the lineage and dbt autocomplete channels Studio always had', async () => {
    const host = await startHost();

    expect(host.list()).toMatchObject([
      { id: 'rosetta.dbt', state: 'active', locked: true },
    ]);
    expect(
      (ipcMain.handle as jest.Mock).mock.calls.map(([channel]) => channel),
    ).toEqual([
      'project:extractProfileEnvVars',
      'lineage:getUpstream',
      'lineage:getDownstream',
      'lineage:getFullLineage',
      'lineage:getModelMetadata',
      'lineage:getCurrentModelId',
      'lineage:getColumnLineage',
      'language-intel:manifest:version',
      'language-intel:models:list',
      'language-intel:sources:list',
      'language-intel:macros:list',
      'language-intel:docs:list',
      'language-intel:variables:list',
      'language-intel:env-vars:list',
      'settings:getDbtPath',
      'dbt:adapters:declared',
      'dbt:versions:list',
      'dbt:installed:get',
      'dbt:versionChange:plan',
      'dbt:versionChange:install',
      'dbt:compatibility:check',
      'dbt:adapters:active',
      'dbt:adapters:check',
      'dbt:packages:installed',
      'dbt:package:installLatest',
      'dbt:package:uninstall',
      'dbt:packageVersions:list',
      'dbt:packageVersion:install',
    ]);
  });

  it('adds dbt projects as a project type, and takes them back', async () => {
    const host = await startHost();

    expect(isProjectType('dbt')).toBe(true);
    expect(projectTypeOf({ type: 'dbt' })).toMatchObject({
      id: 'dbt',
      title: 'dbt Project',
      capabilities: { dbt: true, lineage: true, runHistory: true },
    });
    // A project saved before project types existed is a dbt project.
    expect(projectTypeOf({}).id).toBe('dbt');
    expect(listProjectTypeMains()).toContain('dbt');
    await expect(getProjectTypeMain('dbt')?.detectRoot('/repo')).resolves.toBe(
      '/repo/dbt',
    );

    // Without the extension a dbt project opens as a plain folder of files.
    await host.deactivateAll();
    expect(isProjectType('dbt')).toBe(false);
    expect(getProjectTypeMain('dbt')).toBeUndefined();
    expect(projectTypeOf({ type: 'dbt' })).toMatchObject({
      id: 'analytics',
      capabilities: { dbt: false, lineage: false },
    });
  });

  it("tells the assistant's memory which dbt is installed, while it runs", async () => {
    const host = await startHost();
    await expect(collectDbtRuntimeEvidence()).resolves.toMatchObject({
      version: '2.0.1',
      isExecutableVerified: true,
    });

    await host.deactivateAll();
    await expect(collectDbtRuntimeEvidence()).resolves.toEqual({
      version: null,
      isDbtCorePackage: false,
      isExecutableVerified: false,
    });
  });

  it('gives the project agent its dbt tools and instructions in dbt projects, and takes them back', async () => {
    const host = await startHost();

    const profile = getProjectAgentProfile('dbt');
    expect(profile).toBeDefined();
    expect(listProjectAgentProfileTools().map((info) => info.name)).toEqual([
      'readDbtModel',
      'writeDbtModel',
      'runDbtCommand',
      'listDbtModels',
      'getDbtLogs',
    ]);
    expect(profile?.readOnlyToolNames).toEqual([
      'readDbtModel',
      'listDbtModels',
      'getDbtLogs',
    ]);
    expect(profile?.toolAliases).toEqual({
      runDbtCommand: 'studio_cli_run_dbt',
    });
    // No profile for a project without dbt.
    expect(getProjectAgentProfile('analytics')).toBeUndefined();

    await host.deactivateAll();
    expect(getProjectAgentProfile('dbt')).toBeUndefined();
    expect(listProjectAgentProfileTools()).toEqual([]);
  });

  it('tells other extensions which dbt is installed and gives them the dbt tools of a project', async () => {
    const host = await startHost();
    const dbt = host.getExports<DbtMainExports>('rosetta.dbt');

    expect(dbt?.apiVersion).toBe(1);
    await expect(dbt?.getRuntime()).resolves.toEqual({
      installed: true,
      engine: 'v2',
      version: '2.0.1',
      executablePath: '/venv/bin/dbt',
    });
    await expect(dbt?.getInstalledPackages()).resolves.toEqual({
      'dbt-oss': '2.0.1',
    });
    // Only what the contract names is handed out.
    await expect(dbt?.getAdapterSupport('postgres')).resolves.toEqual({
      adapter: 'postgres',
      displayName: 'PostgreSQL',
      status: 'unsupported',
      canExecute: false,
      notes: 'Switch to dbt Core v1 for this project.',
    });
    expect(dbt?.createAgentTools('/projects/shop')).toEqual({
      readDbtModel: { description: 'read models of /projects/shop' },
    });

    // Nothing to ask while the extension is not running.
    await host.deactivateAll();
    expect(host.getExports('rosetta.dbt')).toBeUndefined();
  });

  describe("the variables a project's profiles.yml reads", () => {
    const profiles = [
      'shop:',
      '  outputs:',
      '    dev:',
      '      user: "{{ env_var(\'db-username-shop\') }}"',
      '      password: "{{ env_var(\'db-password-shop\') }}"',
      '      port: "{{ env_var(\'db-port-shop\') | int }}"',
      '      host: "{{ env_var(\'db-username-shop\') }}"',
      '',
    ].join('\n');
    const names = [
      { name: 'db-password-shop' },
      { name: 'db-port-shop' },
      { name: 'db-username-shop' },
    ];

    it('answers the channel the run dialogs always used', async () => {
      write('profiles.yml', profiles);
      ProjectsService.getProject.mockResolvedValue({
        id: 'p1',
        path: projectPath,
      });
      await startHost();
      const handler = (ipcMain.handle as jest.Mock).mock.calls.find(
        ([channel]) => channel === 'project:extractProfileEnvVars',
      )?.[1];

      await expect(handler({}, { projectId: 'p1' })).resolves.toEqual(names);
      expect(ProjectsService.getProject).toHaveBeenCalledWith('p1');

      ProjectsService.getProject.mockResolvedValue(undefined);
      await expect(handler({}, { projectId: 'gone' })).rejects.toThrow(
        'Project not found',
      );
    });

    it('tells other extensions the same, by project folder', async () => {
      const host = await startHost();
      const dbt = host.getExports<DbtMainExports>('rosetta.dbt');

      // No profiles.yml yet: nothing to ask the user for.
      await expect(dbt?.getProfileEnvVars(projectPath)).resolves.toEqual([]);
      write('profiles.yml', profiles);
      await expect(dbt?.getProfileEnvVars(projectPath)).resolves.toEqual(names);
    });
  });

  it('lets another extension take part in dbt projects, until it stops', async () => {
    const host = await startHost();
    const dbt = host.getExports<DbtMainExports>('rosetta.dbt');
    const participant = { scaffold: jest.fn() };

    const added = dbt?.addProjectParticipant(participant);
    expect(listProjectParticipants()).toEqual([participant]);

    added?.dispose();
    expect(listProjectParticipants()).toEqual([]);
  });

  describe('the open file as context for the assistant', () => {
    it('says what kind of dbt file it is and what a model depends on', async () => {
      await startHost();
      const model = write(
        'models/staging/stg_orders.sql',
        "{{ config(materialized='view') }}\nselect * from {{ ref('raw_orders') }} join {{ source('shop', 'customers') }} using (id)",
      );

      const item = await SelectedFileContextProvider.resolveSelectedFileContext(
        model,
        projectPath,
      );

      expect(item.metadata).toMatchObject({
        fileType: 'model',
        language: 'sql',
        dbtContext: { type: 'model' },
      });
      expect(item.metadata?.dbtContext.dependencies).toEqual(
        expect.arrayContaining(['raw_orders']),
      );
      expect(item.content).toContain(
        'Currently selected file: models/staging/stg_orders.sql',
      );
      expect(item.content).toContain('File Summary: DBT model "stg_orders"');
      expect(item.content).toContain('Dependencies: ');
      expect(item.content).toContain('Uses Jinja templating');
      expect(item.content).toMatch(/```sql\n[\s\S]*```$/);
    });

    it("takes a model's dependencies from the manifest when the project is known", async () => {
      await startHost();
      const model = write('models/orders.sql', 'select 1');
      ProjectsService.loadProjects.mockResolvedValue([
        { id: 'p1', path: projectPath },
      ]);
      jest
        .spyOn(LineageService, 'getCurrentModelId')
        .mockResolvedValue({ modelId: 'model.shop.orders' } as any);
      jest.spyOn(LineageService, 'getUpstreamModels').mockResolvedValue({
        nodes: [
          { uniqueId: 'model.shop.orders', name: 'orders' },
          { uniqueId: 'model.shop.stg_orders', name: 'stg_orders' },
        ],
        edges: [],
      } as any);

      const item = await SelectedFileContextProvider.resolveSelectedFileContext(
        model,
        projectPath,
      );

      expect(LineageService.getCurrentModelId).toHaveBeenCalledWith({
        projectId: 'p1',
        filePath: model,
      });
      expect(item.metadata?.dbtContext.dependencies).toEqual(['stg_orders']);
    });

    it('recognizes the other dbt files by where they are', async () => {
      await startHost();
      const typeOf = async (relativePath: string, content = 'x') =>
        (
          await SelectedFileContextProvider.resolveSelectedFileContext(
            write(relativePath, content),
            projectPath,
          )
        ).metadata?.fileType;

      expect(await typeOf('macros/cents.sql', '{% macro cents() %}')).toBe(
        'macro',
      );
      expect(await typeOf('tests/not_null.sql')).toBe('test');
      expect(await typeOf('snapshots/s.sql')).toBe('snapshot');
      expect(await typeOf('seeds/countries.csv')).toBe('seed');
      expect(await typeOf('dbt_project.yml', 'name: shop')).toBe(
        'project_config',
      );
      expect(await typeOf('staging_schema.yml', 'version: 2')).toBe('schema');
      expect(await typeOf('README.md')).toBe('other');
    });

    it('is a plain file once the extension has stopped', async () => {
      const host = await startHost();
      const model = write('models/orders.sql', "select {{ ref('a') }}");
      await host.deactivateAll();

      const item = await SelectedFileContextProvider.resolveSelectedFileContext(
        model,
        projectPath,
      );

      expect(item.metadata).toMatchObject({
        fileType: 'other',
        dbtContext: { type: 'other', metadata: { fileType: 'other' } },
      });
      expect(item.content).toBe(
        "Currently selected file: models/orders.sql\n\n```sql\nselect {{ ref('a') }}\n```",
      );
    });
  });
});

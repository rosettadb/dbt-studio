import fs from 'fs';
import os from 'os';
import path from 'path';
import ProjectsService from '../../../../../src/main/services/projects.service';
import ConnectorsService from '../../../../../src/main/services/connectors.service';
import DuckLakeService from '../../../../../src/main/services/duckLake.service';
import { createStudioProjectsTools } from '../../../../../src/main/services/ai/tools/studio/projects.tools';
import { registerProjectType } from '../../../../../src/shared/projectTypes';

jest.mock('ai', () => ({ tool: jest.fn((definition) => definition) }));
jest.mock('../../../../../src/main/services/projects.service', () => ({
  __esModule: true,
  default: {
    loadProjects: jest.fn(),
    getSelectedProject: jest.fn(),
    getProjectPath: jest.fn(),
    addProject: jest.fn(),
    selectProject: jest.fn(),
  },
}));
jest.mock('../../../../../src/main/services/connectors.service', () => ({
  __esModule: true,
  default: { getConnectionById: jest.fn() },
}));
jest.mock('../../../../../src/main/services/duckLake.service', () => ({
  __esModule: true,
  default: { getInstance: jest.fn() },
}));

const shop = {
  id: '1',
  name: 'shop',
  path: '/projects/shop',
  type: 'analytics',
  connectionId: 'warehouse',
};
const legacy = { id: '2', name: 'legacy', path: '/projects/legacy' };

describe('project tools of the full-window chat', () => {
  let projectsFolder: string;
  let removeCustomType: () => void;
  const onChanged = jest.fn();
  const tools = () => createStudioProjectsTools({ onChanged });

  beforeAll(() => {
    // A type of its own, so the test does not depend on what the types of
    // Studio and its extensions allow: here only what the tools read.
    removeCustomType = registerProjectType({
      id: 'custom',
      order: 5000,
      label: 'Custom project',
      title: 'Custom Project',
      description: 'A project type of this test.',
      capabilities: { datalakeAsInstance: false },
      acceptsConnection: (type: string) => type === 'postgres',
      templateItems: [
        { id: 'models', label: 'Models', description: '', defaultOn: true },
        { id: 'seeds', label: 'Seeds', description: '', defaultOn: false },
      ],
    } as any);
  });

  afterAll(() => removeCustomType());

  beforeEach(() => {
    jest.clearAllMocks();
    projectsFolder = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-projects-'));
    (ProjectsService.loadProjects as jest.Mock).mockResolvedValue([
      shop,
      legacy,
    ]);
    (ProjectsService.getSelectedProject as jest.Mock).mockResolvedValue(shop);
    (ProjectsService.getProjectPath as jest.Mock).mockImplementation(
      async (name: string) => path.join(projectsFolder, name),
    );
    (ProjectsService.addProject as jest.Mock).mockImplementation(
      async (projectPath, connectionId, _createTemplateFolders, type) => ({
        id: '9',
        name: path.basename(projectPath),
        path: projectPath,
        type,
        connectionId,
      }),
    );
    (ConnectorsService.getConnectionById as jest.Mock).mockResolvedValue({
      id: 'warehouse',
      connection: { name: 'Warehouse', type: 'postgres' },
    });
  });

  afterEach(() => {
    fs.rmSync(projectsFolder, { recursive: true, force: true });
  });

  it('lists the projects, the selected one and the types there are', async () => {
    const result = await tools().studio_projects_list.execute({});

    expect(result.ok).toBe(true);
    expect(result.data.projects).toEqual([
      {
        id: '1',
        name: 'shop',
        type: 'analytics',
        path: '/projects/shop',
        connectionId: 'warehouse',
        selected: true,
      },
      // A project from before project types is a dbt project.
      {
        id: '2',
        name: 'legacy',
        type: 'dbt',
        path: '/projects/legacy',
        connectionId: null,
        selected: false,
      },
    ]);
    expect(result.data.projectTypes.map((type: any) => type.id)).toEqual(
      expect.arrayContaining(['dbt', 'analytics', 'custom']),
    );
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('creates a project the way the New Project dialog does, selects it and tells the window', async () => {
    const result = await tools().studio_projects_create.execute({
      name: ' sales_2026 ',
      type: 'custom',
      connectionId: 'warehouse',
    });

    expect(ProjectsService.addProject).toHaveBeenCalledWith(
      path.join(projectsFolder, 'sales_2026'),
      'warehouse',
      true,
      'custom',
      ['models'],
    );
    expect(ProjectsService.selectProject).toHaveBeenCalledWith({
      projectId: '9',
    });
    expect(onChanged).toHaveBeenCalledTimes(1);
    expect(result.ok).toBe(true);
    expect(result.data.project).toMatchObject({
      id: '9',
      name: 'sales_2026',
      type: 'custom',
      selected: true,
    });
    // The tools of the answer still belong to the project of before.
    expect(result.message).toContain('from the next message');
  });

  it('creates without selecting when asked to', async () => {
    const result = await tools().studio_projects_create.execute({
      name: 'scratch',
      select: false,
    });

    expect(ProjectsService.selectProject).not.toHaveBeenCalled();
    expect(result.data.project.selected).toBe(false);
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  it.each([
    ['ab', /at least 3 characters/u],
    ['my-project', /starts with a letter/u],
    ['9lives', /starts with a letter/u],
    ['SHOP', /already is a project named "SHOP"/u],
  ])('refuses the name %s', async (name, error) => {
    const result = await tools().studio_projects_create.execute({ name });

    expect(result.ok).toBe(false);
    expect(result.error).toMatch(error);
    expect(ProjectsService.addProject).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();
  });

  it('refuses a type, a connection or a folder that cannot be used', async () => {
    const create = tools().studio_projects_create.execute;

    expect((await create({ name: 'sales', type: 'spark' })).error).toMatch(
      /no project type "spark"\. The types are: .*custom/u,
    );

    (ConnectorsService.getConnectionById as jest.Mock).mockResolvedValueOnce(
      undefined,
    );
    expect(
      (await create({ name: 'sales', connectionId: 'gone' })).error,
    ).toMatch(/no connection with the id "gone"/u);

    (ConnectorsService.getConnectionById as jest.Mock).mockResolvedValueOnce({
      id: 'lake',
      connection: { name: 'Lake', type: 'bigquery' },
    });
    expect(
      (await create({ name: 'sales', type: 'custom', connectionId: 'lake' }))
        .error,
    ).toBe('A Custom project cannot use a bigquery connection.');

    // A type that is not linked to the instance itself (like dbt) gets its
    // DuckLake connection from the dialog.
    expect(
      (
        await create({
          name: 'sales',
          type: 'custom',
          connectionId: 'ducklake-7',
        })
      ).error,
    ).toMatch(/New Project dialog/u);

    fs.mkdirSync(path.join(projectsFolder, 'sales'));
    fs.writeFileSync(path.join(projectsFolder, 'sales', 'notes.md'), 'mine');
    expect((await create({ name: 'sales' })).error).toMatch(
      /already has a folder "sales" with files in it/u,
    );

    expect(ProjectsService.addProject).not.toHaveBeenCalled();
  });

  it('links an Analytics project to a DuckLake instance that exists', async () => {
    (DuckLakeService.getInstance as jest.Mock).mockResolvedValueOnce(undefined);
    const create = tools().studio_projects_create.execute;
    expect(
      (
        await create({
          name: 'lakehouse',
          type: 'analytics',
          connectionId: 'ducklake-7',
        })
      ).error,
    ).toBe('There is no DuckLake instance "ducklake-7".');

    (DuckLakeService.getInstance as jest.Mock).mockResolvedValueOnce({
      id: '7',
    });
    const result = await create({
      name: 'lakehouse',
      type: 'analytics',
      connectionId: 'ducklake-7',
    });
    expect(result.ok).toBe(true);
    expect(DuckLakeService.getInstance).toHaveBeenLastCalledWith('7');
    expect((ProjectsService.addProject as jest.Mock).mock.calls[0][1]).toBe(
      'ducklake-7',
    );
  });

  it('selects a project that exists and refuses one that does not', async () => {
    const select = tools().studio_projects_select.execute;

    const missing = await select({ projectId: '404' });
    expect(missing.ok).toBe(false);
    expect(ProjectsService.selectProject).not.toHaveBeenCalled();
    expect(onChanged).not.toHaveBeenCalled();

    const result = await select({ projectId: '2' });
    expect(ProjectsService.selectProject).toHaveBeenCalledWith({
      projectId: '2',
    });
    expect(result.data.project).toMatchObject({ id: '2', selected: true });
    expect(result.message).toContain('Selected the project "legacy"');
    expect(onChanged).toHaveBeenCalledTimes(1);
  });

  describe('telling the caller which project a call selected', () => {
    // The AI workspace moves the conversation to the project it selects.
    it('tells it the selected project, before the window is told', async () => {
      const order: string[] = [];
      const onSelected = jest.fn(async () => {
        order.push('selected');
      });
      onChanged.mockImplementationOnce(() => order.push('changed'));
      const select = createStudioProjectsTools({ onChanged, onSelected })
        .studio_projects_select.execute;

      const result = await select({ projectId: '2' });

      expect(result.ok).toBe(true);
      expect(onSelected).toHaveBeenCalledTimes(1);
      expect(onSelected).toHaveBeenCalledWith(legacy);
      expect(order).toEqual(['selected', 'changed']);
    });

    it('tells it a created project that became the selected one, and not one that did not', async () => {
      const onSelected = jest.fn();
      const create = createStudioProjectsTools({ onChanged, onSelected })
        .studio_projects_create.execute;

      await create({ name: 'scratch', select: false });
      expect(onSelected).not.toHaveBeenCalled();

      await create({ name: 'sales_2026' });
      expect(onSelected).toHaveBeenCalledTimes(1);
      expect(onSelected).toHaveBeenCalledWith(
        expect.objectContaining({ id: '9', name: 'sales_2026' }),
      );
    });

    it('tells it nothing when nothing was selected', async () => {
      const onSelected = jest.fn();
      const all = createStudioProjectsTools({ onChanged, onSelected });

      await all.studio_projects_list.execute({});
      await all.studio_projects_select.execute({ projectId: '404' });
      await all.studio_projects_create.execute({ name: 'ab' });

      expect(onSelected).not.toHaveBeenCalled();
    });

    it('still selects the project when the caller fails at its own bookkeeping', async () => {
      const onSelected = jest.fn(async () => {
        throw new Error('database is locked');
      });
      const select = createStudioProjectsTools({ onChanged, onSelected })
        .studio_projects_select.execute;

      const result = await select({ projectId: '2' });

      expect(result.ok).toBe(true);
      expect(result.data.project).toMatchObject({ id: '2', selected: true });
      expect(ProjectsService.selectProject).toHaveBeenCalledWith({
        projectId: '2',
      });
      expect(onChanged).toHaveBeenCalledTimes(1);
    });
  });

  it('reports what the service says went wrong', async () => {
    (ProjectsService.addProject as jest.Mock).mockRejectedValueOnce(
      new Error('The projects folder is read-only'),
    );

    const result = await tools().studio_projects_create.execute({
      name: 'sales',
    });

    expect(result).toMatchObject({
      ok: false,
      error: 'The projects folder is read-only',
    });
    expect(onChanged).not.toHaveBeenCalled();
  });
});

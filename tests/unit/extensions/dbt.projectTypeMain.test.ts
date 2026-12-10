import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import yaml from 'js-yaml';
import { dbtProjectTypeMain } from '../../../src/extensions/dbt/main/dbtProjectTypeMain';
import { addProjectParticipant } from '../../../src/extensions/dbt/main/project/projectParticipants';
import type { DbtProjectParticipant } from '../../../src/extensionApi/dbt';

// How a folder from outside Studio (a clone, an imported folder, an
// unpacked archive) becomes a dbt project. What profiles.yml and main.conf
// say about each database is pinned in tests/unit/connections.
jest.mock('../../../src/main/services/connectors.service', () => ({
  __esModule: true,
  default: {},
}));
jest.mock('../../../src/main/services/settings.service', () => ({
  __esModule: true,
  default: { loadSettings: jest.fn(async () => ({})) },
}));
jest.mock('../../../src/connections/registry.main', () => ({
  getDbtConnector: jest.fn(),
  requireDbtConnector: jest.fn(),
  dbtConnectorForAdapter: jest.fn(),
}));

let root: string;
const added: { dispose: () => void }[] = [];

const write = (relativePath: string, content: string): string => {
  const filePath = path.join(root, relativePath);
  fs.ensureDirSync(path.dirname(filePath));
  fs.writeFileSync(filePath, content);
  return filePath;
};
const readYaml = (relativePath: string) =>
  yaml.load(fs.readFileSync(path.join(root, relativePath), 'utf8'));
const participate = (participant: DbtProjectParticipant) =>
  added.push(addProjectParticipant(participant));

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-dbt-type-'));
  jest.spyOn(console, 'log').mockImplementation(() => undefined);
  jest.spyOn(console, 'error').mockImplementation(() => undefined);
});

afterEach(() => {
  added.splice(0).forEach((participant) => participant.dispose());
  jest.restoreAllMocks();
  fs.removeSync(root);
});

describe('dbt projects from outside Studio', () => {
  describe('a cloned repository', () => {
    it('is the folder with dbt_project.yml, which may be below the root', async () => {
      write('transform/dbt_project.yml', 'name: shop\n');
      participate({
        readProjectFiles: async (projectPath) => ({ readFrom: projectPath }),
      });

      await expect(dbtProjectTypeMain.readCloned?.(root)).resolves.toEqual({
        root: path.join(root, 'transform'),
        connectionInput: undefined,
        fields: {
          dbtConnection: undefined,
          readFrom: path.join(root, 'transform'),
        },
      });
    });

    it('is the repository itself without dbt_project.yml', async () => {
      await expect(dbtProjectTypeMain.readCloned?.(root)).resolves.toEqual({
        root,
        connectionInput: undefined,
        fields: { dbtConnection: undefined },
      });
    });

    it('still names the project when what a participant reads cannot be read', async () => {
      write('dbt_project.yml', 'name: shop\n');
      participate({
        readProjectFiles: async () => {
          throw new Error('unreadable');
        },
      });

      await expect(dbtProjectTypeMain.readCloned?.(root)).resolves.toEqual({
        root,
        connectionInput: undefined,
        fields: { dbtConnection: undefined },
      });
    });

    it("takes the repository's name, hyphens as underscores, into dbt_project.yml", async () => {
      write('dbt_project.yml', 'name: jaffle\nprofile: jaffle\nversion: 1\n');

      await expect(
        dbtProjectTypeMain.nameForClone?.(root, 'shop-repo'),
      ).resolves.toBe('shop_repo');
      expect(readYaml('dbt_project.yml')).toEqual({
        name: 'shop_repo',
        profile: 'shop_repo',
        version: 1,
      });
    });

    it("keeps the repository's name as it is when dbt_project.yml cannot be read", async () => {
      await expect(
        dbtProjectTypeMain.nameForClone?.(root, 'shop-repo'),
      ).resolves.toBeUndefined();
    });
  });

  describe('an unpacked archive', () => {
    it('is searched for the folder with dbt_project.yml', async () => {
      write('archive-main/dbt_project.yml', 'name: shop\n');

      await expect(dbtProjectTypeMain.findInArchive?.(root)).resolves.toBe(
        path.join(root, 'archive-main'),
      );
    });
  });

  describe('an imported folder', () => {
    it('is refused without a dbt_project.yml that names the project', async () => {
      await expect(dbtProjectTypeMain.inspectImported?.(root)).resolves.toEqual(
        { errors: ['dbt_project.yml file not found at expected location'] },
      );

      write('dbt_project.yml', 'version: 1\n');
      await expect(dbtProjectTypeMain.inspectImported?.(root)).resolves.toEqual(
        { errors: ['Project name not found in dbt_project.yml'] },
      );
    });

    it('is named after its folder', async () => {
      write('models/a.sql', 'select 1');
      write('dbt_project.yml', 'name: jaffle-shop\n');

      await expect(dbtProjectTypeMain.inspectImported?.(root)).resolves.toEqual(
        { errors: [], name: undefined },
      );
    });

    it('is named after dbt_project.yml when the folder name says nothing', async () => {
      const folder = path.join(root, 'my_dbt_project');
      write('my_dbt_project/models/a.sql', 'select 1');
      write('my_dbt_project/dbt_project.yml', 'name: jaffle-shop\n');

      await expect(
        dbtProjectTypeMain.inspectImported?.(folder),
      ).resolves.toEqual({ errors: [], name: 'jaffle_shop' });
    });

    it('gets its name written into dbt_project.yml, then the participants take part', async () => {
      write('dbt_project.yml', 'name: jaffle\nprofile: other\n');
      const prepareImported = jest.fn(async () => undefined);
      participate({ prepareImported });
      const imported = {
        projectPath: root,
        name: 'shop',
        source: 'folder' as const,
        hasConnection: false,
      };

      await dbtProjectTypeMain.prepareImported?.(imported);

      expect(readYaml('dbt_project.yml')).toEqual({
        name: 'shop',
        profile: 'shop',
      });
      expect(prepareImported).toHaveBeenCalledWith(imported);
    });

    it('leaves the dbt_project.yml of a clone, named already, as it is', async () => {
      write('dbt_project.yml', 'name: shop_repo\nprofile: shop_repo\n');
      const prepareImported = jest.fn(async () => undefined);
      participate({ prepareImported });
      const imported = {
        projectPath: root,
        name: 'renamed',
        source: 'clone' as const,
        hasConnection: false,
      };

      await dbtProjectTypeMain.prepareImported?.(imported);

      expect(readYaml('dbt_project.yml')).toEqual({
        name: 'shop_repo',
        profile: 'shop_repo',
      });
      expect(prepareImported).toHaveBeenCalledWith(imported);
    });

    it('still lets the participants take part when dbt_project.yml cannot be written', async () => {
      const prepareImported = jest.fn(async () => undefined);
      participate({ prepareImported });

      await dbtProjectTypeMain.prepareImported?.({
        projectPath: root,
        name: 'shop',
        source: 'folder',
        hasConnection: false,
      });

      expect(prepareImported).toHaveBeenCalledTimes(1);
    });

    it('gets its name as the profile of an existing profiles.yml, when it has no connection', async () => {
      write(
        'profiles.yml',
        'jaffle:\n  target: dev\n  outputs:\n    dev:\n      type: duckdb\n',
      );

      await dbtProjectTypeMain.finishImported?.({
        projectPath: root,
        name: 'shop',
        source: 'folder',
        hasConnection: false,
      });

      expect(readYaml('profiles.yml')).toEqual({
        shop: { target: 'dev', outputs: { dev: { type: 'duckdb' } } },
      });
    });

    it('creates no profiles.yml, and leaves it to the connection when there is one', async () => {
      await dbtProjectTypeMain.finishImported?.({
        projectPath: root,
        name: 'shop',
        source: 'folder',
        hasConnection: false,
      });
      expect(fs.existsSync(path.join(root, 'profiles.yml'))).toBe(false);

      const profiles = 'jaffle:\n  target: dev\n';
      write('profiles.yml', profiles);
      await dbtProjectTypeMain.finishImported?.({
        projectPath: root,
        name: 'shop',
        source: 'folder',
        hasConnection: true,
      });
      expect(fs.readFileSync(path.join(root, 'profiles.yml'), 'utf8')).toBe(
        profiles,
      );
    });
  });
});

// Stub @aws-sdk (pulled in via cloudExplorer.service in the import graph;
// the real dist-cjs bundle cannot be parsed by jest).
import fs from 'fs';
import os from 'os';
import path from 'path';
import { dialog } from 'electron';
import ProjectsService from '../../../../src/main/services/projects.service';
import databaseStore from '../../../../src/main/database';
import ConnectorsService from '../../../../src/main/services/connectors.service';
import SecureStorageService from '../../../../src/main/services/secureStorage.service';
import type { Project } from '../../../../src/types/backend';
import { connectors } from '../../../../src/connections/registry.main';
import { dbtProjectTypeMain } from '../../../../src/extensions/dbt/main/dbtProjectTypeMain';
import { addProjectParticipant } from '../../../../src/extensions/dbt/main/project/projectParticipants';
import { registerProjectTypeMain } from '../../../../src/main/services/projectTypeMains';

// What a dbt project does reaches Studio the way the dbt extension adds it.
registerProjectTypeMain('dbt', dbtProjectTypeMain);

jest.mock('@aws-sdk/client-s3', () => {
  const Dummy = class {};
  return {
    S3Client: Dummy,
    ListBucketsCommand: Dummy,
    ListObjectsV2Command: Dummy,
    ListObjectsCommand: Dummy,
    GetObjectCommand: Dummy,
    PutObjectCommand: Dummy,
    CreateMultipartUploadCommand: Dummy,
    UploadPartCommand: Dummy,
    CompleteMultipartUploadCommand: Dummy,
    AbortMultipartUploadCommand: Dummy,
    DeleteObjectCommand: Dummy,
    DeleteObjectsCommand: Dummy,
    CreateBucketCommand: Dummy,
    DeleteBucketCommand: Dummy,
    ListObjectVersionsCommand: Dummy,
    HeadBucketCommand: Dummy,
  };
});

jest.mock('@aws-sdk/s3-request-presigner', () => ({
  getSignedUrl: jest.fn(),
}));

jest.mock('openai', () => ({
  OpenAI: jest.fn(),
}));

jest.mock('../../../../src/main/utils/fileHelper', () => ({
  createNewFile: jest.fn(),
  createNewFolder: jest.fn(),
  copyPath: jest.fn(),
  createZipArchive: jest.fn(),
  deleteDirectory: jest.fn(),
  deleteItem: jest.fn(),
  getDirectoryStructure: jest.fn(),
  readFileContent: jest.fn(),
  saveFileContent: jest.fn(),
}));

jest.mock('../../../../src/main/database', () => ({
  __esModule: true,
  default: {
    getField: jest.fn(),
    updateField: jest.fn(),
    transaction: jest.fn(),
    getSnapshot: jest.fn(),
  },
}));

jest.mock('../../../../src/main/services/settings.service', () => ({
  __esModule: true,
  default: {
    loadSettings: jest.fn().mockResolvedValue({}),
  },
}));

jest.mock('../../../../src/main/services/secureStorage.service', () => ({
  __esModule: true,
  default: {
    setCredential: jest.fn(),
    getCredential: jest.fn(),
    deleteCredential: jest.fn(),
  },
}));

jest.mock('../../../../src/main/services/connectors.service', () => ({
  __esModule: true,
  default: {
    getConnectionById: jest.fn(),
    extractSchemaFromConnection: jest.fn(),
  },
}));

// The two steps of a dbt project these tests watch: its files written from
// the connection, and its connection files read back.
const loadConfigurations = jest.spyOn(
  dbtProjectTypeMain,
  'onConnectionChanged',
);
const parseProjectConnectionFiles = jest.spyOn(
  dbtProjectTypeMain,
  'readConnectionFiles',
);
// An extension that keeps a file of its own in dbt projects, the way the
// Rosetta CLI extension keeps `rosetta/main.conf`.
const copyMainConf = jest.fn().mockResolvedValue(undefined);
addProjectParticipant({ prepareImported: copyMainConf });

const mockedGetSnapshot = databaseStore.getSnapshot as jest.Mock;
const mockedTransaction = databaseStore.transaction as jest.Mock;

describe('ProjectsService (main)', () => {
  // Lightweight fake backing store: getSnapshot reads it, transaction
  // mutates it in place — mirrors DatabaseStore's contract closely enough
  // for these tests, which care about persisted state, not the storage
  // mechanism.
  let fakeDb: { connections: unknown[]; projects: unknown[] };

  beforeEach(() => {
    jest.clearAllMocks();
    loadConfigurations.mockResolvedValue(undefined);
    parseProjectConnectionFiles.mockResolvedValue({});
    fakeDb = { connections: [], projects: [] };
    mockedGetSnapshot.mockImplementation(() => Promise.resolve(fakeDb));
    mockedTransaction.mockImplementation(
      (
        mutator: (db: typeof fakeDb) => { db: typeof fakeDb; result: unknown },
      ) => {
        const { db, result } = mutator(fakeDb);
        fakeDb = db;
        return Promise.resolve(result);
      },
    );
  });

  describe('loadProjects', () => {
    it('maps connection config onto projects', async () => {
      fakeDb = {
        connections: [
          {
            id: 'c1',
            connection: { type: 'postgres', name: 'db1' },
          },
        ],
        projects: [
          {
            id: 'p1',
            name: 'proj',
            path: '/tmp/proj',
            connectionId: 'c1',
            createdAt: '2020-01-01',
            isExtracted: false,
          },
        ],
      };

      const result = await ProjectsService.loadProjects();
      expect(result).toHaveLength(1);
      expect(result[0].connection).toEqual({ type: 'postgres', name: 'db1' });
    });
  });

  describe('getProject', () => {
    it('updates lastOpenedAt and returns configured project when its connection files are read', async () => {
      const nowSpy = jest.spyOn(Date, 'now').mockReturnValue(123);

      fakeDb = {
        connections: [],
        projects: [
          {
            id: 'p1',
            name: 'proj',
            path: '/tmp/proj',
            createdAt: '2020-01-01',
            isExtracted: false,
          },
        ],
      };

      parseProjectConnectionFiles.mockResolvedValue({
        rosettaConnection: { dialect: 'duckdb' },
        dbtConnection: { type: 'duckdb' },
      } as any);

      const result = await ProjectsService.getProject('p1');

      expect(fakeDb.projects).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ id: 'p1', lastOpenedAt: 123 }),
        ]),
      );
      expect(parseProjectConnectionFiles).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'p1', path: '/tmp/proj' }),
      );
      expect(result).toEqual(
        expect.objectContaining({
          id: 'p1',
          rosettaConnection: { dialect: 'duckdb' },
          dbtConnection: { type: 'duckdb' },
        }),
      );

      nowSpy.mockRestore();
    });

    it('falls back to raw project when reading its connection files fails', async () => {
      fakeDb = {
        connections: [],
        projects: [
          {
            id: 'p1',
            name: 'proj',
            path: '/tmp/proj',
            createdAt: '2020-01-01',
            isExtracted: false,
          },
        ],
      };

      parseProjectConnectionFiles.mockImplementation(async () => {
        throw new Error('Missing connection');
      });

      const result = await ProjectsService.getProject('p1');
      expect(result).toEqual(expect.objectContaining({ id: 'p1' }));
    });
  });

  // Plan 95a: create, edit, clone and import for dbt and Analytics projects
  describe('project types', () => {
    let root: string;
    const savedProjects = (): Project[] => {
      const call = (databaseStore.updateField as jest.Mock).mock.calls.find(
        ([field]) => field === 'projects',
      );
      return call ? call[1]() : [];
    };
    const filesIn = (folder: string) => fs.readdirSync(folder).sort();

    beforeEach(() => {
      root = fs.mkdtempSync(path.join(os.tmpdir(), 'rosetta-types-'));
    });

    afterEach(() => {
      fs.rmSync(root, { recursive: true, force: true });
    });

    it('creates an Analytics project with no dbt files', async () => {
      const projectPath = path.join(root, 'sales_analysis');
      const project = await ProjectsService.addProject(
        projectPath,
        'c1',
        true,
        'analytics',
        ['readme', 'queries'],
      );

      expect(project.type).toBe('analytics');
      expect(savedProjects()[0]).toEqual(
        expect.objectContaining({ type: 'analytics', connectionId: 'c1' }),
      );
      expect(filesIn(projectPath)).toEqual(['README.md', 'queries']);
      expect(copyMainConf).not.toHaveBeenCalled();
      expect(loadConfigurations).not.toHaveBeenCalled();
    });

    it('writes no config files when an Analytics project changes connection', async () => {
      fakeDb.projects = [
        { id: 'p1', name: 'a', path: root, createdAt: '', type: 'analytics' },
      ];
      await ProjectsService.updateProject({
        id: 'p1',
        name: 'a',
        path: root,
        createdAt: '',
        type: 'analytics',
        connectionId: 'sqlite-1',
      });
      expect(loadConfigurations).not.toHaveBeenCalled();
    });

    it('still regenerates dbt config files when a dbt project changes connection', async () => {
      fakeDb.projects = [{ id: 'p1', name: 'd', path: root, createdAt: '' }];
      await ProjectsService.updateProject({
        id: 'p1',
        name: 'd',
        path: root,
        createdAt: '',
        connectionId: 'pg-1',
      });
      expect(loadConfigurations).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'p1', connectionId: 'pg-1' }),
      );
    });

    it('clones a repo without dbt_project.yml as an Analytics project', async () => {
      const project = await ProjectsService.addProjectFromVCS({
        path: root,
        name: 'notes',
      });
      expect(project).toEqual(
        expect.objectContaining({ type: 'analytics', path: root }),
      );
      expect(copyMainConf).not.toHaveBeenCalled();
      expect(filesIn(root)).toEqual([]);
    });

    it('clones a repo with dbt_project.yml as a dbt project, as before', async () => {
      fs.writeFileSync(path.join(root, 'dbt_project.yml'), 'name: shop\n');
      const project = await ProjectsService.addProjectFromVCS({
        path: root,
        name: 'shop-repo',
      });
      expect(project).toEqual(
        expect.objectContaining({ type: 'dbt', name: 'shop_repo' }),
      );
      expect(copyMainConf).toHaveBeenCalledWith(
        expect.objectContaining({ projectPath: root, source: 'clone' }),
      );
    });

    it('opens a dbt project in a subfolder of a repo at that subfolder', async () => {
      const nested = path.join(root, 'transform');
      fs.mkdirSync(nested);
      fs.writeFileSync(path.join(nested, 'dbt_project.yml'), 'name: shop\n');
      const project = await ProjectsService.addProjectFromVCS({
        path: root,
        name: 'shop-repo',
      });
      expect(project).toEqual(
        expect.objectContaining({
          type: 'dbt',
          name: 'shop_repo',
          path: nested,
        }),
      );
      expect(copyMainConf).toHaveBeenCalledWith(
        expect.objectContaining({ projectPath: nested, source: 'clone' }),
      );
    });

    it('imports a folder without dbt_project.yml as Analytics, without asking', async () => {
      (dialog.showOpenDialog as jest.Mock).mockResolvedValue({
        canceled: false,
        filePaths: [root],
      });

      const project = await ProjectsService.importProjectFromFolder();

      expect(dialog.showMessageBox).not.toHaveBeenCalled();
      expect(project).toEqual(
        expect.objectContaining({ type: 'analytics', path: root }),
      );
      expect(copyMainConf).not.toHaveBeenCalled();
      expect(filesIn(root)).toEqual([]);
    });

    it('imports a dbt folder without asking, as before', async () => {
      const dbtRoot = path.join(root, 'shop');
      fs.mkdirSync(dbtRoot);
      fs.writeFileSync(
        path.join(dbtRoot, 'dbt_project.yml'),
        'name: shop\nprofile: shop\n',
      );
      (dialog.showOpenDialog as jest.Mock).mockResolvedValue({
        canceled: false,
        filePaths: [root],
      });

      const project = await ProjectsService.importProjectFromFolder();

      expect(project).toEqual(
        expect.objectContaining({ type: 'dbt', path: dbtRoot, name: 'shop' }),
      );
      expect(copyMainConf).toHaveBeenCalledWith(
        expect.objectContaining({ projectPath: dbtRoot, source: 'folder' }),
      );
    });
  });
});

describe('Project schema extraction dispatch', () => {
  const project = { name: 'project', connectionId: 'connection-id' } as Project;
  beforeEach(() => jest.clearAllMocks());
  afterEach(() => jest.restoreAllMocks());

  it('routes Oracle through its connector', async () => {
    (SecureStorageService.getCredential as jest.Mock).mockResolvedValue(null);
    const connection = {
      type: 'oracle',
      name: 'oracle',
      username: 'STUDIO',
      password: '',
    };
    (ConnectorsService.getConnectionById as jest.Mock).mockResolvedValue({
      id: 'connection-id',
      connection,
    });
    const tables = [{ name: 'T', schema: 'STUDIO', columns: [] }];
    jest
      .spyOn(connectors.oracle, 'extractSchema')
      .mockResolvedValue({ tables } as any);
    await expect(ProjectsService.extractSchema(project)).resolves.toBe(tables);
    expect(connection.password).toBe('');
  });

  it('keeps Postgres credential hydration and extractor dispatch unchanged', async () => {
    const connection = {
      type: 'postgres',
      name: 'postgres',
      username: '',
      password: '',
    };
    (ConnectorsService.getConnectionById as jest.Mock).mockResolvedValue({
      id: 'connection-id',
      connection,
    });
    (SecureStorageService.getCredential as jest.Mock).mockImplementation(
      async (key: string) =>
        (
          ({
            'db-user-postgres': 'pg-user',
            'db-password-postgres': 'pg-password',
          }) as Record<string, string>
        )[key],
    );
    const tables = [{ name: 'T', schema: 'public', columns: [] }] as any;
    const extract = jest
      .spyOn(connectors.postgres, 'extractProjectSchema')
      .mockResolvedValue(tables);
    await expect(ProjectsService.extractSchema(project)).resolves.toBe(tables);
    expect(extract).toHaveBeenCalledWith(
      expect.objectContaining({ username: 'pg-user', password: 'pg-password' }),
    );
    expect(
      ConnectorsService.extractSchemaFromConnection,
    ).not.toHaveBeenCalled();
  });
});

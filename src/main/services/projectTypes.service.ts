import fs from 'fs';
import path from 'path';
import type { ConnectionInput, Project } from '../../types/backend';
import type {
  ClonedProject,
  ImportedProject,
  ProjectType,
  ProjectTypeMain,
  ScaffoldInput,
} from '../../types/projectTypes';
import { ANALYTICS_ITEMS, getProjectType } from '../../shared/projectTypes';
import { duckLakeInstanceIdOf } from '../../shared/duckLakeInstanceIds';
import ConnectorsService from './connectors.service';
import {
  getProjectTypeMain,
  listProjectTypeMains,
  registerProjectTypeMain,
} from './projectTypeMains';
import DuckLakeService from './duckLake.service';

// --- Analytics -------------------------------------------------------------

/** Folders the Analytics Include items create, in README order. */
const ANALYTICS_FOLDERS: Array<{
  item: string;
  folder: string;
  readme: string;
}> = [
  {
    item: ANALYTICS_ITEMS.notebooks,
    folder: 'notebooks',
    readme: '- `notebooks/`: notebooks',
  },
  {
    item: ANALYTICS_ITEMS.queries,
    folder: 'queries',
    readme: '- `queries/`: SQL queries (`.sql` files)',
  },
  {
    item: ANALYTICS_ITEMS.analyticsPages,
    folder: 'analytics',
    readme: '- `analytics/`: Analytics pages',
  },
  {
    item: ANALYTICS_ITEMS.data,
    folder: 'data',
    readme: '- `data/`: local CSV and Parquet files',
  },
  {
    item: ANALYTICS_ITEMS.pipelines,
    folder: path.join('rosetta', 'pipelines'),
    readme: '- `rosetta/pipelines/`: Rosetta pipelines',
  },
];

const ANALYTICS_GITIGNORE = [
  '# Notebook and Python caches',
  '.ipynb_checkpoints/',
  '__pycache__/',
  '',
  '# Local secrets and OS files',
  '.env',
  '.DS_Store',
  '',
].join('\n');

/**
 * Name and type of the project connection for the README: a saved
 * connection, or a DuckLake instance linked directly (`ducklake-<id>`).
 * No secrets.
 */
const connectionLabel = async (
  connectionId?: string,
): Promise<{ name: string; type: string } | undefined> => {
  if (!connectionId) return undefined;
  const instanceId = duckLakeInstanceIdOf(connectionId);
  if (instanceId) {
    const instance = await DuckLakeService.getInstance(instanceId).catch(
      () => undefined,
    );
    return instance?.name
      ? { name: instance.name, type: 'DuckLake' }
      : undefined;
  }
  const saved = await ConnectorsService.getConnectionById(connectionId);
  return saved
    ? { name: saved.connection.name, type: saved.connection.type }
    : undefined;
};

const analyticsReadme = (
  name: string,
  include: string[],
  connection?: { name: string; type: string },
): string => {
  const folders = ANALYTICS_FOLDERS.filter(({ item }) =>
    include.includes(item),
  ).map(({ readme }) => readme);
  return [
    `# ${name}`,
    '',
    'An Analytics project created with Rosetta DBT Studio.',
    '',
    '## Connection',
    '',
    connection
      ? `This project uses the **${connection.name}** (${connection.type}) connection. Credentials stay in Studio, not in this folder.`
      : 'No connection yet. Add one from the project’s Database tab.',
    '',
    ...(folders.length > 0 ? ['## Folders', '', ...folders, ''] : []),
  ].join('\n');
};

const scaffoldsInProgress = new Set<string>();

const readFolder = (folder: string): Promise<string[]> =>
  fs.promises.readdir(folder).catch((error: { code?: string }) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });

const runInOrder = <T>(items: T[], step: (item: T) => Promise<unknown>) =>
  items.reduce<Promise<unknown>>(
    (chain, item) => chain.then(() => step(item)),
    Promise.resolve(),
  );

const rollback = async (files: string[], folders: string[]) => {
  let keptForeignFiles = false;
  await runInOrder([...files].reverse(), (file) =>
    fs.promises.rm(file, { force: true }).catch(() => undefined),
  );
  await runInOrder(
    [...folders].sort((a, b) => b.length - a.length),
    (folder) =>
      fs.promises.rmdir(folder).catch((error: { code?: string }) => {
        if (error.code === 'ENOTEMPTY' || error.code === 'EEXIST') {
          keptForeignFiles = true;
        }
      }),
  );
  return keptForeignFiles;
};

/**
 * Analytics projects hold no dbt files: no dbt_project.yml, profiles.yml or
 * rosetta/main.conf, and no marker file (the type is stored in Studio). The
 * project connection is used from main through ConnectorsService, so
 * attaching one writes nothing into the folder.
 */
const analyticsMain: ProjectTypeMain = {
  async scaffold({ projectPath, name, include, connectionId }) {
    const target = path.resolve(projectPath);
    if (scaffoldsInProgress.has(target)) {
      throw new Error(`A project is already being created in ${projectPath}.`);
    }
    scaffoldsInProgress.add(target);
    const createdFiles: string[] = [];
    const createdFolders: string[] = [];
    const makeFolder = async (folder: string) => {
      const first = await fs.promises.mkdir(folder, { recursive: true });
      if (!first) return;
      let current = folder;
      while (current.length >= first.length) {
        createdFolders.push(current);
        current = path.dirname(current);
      }
    };
    const createFile = async (filePath: string, content: string) => {
      const handle = await fs.promises.open(filePath, 'wx');
      createdFiles.push(filePath);
      try {
        await handle.writeFile(content, 'utf8');
      } finally {
        await handle.close();
      }
    };

    try {
      if ((await readFolder(target)).length > 0) {
        throw new Error(
          `The folder ${projectPath} already exists and isn't empty. Choose another project name or location.`,
        );
      }
      await makeFolder(target);

      if (include.includes(ANALYTICS_ITEMS.readme)) {
        await createFile(
          path.join(target, 'README.md'),
          analyticsReadme(name, include, await connectionLabel(connectionId)),
        );
      }
      // Git doesn't keep empty folders, so each one gets a .gitkeep
      const folderResults = await Promise.allSettled(
        ANALYTICS_FOLDERS.filter(({ item }) => include.includes(item)).map(
          async ({ folder }) => {
            const folderPath = path.join(target, folder);
            await makeFolder(folderPath);
            await createFile(path.join(folderPath, '.gitkeep'), '');
          },
        ),
      );
      const failedFolder = folderResults.find(
        (result): result is PromiseRejectedResult =>
          result.status === 'rejected',
      );
      if (failedFolder) throw failedFolder.reason;

      if (include.includes(ANALYTICS_ITEMS.gitignore)) {
        await createFile(path.join(target, '.gitignore'), ANALYTICS_GITIGNORE);
      }
    } catch (error) {
      const keptForeignFiles = await rollback(createdFiles, createdFolders);
      if (keptForeignFiles) {
        const reason = error instanceof Error ? error.message : String(error);
        throw new Error(
          `${reason} ${projectPath} now has files Studio didn't create, so they were kept and the folder isn't empty.`,
        );
      }
      throw error;
    } finally {
      scaffoldsInProgress.delete(target);
    }
  },

  async onConnectionChanged() {
    // Nothing to write: no profiles.yml, no main.conf.
  },

  async readConnectionFiles() {
    return {};
  },

  async detectRoot(folder) {
    // The fallback: any folder that isn't a project of another type
    return folder;
  },
};

// --- Service ---------------------------------------------------------------

const ANALYTICS_TYPE: ProjectType = 'analytics';

// Analytics is Studio's own; an extension adds the one of its type (the
// dbt extension: dbt projects).
registerProjectTypeMain(ANALYTICS_TYPE, analyticsMain);

/**
 * The behaviour of a type. A type whose extension is not running behaves
 * like an Analytics project: nothing is read from or written to the
 * project's config files.
 */
const mainOf = (type: ProjectType): ProjectTypeMain =>
  getProjectTypeMain(type) ?? analyticsMain;

/**
 * Order in which clone and import try the types: the first one that finds a
 * root wins. Analytics accepts any folder, so it comes last.
 */
const detectOrder = (): ProjectType[] => [
  ...listProjectTypeMains().filter((type) => type !== ANALYTICS_TYPE),
  ANALYTICS_TYPE,
];

/**
 * What differs between project types in the main process (plan 95a).
 * ProjectsService calls it on create, read, connection change, clone and
 * import; it picks the dbt or Analytics behaviour from the project's type.
 */
export default class ProjectTypesService {
  /** Write a new project's files. Runs before the project is saved. */
  static async scaffold(type: ProjectType, input: ScaffoldInput) {
    await mainOf(type).scaffold(input);
  }

  /** The project connection was set or changed (dbt: profiles.yml). */
  static async onConnectionChanged(project: Project) {
    await mainOf(getProjectType(project)).onConnectionChanged(project);
  }

  /** Fields read from the project's own config files on every read. */
  static async readConnectionFiles(
    project: Project,
  ): Promise<Partial<Project>> {
    return mainOf(getProjectType(project)).readConnectionFiles(project);
  }

  /**
   * The type of an existing folder (clone, import) and the project root in
   * it: a folder with dbt_project.yml (at the root or below) is dbt, any
   * other folder is Analytics. Projects have no marker file (plan 95a, D1).
   */
  static async detectType(
    folder: string,
  ): Promise<{ type: ProjectType; root: string }> {
    const order = detectOrder();
    const roots = await Promise.all(
      order.map((type) => mainOf(type).detectRoot(folder)),
    );
    const index = roots.findIndex((root) => !!root);
    return index === -1
      ? { type: order[order.length - 1], root: folder }
      : { type: order[index], root: roots[index] as string };
  }

  /**
   * The saved connection of a project was edited: its type updates what
   * the project's own files say about it (dbt: profiles.yml). A type that
   * keeps nothing about the connection in the project has nothing to do.
   */
  static async onConnectionEdited(
    project: Project,
    connection: ConnectionInput,
  ): Promise<{ success: boolean; errors: string[] }> {
    return (
      (await mainOf(getProjectType(project)).onConnectionEdited?.(
        project,
        connection,
      )) ?? { success: true, errors: [] }
    );
  }

  /**
   * The project root inside an unpacked archive: the first type that finds
   * one of its projects there, else null.
   */
  static async findInArchive(extractedFolder: string): Promise<string | null> {
    const roots = await Promise.all(
      detectOrder().map(
        async (type) =>
          (await mainOf(type).findInArchive?.(extractedFolder)) ?? null,
      ),
    );
    return roots.find((root) => !!root) ?? null;
  }

  /**
   * What a cloned repository holds: the first type that recognizes it says
   * where the project is and which connection its files describe.
   */
  static async readCloned(folder: string): Promise<ClonedProject | null> {
    const found = await Promise.all(
      detectOrder().map(
        async (type) => (await mainOf(type).readCloned?.(folder)) ?? null,
      ),
    );
    return found.find((cloned) => !!cloned) ?? null;
  }

  /** The name a cloned project of `type` gets, or undefined for the repository's. */
  static async nameForClone(
    type: ProjectType,
    projectPath: string,
    repositoryName: string,
  ): Promise<string | undefined> {
    return mainOf(type).nameForClone?.(projectPath, repositoryName);
  }

  /** Whether a folder can be imported as a project of `type`, and under which name. */
  static async inspectImported(
    type: ProjectType,
    projectPath: string,
  ): Promise<{ errors: string[]; name?: string }> {
    return (
      (await mainOf(type).inspectImported?.(projectPath)) ?? { errors: [] }
    );
  }

  /** An imported or cloned project has its final name; before it is saved. */
  static async prepareImported(type: ProjectType, imported: ImportedProject) {
    await mainOf(type).prepareImported?.(imported);
  }

  /** The same, after the project was saved. */
  static async finishImported(type: ProjectType, imported: ImportedProject) {
    await mainOf(type).finishImported?.(imported);
  }
}

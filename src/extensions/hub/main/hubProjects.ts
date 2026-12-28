import fs from 'fs';
import path from 'path';
import AdmZip from 'adm-zip';
import { ProjectsService } from '../../../extensionApi/studioMain/projectsService';
import type { Project } from '../../../extensionApi/studioMain/types';
import type {
  CreateHubProjectRequest,
  HubProduct,
  HubProductType,
} from '../shared/hubTypes';
import { countHubProductUse, getHubProduct } from './hubCatalog';
import { download, downloadTo, resolveInside } from './hubDownload';

const assertNewFolder = async (folder: string): Promise<void> => {
  const files = await fs.promises.readdir(folder).catch((error) => {
    if (error.code === 'ENOENT') return [];
    throw error;
  });
  if (files.length > 0) {
    throw new Error(
      `The folder ${folder} already exists and isn't empty. Choose another project name or location.`,
    );
  }
};

// What stays behind is logged only: the user has to see how creating the
// project itself went.
const logCleanupError = (error: unknown) => {
  // eslint-disable-next-line no-console
  console.error('[Hub] Could not clean up:', error);
};

/**
 * Runs `create`, which fills the folder and saves the project in Studio. When
 * it fails, neither the folder nor the project stays.
 */
const createInNewFolder = async (
  folder: string,
  create: () => Promise<Project>,
): Promise<Project> => {
  // Again: something may have come into it during the download.
  await assertNewFolder(folder);
  const savedBefore = (await ProjectsService.loadProjects()).map(
    ({ id }) => id,
  );
  try {
    return await create();
  } catch (error) {
    // The folder was new or empty, so everything in it is from `create`.
    await fs.promises
      .rm(folder, { recursive: true, force: true })
      .catch(logCleanupError);
    try {
      // A dbt project may be in a subfolder of its repository.
      const saved = (await ProjectsService.loadProjects()).find(
        (project) =>
          !savedBefore.includes(project.id) &&
          `${project.path}${path.sep}`.startsWith(`${folder}${path.sep}`),
      );
      if (saved) await ProjectsService.removeProjectFromList(saved.id);
    } catch (cleanupError) {
      logCleanupError(cleanupError);
    }
    throw error;
  }
};

type CreateProject = (
  product: HubProduct,
  projectPath: string,
  connectionId?: string,
) => Promise<Project>;

// Each one downloads first and creates the project after that, so a failed
// download leaves nothing behind.

const createFromPipeline: CreateProject = async (
  product,
  projectPath,
  connectionId,
) => {
  const target = resolveInside(
    path.join(projectPath, 'rosetta', 'pipelines'),
    product.fileName ?? `${product.id}.yml`,
  );
  const content = await (await download(product.download.url)).text();

  return createInNewFolder(projectPath, async () => {
    const project = await ProjectsService.addProject(
      projectPath,
      connectionId,
      true,
      'dbt',
    );
    await fs.promises.mkdir(path.dirname(target), { recursive: true });
    await fs.promises.writeFile(target, content);
    return project;
  });
};

const createFromDataset: CreateProject = async (
  product,
  projectPath,
  connectionId,
) => {
  // Next to the project, so on the same drive: the files are moved from there,
  // and a large dataset never takes its space twice.
  const parentFolder = path.dirname(projectPath);
  await fs.promises.mkdir(parentFolder, { recursive: true });
  const downloaded = await fs.promises.mkdtemp(
    path.join(parentFolder, '.rosetta-hub-'),
  );
  const files = product.download.files ?? [];
  try {
    // eslint-disable-next-line no-restricted-syntax
    for (const file of files) {
      const target = resolveInside(downloaded, file.path);
      // eslint-disable-next-line no-await-in-loop
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      // eslint-disable-next-line no-await-in-loop
      await downloadTo(file.url, target);
    }

    return await createInNewFolder(projectPath, async () => {
      const project = await ProjectsService.addProject(
        projectPath,
        connectionId,
        true,
        'analytics',
      );
      // eslint-disable-next-line no-restricted-syntax
      for (const file of files) {
        const target = resolveInside(path.join(projectPath, 'data'), file.path);
        // eslint-disable-next-line no-await-in-loop
        await fs.promises.mkdir(path.dirname(target), { recursive: true });
        // eslint-disable-next-line no-await-in-loop
        await fs.promises.rename(resolveInside(downloaded, file.path), target);
      }
      return project;
    });
  } finally {
    await fs.promises
      .rm(downloaded, { recursive: true, force: true })
      .catch(logCleanupError);
  }
};

const createFromProject: CreateProject = async (
  product,
  projectPath,
  connectionId,
) => {
  const archive = await (await download(product.download.url)).arrayBuffer();
  const files = new AdmZip(Buffer.from(archive))
    .getEntries()
    .filter((entry) => !entry.isDirectory)
    .map((entry) => ({
      // GitHub puts everything in one folder named after the commit.
      target: resolveInside(
        projectPath,
        entry.entryName.split('/').slice(1).join('/'),
      ),
      entry,
    }));

  return createInNewFolder(projectPath, async () => {
    // eslint-disable-next-line no-restricted-syntax
    for (const { target, entry } of files) {
      // eslint-disable-next-line no-await-in-loop
      await fs.promises.mkdir(path.dirname(target), { recursive: true });
      // eslint-disable-next-line no-await-in-loop
      await fs.promises.writeFile(target, entry.getData());
    }

    // The same as for a cloned repository: finds out the project's type and
    // puts its new name into its files.
    return ProjectsService.addProjectFromVCS({
      path: projectPath,
      name: path.basename(projectPath),
      connectionId,
    });
  });
};

const CREATE: Record<HubProductType, CreateProject> = {
  pipeline: createFromPipeline,
  dataset: createFromDataset,
  project: createFromProject,
};

export const createProjectFromHub = async ({
  productId,
  projectPath,
  connectionId,
}: CreateHubProjectRequest): Promise<Project> => {
  await assertNewFolder(projectPath);
  // Asked from the Hub again, so the window cannot say what is downloaded.
  const product = await getHubProduct(productId);
  const project = await CREATE[product.type](
    product,
    projectPath,
    connectionId,
  );
  countHubProductUse(product.id);
  return project;
};

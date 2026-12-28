/* eslint-disable no-restricted-syntax, no-await-in-loop */
import path from 'path';
import fs from 'fs';
import os from 'os';
import { dialog, net, IncomingMessage } from 'electron';
import AdmZip from 'adm-zip';
import * as tar from 'tar';
import { DataBase, Project, Table } from '../../types/backend';
import {
  createNewFile,
  createNewFolder,
  asyncCreateNewFolder,
  copyPath,
  createZipArchive,
  deleteDirectory,
  deleteItem,
  getDirectoryStructure,
  readFileContent,
  saveFileContent,
  searchInFiles,
} from '../utils/fileHelper';
import databaseStore from '../database';
import {
  getConnector,
  sanitizeForStorage,
} from '../../connections/registry.main';
import {
  defaultTemplateItems,
  getProjectType,
  getProjectTypeDefinition,
} from '../../shared/projectTypes';
import type { ProjectType } from '../../types/projectTypes';
import SettingsService from './settings.service';
import ProjectTypesService from './projectTypes.service';
import ConnectorsService from './connectors.service';
import MainDatabaseService from './mainDatabase.service';
import { emitFileDidSave } from '../../extensionHost/main/fileEvents.main';

export default class ProjectsService {
  // Mirrors loadProjects()'s join against raw store state — used inside
  // transactions where the raw (un-joined) DataBase is all that's available.
  private static joinProjects(
    db: Pick<DataBase, 'projects' | 'connections'>,
  ): Project[] {
    return db.projects.map((p) => ({
      ...p,
      connection: db.connections.find((c) => c.id === p.connectionId)
        ?.connection,
    }));
  }

  static async loadProjects(): Promise<Project[]> {
    const { projects, connections } = await databaseStore.getSnapshot();

    return projects.map((project) => ({
      ...project,
      connection: connections.find(
        (connection) => connection.id === project.connectionId,
      )?.connection,
    }));
  }

  static async getProject(id?: string): Promise<Project | undefined> {
    const projects = await this.loadProjects();
    const project = projects.find((p) => p.id === id);
    if (project) {
      await this.updateProject({
        ...project,
        lastOpenedAt: Date.now(),
      });
      // The project type reads its own config files (dbt: profiles.yml and
      // main.conf for rosettaConnection / dbtConnection) without
      // regenerating them
      try {
        const fromFiles =
          await ProjectTypesService.readConnectionFiles(project);
        return { ...project, ...fromFiles };
      } catch {
        // If parsing fails, return project without these properties
        return project;
      }
    }
    return undefined;
  }

  static async getSelectedProject(): Promise<Project | undefined> {
    const selected = await databaseStore.getField('selectedProject');
    try {
      const project = await this.getProject(selected?.id);
      if (!project) {
        await databaseStore.updateField('selectedProject', () => undefined);
        return undefined;
      }
      return project;
    } catch (err) {
      // If loading the project or its configuration fails, clear selection
      await databaseStore.updateField('selectedProject', () => undefined);
      return undefined;
    }
  }

  static async saveProjects(projects: Project[]) {
    projects.forEach((project) => sanitizeForStorage(project));
    await databaseStore.updateField('projects', () => projects);
  }

  static async addProject(
    projectPath: string,
    connectionId?: string,
    createTemplateFolders?: boolean,
    type?: ProjectType,
    include?: string[],
  ) {
    const projects = await this.loadProjects();
    const name = path.basename(projectPath);
    const projectType = getProjectType({ type });
    // Callers from before project types send only createTemplateFolders
    const items =
      include ??
      (createTemplateFolders ? defaultTemplateItems(projectType) : []);

    const project: Project = {
      id: Date.now().toString(),
      name,
      createdAt: new Date().toISOString(),
      path: projectPath,
      type: projectType,
      isExtracted: false,
      connectionId,
      createTemplateFolders,
    };

    sanitizeForStorage(project);
    await ProjectTypesService.scaffold(projectType, {
      projectPath: project.path,
      name: project.name,
      include: items,
      connectionId,
    });
    projects.push(project);
    await this.saveProjects(projects);

    // If connection is selected, let the type write its config files
    // (dbt: profiles.yml and rosetta/main.conf)
    if (connectionId) {
      await ProjectTypesService.onConnectionChanged(project);
    }

    return (await this.getProject(project.id)) ?? project;
  }

  static async addProjectFromVCS({
    path: folder,
    name,
    connectionId,
  }: {
    path: string;
    name: string;
    connectionId?: string;
  }) {
    // A repository with dbt_project.yml is a dbt project, also when that is
    // in a subfolder; any other repo is an Analytics project
    const { type, root: projectPath } =
      await ProjectTypesService.detectType(folder);

    // The type may name the project itself and write the name into its own
    // files (dbt: the repository's name, in dbt_project.yml).
    const newName =
      (await ProjectTypesService.nameForClone(type, projectPath, name)) ?? name;

    const projects = await this.loadProjects();

    // Check if project name already exists and make it unique if needed
    let finalProjectName = newName;
    const isNameTaken = (projectName: string) =>
      projects.some((p) => p.name === projectName && p.path !== projectPath);

    while (isNameTaken(finalProjectName)) {
      // Generate a random 6-digit number
      const randomNumber = Math.floor(100000 + Math.random() * 900000);
      finalProjectName = `${newName}_${randomNumber}`;
    }

    if (finalProjectName !== newName) {
      // eslint-disable-next-line no-console
      console.log(
        `Project name changed from "${newName}" to "${finalProjectName}" to avoid conflict`,
      );
    }

    const project: Project = {
      id: Date.now().toString(),
      name: finalProjectName,
      createdAt: new Date().toISOString(),
      path: projectPath,
      type,
      isExtracted: false,
      connectionId,
    };

    sanitizeForStorage(project);

    // The type's own files for a project that came from outside Studio
    // (dbt: the Rosetta main.conf, the profile name in profiles.yml).
    const imported = {
      projectPath,
      name: finalProjectName,
      source: 'clone' as const,
      hasConnection: !!connectionId,
    };
    await ProjectTypesService.prepareImported(type, imported);

    projects.push(project);
    await this.saveProjects(projects);

    // If connection is selected, let the type write its config files
    if (connectionId) {
      await ProjectTypesService.onConnectionChanged(project);
    }
    await ProjectTypesService.finishImported(type, imported);

    return project;
  }

  static async detectFileType(
    filePath: string,
  ): Promise<'folder' | 'zip' | 'tar'> {
    const stats = await fs.promises.stat(filePath);

    if (stats.isDirectory()) {
      return 'folder';
    }

    const ext = path.extname(filePath).toLowerCase();
    if (ext === '.zip') return 'zip';
    if (ext === '.tar' || ext === '.tgz' || filePath.endsWith('.tar.gz'))
      return 'tar';

    throw new Error(
      'Unsupported file type. Please select a folder, ZIP, or TAR file.',
    );
  }

  static async extractCompressedFile(filePath: string): Promise<string> {
    const fileType = await this.detectFileType(filePath);
    const extractPath = path.join(os.tmpdir(), `dbt-extract-${Date.now()}`);

    // Create extraction directory
    await fs.promises.mkdir(extractPath, { recursive: true });

    try {
      switch (fileType) {
        case 'zip':
          return await this.extractZip(filePath, extractPath);
        case 'tar':
          return await this.extractTar(filePath, extractPath);
        default:
          throw new Error('Unsupported file type');
      }
    } catch (error) {
      // Clean up extraction directory on error
      try {
        await fs.promises.rm(extractPath, { recursive: true, force: true });
      } catch (cleanupError) {
        // eslint-disable-next-line no-console
        console.error('Failed to clean up extraction directory:', cleanupError);
      }
      throw error;
    }
  }

  static async extractZip(
    filePath: string,
    extractPath: string,
  ): Promise<string> {
    const zip = new AdmZip(filePath);
    zip.extractAllTo(extractPath, true);

    // Find the project directory (could be nested)
    const projectDir = await ProjectTypesService.findInArchive(extractPath);
    if (!projectDir) {
      throw new Error('No valid dbt project found in the ZIP file');
    }

    return projectDir;
  }

  static async extractTar(
    filePath: string,
    extractPath: string,
  ): Promise<string> {
    await tar.extract({
      file: filePath,
      cwd: extractPath,
    });

    // Find the project directory (could be nested)
    const projectDir = await ProjectTypesService.findInArchive(extractPath);
    if (!projectDir) {
      throw new Error('No valid dbt project found in the TAR file');
    }

    return projectDir;
  }

  static async importProjectFromFolder(): Promise<Project> {
    const { projectsDirectory } = await SettingsService.loadSettings();
    const result = await dialog.showOpenDialog({
      properties: ['openFile', 'openDirectory'],
      filters: [
        { name: 'All Supported', extensions: ['*'] },
        { name: 'Folders', extensions: [''] },
        { name: 'ZIP Files', extensions: ['zip'] },
        { name: 'TAR Files', extensions: ['tar', 'tar.gz', 'tgz'] },
      ],
      defaultPath: projectsDirectory,
    });

    if (result.canceled || result.filePaths.length === 0) {
      throw new Error('No file or folder selected');
    }

    const selectedPath = result.filePaths[0];
    let projectPath: string = '';
    let isExtracted = false;

    try {
      // Handle compressed files
      const fileType = await this.detectFileType(selectedPath);
      if (fileType === 'folder') {
        projectPath = selectedPath;
      } else {
        projectPath = await this.extractCompressedFile(selectedPath);
        isExtracted = true;
      }

      // A folder with dbt_project.yml (at the root or nested) is a dbt
      // project; any other folder imports as an Analytics project
      const detected = await ProjectTypesService.detectType(projectPath);
      projectPath = detected.root;

      // The type checks the folder, and may name the project itself (dbt:
      // from dbt_project.yml when the folder's name says nothing)
      const inspection = await ProjectTypesService.inspectImported(
        detected.type,
        projectPath,
      );
      if (inspection.errors.length > 0) {
        throw new Error(
          `Invalid ${getProjectTypeDefinition(detected.type).label}: ${inspection.errors.join(', ')}`,
        );
      }

      // Use the folder name as the primary source
      const folderName = path.basename(projectPath);
      const projectName = inspection.name ?? folderName.replace(/-/g, '_');

      const projects = await this.loadProjects();

      const resolvedProjectPath = (() => {
        try {
          return fs.realpathSync(projectPath);
        } catch {
          return projectPath;
        }
      })();
      const alreadyImported = projects.find((p) => {
        if (!p.path || !fs.existsSync(p.path)) return false;
        try {
          return fs.realpathSync(p.path) === resolvedProjectPath;
        } catch {
          return p.path === projectPath;
        }
      });
      if (alreadyImported) {
        throw new Error(
          `This project is already imported as "${alreadyImported.name}". Remove it from Studio first before re-importing.`,
        );
      }

      // Check if project name already exists and make it unique if needed
      let finalProjectName = projectName;
      const isNameTaken = (name: string) =>
        projects.some((p) => p.name === name && p.path !== projectPath);

      while (isNameTaken(finalProjectName)) {
        // Generate a random 6-digit number
        const randomNumber = Math.floor(100000 + Math.random() * 900000);
        finalProjectName = `${projectName}_${randomNumber}`;
      }

      if (finalProjectName !== projectName) {
        // eslint-disable-next-line no-console
        console.log(
          `Project name changed from "${projectName}" to "${finalProjectName}" to avoid conflict`,
        );
      }

      const newProject: Project = {
        id: Date.now().toString(),
        name: finalProjectName,
        createdAt: new Date().toISOString(),
        path: projectPath,
        type: detected.type,
        isExtracted,
      };

      // The type's own files for a project that came from outside Studio
      // (dbt: the name in dbt_project.yml, the Rosetta main.conf, the
      // profile name in profiles.yml)
      const imported = {
        projectPath,
        name: finalProjectName,
        source: 'folder' as const,
        hasConnection: false,
      };
      await ProjectTypesService.prepareImported(detected.type, imported);

      projects.push(newProject);
      await this.saveProjects(projects);

      await ProjectTypesService.finishImported(detected.type, imported);

      return newProject;
    } catch (error) {
      // Clean up extracted files if there was an error
      if (
        typeof projectPath !== 'undefined' &&
        typeof projectPath === 'string' &&
        isExtracted &&
        projectPath.startsWith(os.tmpdir())
      ) {
        try {
          await fs.promises.rm(projectPath, { recursive: true, force: true });
        } catch (cleanupError) {
          // eslint-disable-next-line no-console
          console.error('Failed to clean up extracted files:', cleanupError);
        }
      }
      throw error;
    }
  }

  static async updateProject(project: Project) {
    // `projects` (the full list) and `selectedProject` (a denormalized copy
    // of one entry) must move together — updating them as two separate
    // writes could leave selectedProject pointing at data inconsistent with
    // the list if anything failed or interleaved in between.
    const { updatedProject, connectionChanged, projects } =
      await databaseStore.transaction<{
        updatedProject: Project | null;
        connectionChanged: boolean;
        projects: Project[] | null;
      }>((db) => {
        // Mirrors loadProjects()'s join so the persisted array keeps the
        // same (denormalized but harmless — always re-derived on next
        // read) shape it always has.
        const joinedProjects = this.joinProjects(db);
        const index = joinedProjects.findIndex((p) => p.id === project.id);
        if (index === -1) {
          return {
            db,
            result: {
              updatedProject: null,
              connectionChanged: false,
              projects: null,
            },
          };
        }

        const oldConnectionId = joinedProjects[index].connectionId;
        const newConnectionId = project.connectionId;
        const merged = sanitizeForStorage({
          ...joinedProjects[index],
          ...project,
        });
        joinedProjects[index] = merged;

        return {
          db: {
            ...db,
            projects: joinedProjects,
            selectedProject: merged,
          },
          result: {
            updatedProject: merged,
            connectionChanged: oldConnectionId !== newConnectionId,
            projects: joinedProjects,
          },
        };
      });

    if (!updatedProject) return null;

    // Only regenerate config files if the connection changed
    // This is a full regeneration because it's switching to a different connection
    if (connectionChanged && project.connectionId) {
      await ProjectTypesService.onConnectionChanged(updatedProject);
    }

    return projects;
  }

  static async deleteProject(id: string) {
    const projects = await this.loadProjects();
    const projectToDelete = projects.find((p) => p.id === id);
    if (!projectToDelete) return false;

    if (projectToDelete.path) {
      try {
        deleteDirectory(projectToDelete.path);
      } catch (error) {
        // eslint-disable-next-line no-console
        console.error(
          '[ProjectsService] Failed to delete project directory:',
          error,
        );
      }
    }

    // Both the list and the (possibly now-dangling) selection move together
    // in one write — see updateProject for why that matters.
    await databaseStore.transaction((db) => {
      const remaining = this.joinProjects(db).filter((p) => p.id !== id);
      remaining.forEach((p) => sanitizeForStorage(p));
      return {
        db: {
          ...db,
          projects: remaining,
          selectedProject:
            db.selectedProject?.id === id ? undefined : db.selectedProject,
        },
        result: undefined,
      };
    });

    // Only clean up AI chats after the project deletion is persisted.
    try {
      const projectIdNum = parseInt(id, 10);
      if (!Number.isNaN(projectIdNum)) {
        await MainDatabaseService.deleteConversationsByProject(projectIdNum);
      }
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[ProjectsService] Failed to clean up AI chats:', error);
    }

    return true;
  }

  // Removes a project from Studio's known-projects list without touching
  // its folder on disk — unlike deleteProject, which also deletes the
  // folder and the project's AI chat history.
  static async removeProjectFromList(id: string) {
    const projects = await this.loadProjects();
    const projectToRemove = projects.find((p) => p.id === id);
    if (!projectToRemove) return false;

    await databaseStore.transaction((db) => {
      const remaining = this.joinProjects(db).filter((p) => p.id !== id);
      remaining.forEach((p) => sanitizeForStorage(p));
      return {
        db: {
          ...db,
          projects: remaining,
          selectedProject:
            db.selectedProject?.id === id ? undefined : db.selectedProject,
        },
        result: undefined,
      };
    });

    return true;
  }

  static async getProjectPath(name: string) {
    return path.join(
      (await SettingsService.loadSettings()).projectsDirectory,
      name,
    );
  }

  static async getDirectoryStructure(body: { path: string }) {
    return getDirectoryStructure(body.path);
  }

  static readFileContent(filePath: string) {
    return readFileContent(filePath);
  }

  static searchInFiles(body: {
    path: string;
    query: string;
    caseSensitive?: boolean;
    useRegex?: boolean;
  }) {
    return searchInFiles(body.path, body.query, {
      caseSensitive: body.caseSensitive,
      useRegex: body.useRegex,
    });
  }

  static async saveFileContent(filePath: string, content: string) {
    await saveFileContent(filePath, content);
    // Lets extensions react to the save (post-save hook).
    emitFileDidSave(filePath, 'user');
    return true;
  }

  // Throws when `name` is already taken in `parentPath` by a file or folder.
  // Used by the user-facing create file/folder flow so a name clash is
  // reported instead of silently doing nothing (a file and a folder cannot
  // share a name in the same directory).
  private static assertNameAvailable(parentPath: string, name: string) {
    const targetPath = path.join(parentPath, name);
    if (!fs.existsSync(targetPath)) return;
    const kind = fs.statSync(targetPath).isDirectory() ? 'folder' : 'file';
    throw new Error(
      `A ${kind} named "${name}" already exists in this location.`,
    );
  }

  // User-facing folder creation (New Folder modal). Awaits the mkdir so
  // failures reach the caller, and rejects on a name clash.
  static async createFolder({
    filePath,
    name,
  }: {
    filePath: string;
    name: string;
  }) {
    this.assertNameAvailable(filePath, name);
    await asyncCreateNewFolder(filePath, name);
  }

  // Awaitable counterpart to createFolder — use when the folder must exist
  // on disk before a subsequent write into it (e.g. writing a file right
  // after creating its parent directory).
  static async createFolderAsync({
    filePath,
    name,
  }: {
    filePath: string;
    name: string;
  }) {
    await asyncCreateNewFolder(filePath, name);
  }

  static copyPath({ source, target }: { source: string; target: string }) {
    copyPath(source, target);
  }

  static async deleteItem({ filePath }: { filePath: string }) {
    await deleteItem(filePath);
  }

  static createFile({
    filePath,
    name,
    content,
  }: {
    filePath: string;
    name: string;
    content?: string;
  }): string | undefined {
    this.assertNameAvailable(filePath, name);
    return createNewFile(filePath, name, content);
  }

  static async renamePath({
    path: source,
    newName,
  }: {
    path: string;
    newName: string;
  }): Promise<string> {
    const { renamePath } = await import('../utils/fileHelper');
    return renamePath(source, newName);
  }

  static async selectProject({ projectId }: { projectId: string }) {
    const project = await this.getProject(projectId);
    await databaseStore.updateField('selectedProject', () => project);
  }

  static async extractSchema(project: Project): Promise<Table[]> {
    if (!project.connectionId) {
      throw new Error('No database connection configured for this project');
    }

    const conn = await ConnectorsService.getConnectionById(
      project.connectionId!,
    );

    if (!conn) {
      throw new Error(`Connection with id ${project.connectionId} not found`);
    }

    const { connection } = conn;

    if (!connection.type) {
      throw new Error(
        'Database connection type is not defined. Please reconfigure your connection.',
      );
    }

    const connector = getConnector(connection.type);
    if (!connector) {
      throw new Error(
        `Unsupported connection type: "${(connection as any).type}"`,
      );
    }

    // Today's key names: user and password by connection name, token and keyfile by project name.
    const projectKeyed = ['token', 'bigquery'];
    const resolved = await connector.resolveSecrets(connection, (key) =>
      projectKeyed.includes(key) ? project.name : connection.name,
    );
    return connector.extractProjectSchema(resolved);
  }

  static async updateQuery({
    projectId,
    query,
  }: {
    projectId: string;
    query: string;
  }): Promise<void> {
    await databaseStore.updateField('queries', (current) => ({
      ...(current ?? {}),
      [projectId]: query,
    }));
  }

  static async getQuery(project: Project): Promise<string> {
    const queries = await databaseStore.getField('queries');
    return queries?.[project.id] ?? '';
  }

  static zipDirectory = async (sourcePath: string) => {
    const project = await this.getSelectedProject();
    if (!fs.existsSync(sourcePath) || !project) {
      throw new Error('Source directory does not exist');
    }
    const lastDirName = path.basename(sourcePath);

    const { filePath: zipFilePath } = await dialog.showSaveDialog({
      title: 'Save Zipped Folder',
      defaultPath: path.join(project.path, `${lastDirName}.zip`),
      filters: [
        { name: 'ZIP Archives', extensions: ['zip'] },
        { name: 'All Files', extensions: ['*'] },
      ],
      properties: ['createDirectory', 'showOverwriteConfirmation'],
    });

    if (!zipFilePath) return { cancelled: true };

    await createZipArchive(sourcePath, zipFilePath);
    return { success: true, filePath: zipFilePath };
  };

  static async chooseDir(_path: string) {
    const result = await dialog.showOpenDialog({
      defaultPath: _path,
      properties: ['openDirectory'],
    });

    return result.canceled ? 'false' : result.filePaths[0];
  }

  static downloadSeed = async ({
    objectUrl,
    project,
  }: {
    objectUrl: string;
    project: Project;
  }) => {
    // create seeds folder if missing
    const seedFolder = path.join(project.path, 'seeds');
    if (!fs.existsSync(seedFolder)) {
      createNewFolder(project.path, 'seeds');
    }
    const downloadRequest = net.request(objectUrl);
    const response: IncomingMessage = await new Promise((resolve, reject) => {
      downloadRequest.on('response', resolve);
      downloadRequest.on('error', reject);
      downloadRequest.end();
    });
    if (response.statusCode !== 200) {
      throw new Error(`Download seed error ${response.statusCode}`);
    }
    const filename: string = path.basename(new URL(objectUrl).pathname);
    const savePath = path.join(seedFolder, filename);
    const fileStream = fs.createWriteStream(savePath);
    // Pipe stream manually with async control
    await new Promise<void>((resolve, reject) => {
      response.on('data', (chunk) => fileStream.write(chunk));
      response.on('end', () => {
        fileStream.end();
        resolve();
      });
      response.on('error', (err: Error) => {
        fileStream.destroy();
        reject(err);
      });
      fileStream.on('error', reject);
    });
    return { success: true, filePath: savePath, filename };
  };

  /**
   * Extract env_var references from a project's profiles.yml
   */
}

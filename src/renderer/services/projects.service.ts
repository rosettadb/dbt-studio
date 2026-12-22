import { client } from '../config/client';
import {
  notifySavedContentChanged,
  runWillSaveParticipants,
  type FileSaveReason,
} from '../../extensionHost/renderer/documents.renderer';
import {
  GenerateDashboardResponseType,
  ConnectionInput,
  FileNode,
  FileSearchResponse,
  Project,
  Table,
  EnhanceModelResponseType,
  CliProcessEnvironment,
} from '../../types/backend';
import type { ProjectType } from '../../types/projectTypes';
import type { NewProjectLink } from '../../types/ipc';

export const getProjects = async (): Promise<Project[]> => {
  const { data } = await client.get<Project[]>('project:list');
  return data;
};

/** The website link that waits to start a new project, once. */
export const takeNewProjectLink = async (): Promise<NewProjectLink | null> => {
  const { data } = await client.get<NewProjectLink | null>(
    'project:takeNewProjectLink',
  );
  return data;
};

export const subscribeToNewProjectLinks = (onLink: () => void) =>
  window.electron.ipcRenderer.on('project:newProjectLinkReceived', () =>
    onLink(),
  );

export const getProjectById = async (body: {
  id: string;
}): Promise<Project | undefined> => {
  const { data } = await client.post<{ id: string }, Project | undefined>(
    'project:get',
    body,
  );
  return data;
};

type AddProjectBody = {
  name: string;
  connectionId?: string;
  createTemplateFolders?: boolean;
  type?: ProjectType;
  /** Ids of the project type's template items to create. */
  include?: string[];
};

export const addProject = async (body: AddProjectBody): Promise<Project> => {
  const { data } = await client.post<AddProjectBody, Project>(
    'project:add',
    body,
  );
  return data;
};

export const addProjectFromVCS = async (body: {
  name: string;
  path: string;
  connectionId?: string;
}): Promise<Project> => {
  const { data } = await client.post<
    {
      name: string;
      path: string;
      connectionId?: string;
    },
    Project
  >('project:addFromVCS', body);
  return data;
};

export const addProjectFromFolder = async (): Promise<Project> => {
  const { data } = await client.get<Project>('project:addFromFolder');
  return data;
};

export const updateProject = async (body: Project): Promise<Project> => {
  const { data } = await client.post<Project, Project>('project:update', body);
  return data;
};

export const updateProjectQuery = async (body: {
  projectId: string;
  query: string;
}): Promise<void> => {
  await client.post<{ projectId: string; query: string }>(
    'project:updateQuery',
    body,
  );
};

export const getQuery = async (body: Project): Promise<string> => {
  const { data } = await client.post<Project, string>('project:getQuery', body);
  return data;
};

export const deleteProject = async (body: { id: string }): Promise<boolean> => {
  const { data } = await client.post<{ id: string }, boolean>(
    'project:delete',
    body,
  );
  return data;
};

export const removeProjectFromList = async (body: {
  id: string;
}): Promise<boolean> => {
  const { data } = await client.post<{ id: string }, boolean>(
    'project:removeFromList',
    body,
  );
  return data;
};

export const loadProjectDirectory = async (body: {
  path: string;
}): Promise<FileNode> => {
  const { data } = await client.post<{ path: string }, FileNode>(
    'project:getDirectory',
    body,
  );
  return data;
};

export const getFileContent = async (body: {
  path: string;
}): Promise<string> => {
  const { data } = await client.post<{ path: string }, string>(
    'project:readFile',
    body,
  );
  return data;
};

export const searchInFiles = async (body: {
  path: string;
  query: string;
  caseSensitive?: boolean;
  useRegex?: boolean;
}): Promise<FileSearchResponse> => {
  const { data } = await client.post<
    {
      path: string;
      query: string;
      caseSensitive?: boolean;
      useRegex?: boolean;
    },
    FileSearchResponse
  >('project:searchInFiles', body);
  return data;
};

/**
 * Writes a project file. This is the one way a file is saved from the
 * window, so it is where the pre-save hooks run: extensions may change the
 * content before it is written (docs/extensions/GUIDE.md). Resolves with
 * the content that was written.
 */
export const saveDocument = async (
  body: { path: string; content: string },
  options: { reason?: FileSaveReason } = {},
): Promise<{ saved: boolean; content: string }> => {
  const content = await runWillSaveParticipants({
    path: body.path,
    content: body.content,
    reason: options.reason ?? 'programmatic',
  });
  const { data } = await client.post<
    { path: string; content: string },
    boolean
  >('project:updateFile', { path: body.path, content });
  // A hook changed what was written: an open tab must show what is on disk.
  if (content !== body.content) notifySavedContentChanged(body.path, content);
  return { saved: data, content };
};

export const saveFileContent = async (
  body: {
    path: string;
    content: string;
    reason?: FileSaveReason;
  },
  options: { reason?: FileSaveReason } = {},
): Promise<boolean> => {
  const { saved } = await saveDocument(
    { path: body.path, content: body.content },
    { reason: options.reason ?? body.reason },
  );
  return saved;
};

export const getProjectPath = async (body: {
  name: string;
}): Promise<string> => {
  const { data } = await client.post<{ name: string }, string>(
    'project:getPath',
    body,
  );
  return data;
};

export const configureConnection = async (body: {
  id: string;
  connection: ConnectionInput;
}): Promise<void> => {
  await client.post<{ id: string; connection: ConnectionInput }, Project>(
    'project:configureConnection',
    body,
  );
};

export const postRosettaDBTCopy = async (body: Project): Promise<void> => {
  const { data } = await client.post<Project>(
    'project:postRosettaDBTCopy',
    body,
  );
  return data;
};

export const extractSchema = async (body: Project): Promise<Table[]> => {
  const { data } = await client.post<Project, Table[]>(
    'project:extractSchema',
    body,
  );
  return data;
};

export const extractSchemaFromModelYaml = async (
  body: Project,
): Promise<Table[]> => {
  const { data } = await client.post<Project, Table[]>(
    'project:extractSchemaFromModelYaml',
    body,
  );
  return data;
};

export const createFile = async (body: {
  filePath: string;
  name: string;
  content?: string;
}): Promise<string | undefined> => {
  const { data } = await client.post<
    {
      filePath: string;
      name: string;
      content?: string;
    },
    string | undefined
  >('project:createFile', body);
  return data;
};

// User-facing folder creation: resolves once the folder exists on disk and
// rejects if the name is already taken by a file or folder.
export const createFolder = async (body: {
  filePath: string;
  name: string;
}): Promise<void> => {
  const { data } = await client.post<{
    filePath: string;
    name: string;
  }>('project:createFolder', body);
  return data;
};

// Awaitable counterpart to createFolder — resolves only once the folder
// actually exists on disk, safe to use right before writing a file into it.
export const createFolderAsync = async (body: {
  filePath: string;
  name: string;
}): Promise<void> => {
  const { data } = await client.post<{
    filePath: string;
    name: string;
  }>('project:createFolderAsync', body);
  return data;
};

export const copyPath = async (body: {
  source: string;
  target: string;
}): Promise<void> => {
  const { data } = await client.post<{
    source: string;
    target: string;
  }>('project:copyPath', body);
  return data;
};

export const deleteItem = async (body: { filePath: string }): Promise<void> => {
  const { data } = await client.post<{
    filePath: string;
  }>('project:deleteItem', body);
  return data;
};

export const renamePath = async (body: {
  path: string;
  newName: string;
}): Promise<string> => {
  const { data } = await client.post<
    {
      path: string;
      newName: string;
    },
    string
  >('project:renamePath', body);
  return data;
};

export const selectProject = async (body: {
  projectId: string;
}): Promise<void> => {
  await client.post<{ projectId: string }>('project:select', body);
};

export const getSelectedProject = async (): Promise<Project | undefined> => {
  const { data } = await client.get<Project | undefined>('project:selected');
  return data;
};

export const runCliCommand = async (
  command: string,
  args?: string[],
  environment?: CliProcessEnvironment,
): Promise<void> => {
  await client.post<{
    command: string;
    args?: string[];
    environment?: CliProcessEnvironment;
  }>('cli:run', {
    command,
    args,
    environment,
  });
};

export const startProcess = async (command: string): Promise<void> => {
  await client.post<{ command: string }>('process:start', { command });
};

export const getProcessStatus = async (): Promise<{
  running: boolean;
  pid: number | null;
}> => {
  const { data } = await client.get<{ running: boolean; pid: number | null }>(
    'process:status',
  );
  return data;
};

export const stopProcess = async (): Promise<void> => {
  await client.get('process:stop');
};

export const generateDashboardQuery = async (
  prompt: string,
): Promise<GenerateDashboardResponseType[]> => {
  const { data } = await client.post<string, GenerateDashboardResponseType[]>(
    'project:generateDashboardsQuery',
    prompt,
  );

  return data;
};

export const enhanceModelQuery = async (
  prompt: string,
): Promise<EnhanceModelResponseType> => {
  const { data } = await client.post<string, EnhanceModelResponseType>(
    'project:enhanceModelQuery',
    prompt,
  );
  return data;
};

export const zipDir = async (path: string): Promise<void> => {
  await client.post<string>('project:zipDir', path);
};

export const chooseDir = async (body: { path: string }): Promise<string> => {
  const response = await client.post<
    {
      path: string;
    },
    string
  >('project:chooseDir', body);
  return response.data;
};

export const downloadSeed = async (
  objectUrl: string,
  project: Project,
): Promise<void> => {
  await client.post<{
    objectUrl: string;
    project: Project;
  }>('project:downloadSeed', {
    objectUrl,
    project,
  });
};

export const extractProfileEnvVars = async (
  projectId: string,
): Promise<{ name: string; value?: string }[]> => {
  const { data } = await client.post<
    { projectId: string },
    { name: string; value?: string }[]
  >('project:extractProfileEnvVars', { projectId });
  return data;
};

/**
 * Listens for the main process saying that the projects changed without
 * the window doing it (the assistant created or selected one). Returns
 * what stops listening.
 */
export const onProjectsChanged = (listener: () => void): (() => void) => {
  const off = window.electron.ipcRenderer.on('projects:changed', listener);
  return () => {
    if (typeof off === 'function') off();
  };
};

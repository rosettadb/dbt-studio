/**
 * Studio's projects as tools of the full-window chat: list them, create one
 * and select the one to work on. They do what the New Project dialog and
 * the project switcher do, through the same service.
 */
import fs from 'fs';
import { tool } from 'ai';
import { z } from 'zod';
import ProjectsService from '../../../projects.service';
import ConnectorsService from '../../../connectors.service';
import DuckLakeService from '../../../duckLake.service';
import {
  defaultNewProjectType,
  defaultTemplateItems,
  getProjectType,
  getProjectTypeDefinition,
  isProjectType,
  listProjectTypes,
} from '../../../../../shared/projectTypes';
import { duckLakeInstanceIdOf } from '../../../../../shared/duckLakeInstanceIds';
import type { Project } from '../../../../../types/backend';

/** The channel that tells the window its projects changed. */
export const PROJECTS_CHANGED_CHANNEL = 'projects:changed';

export interface StudioProjectsToolsOptions {
  /** Called after a project was created or selected. */
  onChanged?: () => void;
  /**
   * Called with the project a call selected (a created one that became the
   * selected one too), before `onChanged`.
   */
  onSelected?: (project: Project) => void | Promise<void>;
}

/**
 * The tools of an answer are built for the project that was selected when
 * the message arrived, so a change of project is told to the model.
 */
const NEXT_MESSAGE_NOTE =
  'The file and project tools of this answer still work on the project that was selected when the message arrived. They work on the newly selected project from the next message of the user: say so, and do not try to work on its files in this answer.';

const summaryOf = (project: Project, selectedId?: string) => ({
  id: project.id,
  name: project.name,
  type: getProjectType(project),
  path: project.path,
  connectionId: project.connectionId ?? null,
  selected: project.id === selectedId,
});

const failure = (error: unknown, fallback: string, startedAt: number) => ({
  ok: false as const,
  error: error instanceof Error ? error.message : fallback,
  meta: { duration: Date.now() - startedAt },
});

/** The rules of the New Project dialog for a name, as an error or null. */
const nameProblem = (name: string, projects: Project[]): string | null => {
  if (name.length < 3) return 'A project name has at least 3 characters.';
  if (!/^[a-zA-Z]\w*$/.test(name)) {
    return 'A project name starts with a letter and has only letters, digits and underscores (no spaces or hyphens).';
  }
  if (
    projects.some(
      (project) => project.name.toLowerCase() === name.toLowerCase(),
    )
  ) {
    return `There already is a project named "${name}".`;
  }
  return null;
};

/** Why the connection cannot be linked to a project of the type, or null. */
const connectionProblem = async (
  connectionId: string,
  type: string,
): Promise<string | null> => {
  const definition = getProjectTypeDefinition(type);
  const instanceId = duckLakeInstanceIdOf(connectionId);
  if (instanceId) {
    if (!definition.capabilities.datalakeAsInstance) {
      return `A ${definition.label} is linked to a DuckLake instance in the New Project dialog, which makes a connection for it. Create the project without a connection, or with a database connection.`;
    }
    return (await DuckLakeService.getInstance(instanceId))
      ? null
      : `There is no DuckLake instance "${connectionId}".`;
  }
  const connection = await ConnectorsService.getConnectionById(connectionId);
  if (!connection) {
    return `There is no connection with the id "${connectionId}". studio_connections_list shows the ids.`;
  }
  return definition.acceptsConnection(connection.connection.type)
    ? null
    : `A ${definition.label} cannot use a ${connection.connection.type} connection.`;
};

export function createStudioProjectsTools(
  options: StudioProjectsToolsOptions = {},
): Record<string, any> {
  const changed = () => {
    try {
      options.onChanged?.();
    } catch {
      // The window is gone; the next start reads the projects anyway.
    }
  };
  const noteSelected = async (project: Project) => {
    try {
      await options.onSelected?.(project);
    } catch {
      // The project is selected either way; only the caller's bookkeeping
      // failed.
    }
  };

  return {
    studio_projects_list: tool({
      description:
        'List the projects of DBT Studio with their id, type, folder and connection, and which one is selected.',
      inputSchema: z.object({}),
      execute: async () => {
        const startedAt = Date.now();
        try {
          const [projects, selected] = await Promise.all([
            ProjectsService.loadProjects(),
            ProjectsService.getSelectedProject(),
          ]);
          return {
            ok: true,
            data: {
              projects: projects.map((project) =>
                summaryOf(project, selected?.id),
              ),
              total: projects.length,
              projectTypes: listProjectTypes().map((definition) => ({
                id: definition.id,
                label: definition.label,
                description: definition.description,
              })),
            },
            meta: { duration: Date.now() - startedAt },
          };
        } catch (error) {
          return failure(error, 'Failed to list the projects', startedAt);
        }
      },
    }),

    studio_projects_create: tool({
      description:
        'Create a new project in DBT Studio, with the starting files of its type, in the projects folder. By default the new project becomes the selected one. Ask the user for the name and the type when they did not say.',
      inputSchema: z.object({
        name: z
          .string()
          .describe(
            'The project name, also the name of its folder: starts with a letter; letters, digits and underscores only',
          ),
        type: z
          .string()
          .optional()
          .describe(
            'The id of the project type (studio_projects_list shows them). Omit for the default type.',
          ),
        connectionId: z
          .string()
          .optional()
          .describe(
            'The id of the connection to link (studio_connections_list shows them). Omit for a project without a connection.',
          ),
        select: z
          .boolean()
          .optional()
          .default(true)
          .describe('Make the new project the selected one'),
      }),
      execute: async ({ name: rawName, type, connectionId, select }) => {
        const startedAt = Date.now();
        try {
          const name = rawName.trim();
          const projects = await ProjectsService.loadProjects();
          const invalidName = nameProblem(name, projects);
          if (invalidName) throw new Error(invalidName);

          if (type !== undefined && !isProjectType(type)) {
            throw new Error(
              `There is no project type "${type}". The types are: ${listProjectTypes()
                .map((definition) => definition.id)
                .join(', ')}.`,
            );
          }
          const projectType = type ?? defaultNewProjectType();

          if (connectionId) {
            const invalidConnection = await connectionProblem(
              connectionId,
              projectType,
            );
            if (invalidConnection) throw new Error(invalidConnection);
          }

          // Never into a folder that already holds something.
          const projectPath = await ProjectsService.getProjectPath(name);
          if (
            fs.existsSync(projectPath) &&
            fs.readdirSync(projectPath).length > 0
          ) {
            throw new Error(
              `The projects folder already has a folder "${name}" with files in it. Choose another name.`,
            );
          }

          const include = defaultTemplateItems(projectType);
          const project = await ProjectsService.addProject(
            projectPath,
            connectionId,
            include.length > 0,
            projectType,
            include,
          );
          if (select !== false) {
            await ProjectsService.selectProject({ projectId: project.id });
            await noteSelected(project);
          }
          changed();
          return {
            ok: true,
            data: {
              project: summaryOf(
                project,
                select !== false ? project.id : undefined,
              ),
            },
            message:
              select !== false
                ? `Created the project "${project.name}" and selected it. ${NEXT_MESSAGE_NOTE}`
                : `Created the project "${project.name}". It is not selected.`,
            meta: { duration: Date.now() - startedAt },
          };
        } catch (error) {
          return failure(error, 'Failed to create the project', startedAt);
        }
      },
    }),

    studio_projects_select: tool({
      description:
        'Select the project DBT Studio works on, by its id (studio_projects_list shows the ids). The screens of Studio switch to it.',
      inputSchema: z.object({
        projectId: z.string().describe('The id of the project to select'),
      }),
      execute: async ({ projectId }) => {
        const startedAt = Date.now();
        try {
          const projects = await ProjectsService.loadProjects();
          const project = projects.find(
            (candidate) => candidate.id === projectId,
          );
          if (!project) {
            throw new Error(
              `There is no project with the id "${projectId}". studio_projects_list shows the ids.`,
            );
          }
          await ProjectsService.selectProject({ projectId });
          await noteSelected(project);
          changed();
          return {
            ok: true,
            data: { project: summaryOf(project, project.id) },
            message: `Selected the project "${project.name}". ${NEXT_MESSAGE_NOTE}`,
            meta: { duration: Date.now() - startedAt },
          };
        } catch (error) {
          return failure(error, 'Failed to select the project', startedAt);
        }
      },
    }),
  };
}

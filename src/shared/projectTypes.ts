import type { ProjectType, ProjectTypeDefinition } from '../types/projectTypes';

/**
 * Project type definitions (plan 95a), used by main and renderer: labels,
 * capabilities, accepted connections and the New Project wizard's Include
 * items. Types are in src/types/projectTypes.ts.
 *
 * Analytics projects are Studio's own. Other types are added by the
 * extension that owns them, in both processes (the dbt extension adds dbt
 * projects), with `registerProjectType`.
 */

/**
 * Analytics Include items. The list and its defaults are a proposal waiting
 * on product (plan 95, Q1); the folders they create are in
 * main/services/projectTypes.service.ts.
 */
export const ANALYTICS_ITEMS = {
  readme: 'readme',
  notebooks: 'notebooks',
  queries: 'queries',
  analyticsPages: 'analyticsPages',
  data: 'data',
  pipelines: 'pipelines',
  gitignore: 'gitignore',
} as const;

const analyticsProjectType: ProjectTypeDefinition = {
  id: 'analytics',
  // After the types of extensions in the New Project wizard.
  order: 1000,
  label: 'Analytics project',
  title: 'Analytics Project',
  description:
    'Explore and analyze data with notebooks and SQL on any connection.',
  capabilities: {
    dbt: false,
    rosettaLayers: false,
    lineage: false,
    runHistory: false,
    pipelines: true,
    // Linked to the DuckLake instance itself, as the SQL Editor and
    // Notebooks query it: a saved DuckLake connection can't run queries
    // outside dbt (plan 95, section 5).
    datalakeAsInstance: true,
  },
  // Notebooks and the SQL editor run on every connection type, including the
  // query-only ones a dbt project can't use.
  acceptsConnection: () => true,
  templateItems: [
    {
      id: ANALYTICS_ITEMS.readme,
      label: 'README',
      description: 'README.md with the project name, connection and folders',
      defaultOn: true,
    },
    {
      id: ANALYTICS_ITEMS.notebooks,
      label: 'Notebooks folder',
      description: 'notebooks/, for this project’s notebooks',
      defaultOn: true,
    },
    {
      id: ANALYTICS_ITEMS.queries,
      label: 'Queries folder',
      description: 'queries/, for .sql files',
      defaultOn: true,
    },
    {
      id: ANALYTICS_ITEMS.analyticsPages,
      label: 'Analytics pages folder',
      description: 'analytics/, for Analytics pages',
      defaultOn: true,
    },
    {
      id: ANALYTICS_ITEMS.data,
      label: 'Data folder',
      description: 'data/, for local CSV and Parquet files',
      defaultOn: true,
    },
    {
      id: ANALYTICS_ITEMS.pipelines,
      label: 'Pipelines folder',
      description: 'rosetta/pipelines/, for Rosetta pipelines',
      defaultOn: true,
    },
    {
      id: ANALYTICS_ITEMS.gitignore,
      label: '.gitignore',
      description: 'Ignores notebook checkpoints, caches and .env files',
      defaultOn: true,
    },
  ],
};

const definitions = new Map<string, ProjectTypeDefinition>([
  [analyticsProjectType.id, analyticsProjectType],
]);

/**
 * Adds a project type. Returns the function that takes it out again. An id
 * that is already taken is refused.
 */
export function registerProjectType(
  definition: ProjectTypeDefinition,
): () => void {
  if (definitions.has(definition.id)) {
    throw new Error(`There already is a "${definition.id}" project type`);
  }
  definitions.set(definition.id, definition);
  return () => {
    if (definitions.get(definition.id) === definition) {
      definitions.delete(definition.id);
    }
  };
}

/**
 * The type of projects saved before project types existed (plan 95a): they
 * have no `type` and are dbt projects. Also the type the New Project wizard
 * opens on.
 */
export const DEFAULT_PROJECT_TYPE: ProjectType = 'dbt';

/** Whether `value` is the id of a project type Studio knows right now. */
export function isProjectType(value: unknown): value is ProjectType {
  return typeof value === 'string' && definitions.has(value);
}

/** The project's type; projects saved before plan 95a have none and are dbt. */
export function getProjectType(
  project?: { type?: ProjectType | string } | null,
): ProjectType {
  const type = project?.type;
  return isProjectType(type) ? type : DEFAULT_PROJECT_TYPE;
}

/**
 * The definition of a type. A type Studio does not know right now (its
 * extension is not running) gets the Analytics definition: the project
 * opens as a plain folder of files, without what its own type adds.
 */
export function getProjectTypeDefinition(
  type: ProjectType,
): ProjectTypeDefinition {
  return definitions.get(type) ?? analyticsProjectType;
}

/** Shorthand for getProjectTypeDefinition(getProjectType(project)). */
export function projectTypeOf(
  project?: { type?: ProjectType | string } | null,
): ProjectTypeDefinition {
  return getProjectTypeDefinition(getProjectType(project));
}

/** Wizard order: by `order`, Analytics (Studio's own) last. */
export function listProjectTypes(): ProjectTypeDefinition[] {
  return Array.from(definitions.values()).sort(
    (a, b) =>
      (a.order ?? Number.MAX_SAFE_INTEGER) -
      (b.order ?? Number.MAX_SAFE_INTEGER),
  );
}

/** The type the New Project wizard opens on. */
export function defaultNewProjectType(): ProjectType {
  return isProjectType(DEFAULT_PROJECT_TYPE)
    ? DEFAULT_PROJECT_TYPE
    : listProjectTypes()[0].id;
}

/** The Include items that are on when the wizard opens for this type. */
export function defaultTemplateItems(type: ProjectType): string[] {
  return getProjectTypeDefinition(type)
    .templateItems.filter((item) => item.defaultOn)
    .map((item) => item.id);
}

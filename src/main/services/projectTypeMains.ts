import type { ProjectType, ProjectTypeMain } from '../../types/projectTypes';

/**
 * The main-process behaviour of each project type. Analytics is Studio's own
 * (projectTypes.service.ts adds it); an extension adds the one of its type
 * (the dbt extension: dbt projects). Kept apart from the service so adding
 * a type does not load Studio's project and connection services.
 */
const typeMains = new Map<ProjectType, ProjectTypeMain>();

/**
 * Adds the main-process behaviour of a project type. Returns the function
 * that takes it out again.
 */
export function registerProjectTypeMain(
  type: ProjectType,
  main: ProjectTypeMain,
): () => void {
  if (typeMains.has(type)) {
    throw new Error(`There already is a "${type}" project type`);
  }
  typeMains.set(type, main);
  return () => {
    if (typeMains.get(type) === main) typeMains.delete(type);
  };
}

export const getProjectTypeMain = (
  type: ProjectType,
): ProjectTypeMain | undefined => typeMains.get(type);

/** The ids of the types with a behaviour, in the order they were added. */
export const listProjectTypeMains = (): ProjectType[] =>
  Array.from(typeMains.keys());

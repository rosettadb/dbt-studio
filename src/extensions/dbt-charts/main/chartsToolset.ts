import type {
  ExtensionMainApi,
  ProjectAgentToolset,
} from '../../../extensionApi/main';
import {
  buildProjectChartsContext,
  createStudioChartsTools,
} from './charts.tools';

/**
 * What the dbt Charts extension gives the project agent of a dbt project:
 * the tools that validate a board and reload its preview, the text that
 * tells the agent how to write boards, and the facts of the project's
 * charts.
 */
export const createChartsToolset = (
  log: ExtensionMainApi['log'],
): ProjectAgentToolset => ({
  id: 'dbt-charts',
  // Boards are drawn from the models of a dbt project.
  projectTypes: ['dbt'],
  tools: [
    {
      name: 'studio_charts_validate',
      description: 'Validate a dbt Charts board YAML file under charts/',
      listDescription: 'Validate a dbt Charts board',
      readOnly: true,
    },
    {
      name: 'studio_charts_refresh_preview',
      description: 'Reload the open dbt Charts preview for a board',
      listDescription: 'Reload the open dbt Charts preview',
      readOnly: false,
    },
  ],
  createTools: (projectPath) => createStudioChartsTools(projectPath),
  promptSection: `### dbt Charts Tools
- studio_charts_validate: Validate a dbt Charts board YAML file under charts/ (offline)
- studio_charts_refresh_preview: Reload the open dbt Charts preview for a board

Write boards with writeFile under charts/. Validate after every write and fix
every error. Refresh the preview once validation passes.`,
  context: {
    tag: 'dbt_charts_authoring_context',
    build: async (projectPath) => {
      try {
        return await buildProjectChartsContext(projectPath);
      } catch (error) {
        // The agent still runs, without the charts facts.
        log.warn('Failed to build dbt Charts context:', error);
        return undefined;
      }
    },
  },
});

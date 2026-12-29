import type { ProjectAgentProfile } from '../../../../extensionApi/studioMain/projectAgent';
import { createStudioCliTools } from './cli.tools';
import { createDbtTools, dbtTools } from './dbt.tools';
import { buildDbtAgentInstructions } from './dbtAgentInstructions';

/**
 * The project agent in a dbt project: the dbt tools (read and write models,
 * list models, read logs, run dbt commands with the user's approval) and
 * the dbt instructions.
 */
export const dbtAgentProfile: ProjectAgentProfile = {
  tools: [
    {
      name: 'readDbtModel',
      description: 'Read model SQL, schema YAML, or config files',
      listDescription: 'Read a dbt model, macro, schema, or config file',
      readOnly: true,
    },
    {
      name: 'writeDbtModel',
      description: 'Write or update model files (SQL/YAML only)',
      listDescription: 'Write or update a dbt model SQL or YAML file',
      readOnly: false,
    },
    {
      name: 'runDbtCommand',
      description:
        'Execute approved dbt CLI commands with explicit user confirmation',
      listDescription: 'Execute a dbt CLI command',
      readOnly: false,
    },
    {
      name: 'listDbtModels',
      description: 'List all models in the project',
      listDescription: 'List all dbt models in the project',
      readOnly: true,
    },
    {
      name: 'getDbtLogs',
      description: 'Read recent dbt logs for debugging',
      listDescription: 'Read recent dbt run logs',
      readOnly: true,
    },
  ],
  createTools: ({
    projectPath,
    conversationId,
    mainWindow,
    onFileWritten,
    studioAgent,
  }) => ({
    ...createDbtTools(projectPath, onFileWritten, mainWindow, { studioAgent }),
    ...createStudioCliTools({
      projectPath,
      conversationId,
      mainWindow,
      studioAgent,
    }),
  }),
  createUnboundTools: () => dbtTools,
  // The user switches "run dbt commands" on as `runDbtCommand`; in a project
  // the agent gets the one that always asks for approval.
  toolAliases: { runDbtCommand: 'studio_cli_run_dbt' },
  readOnlyToolNames: ['readDbtModel', 'listDbtModels', 'getDbtLogs'],
  buildInstructions: buildDbtAgentInstructions,
};

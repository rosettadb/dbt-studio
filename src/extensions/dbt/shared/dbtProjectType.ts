import { canUseAsDbtConnection } from '../../../extensionApi/shared';
import type { ProjectTypeDefinition } from '../../../extensionApi/main';

/** dbt Include item: the empty dbt folders (models, seeds, macros, ...). */
export const DBT_TEMPLATE_FOLDERS_ITEM = 'dbtFolders';

/**
 * dbt projects: what they are, in both processes. The main half adds what
 * they do (`main/dbtProjectTypeMain.ts`), the UI half their icon and run
 * menu.
 */
export const dbtProjectType: ProjectTypeDefinition = {
  id: 'dbt',
  // First in the New Project wizard.
  order: 100,
  label: 'dbt project',
  title: 'dbt Project',
  description:
    'Build, test and document data models with dbt Core, Rosetta layers and pipelines.',
  capabilities: {
    dbt: true,
    rosettaLayers: true,
    lineage: true,
    runHistory: true,
    pipelines: true,
    datalakeAsInstance: false,
  },
  acceptsConnection: canUseAsDbtConnection,
  templateItems: [
    {
      id: DBT_TEMPLATE_FOLDERS_ITEM,
      label: 'Template dbt directories',
      description: 'analysis, macros, models, seeds, snapshots and tests',
      defaultOn: true,
    },
  ],
};

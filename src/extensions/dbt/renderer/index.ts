import {
  STUDIO_SLOTS,
  type ExtensionRendererApi,
  type ExtensionRendererModule,
} from '../../../extensionApi/renderer';
import type { DbtRendererExports } from '../../../extensionApi/dbt';
import { useGetSettings } from '../../../extensionApi/studio/controllers';
import { registerPythonCompletionContributor } from '../../../extensionApi/studio/pythonCompletions';
import { dbtStatusBarItem } from './DbtStatusBarItem';
import { dbtProjectTypeUi } from './dbtProjectTypeUi';
import { dbtProjectType } from '../shared/dbtProjectType';
import { registerJinjaSqlCompletions } from './languageIntelligence/jinjaSqlCompletions';
import { createDbtPythonCompletions } from './languageIntelligence/pythonDbtCompletions';
import { lineagePanel } from './lineage/LineagePanel';
import { dbtSqlFileView } from './run/DbtSqlFileView';
import { dbtRunGroup } from './run/ProjectDbtRunOptions';
import { plainSqlResultsPanel } from './run/plainSqlResults/PlainSqlResultsPanel';
import { projectDataSection } from './data/ProjectDataSection';
import { runHistoryPanel } from './runHistory/RunHistoryPanel';
import { DbtSettingsPage } from './settings/DbtSettingsPage';
import { dbtSetupItem } from './setup/dbtSetupItem';
import { DbtMonoIcon } from '../../../extensionApi/studio/dbtMonoIcon';
import { runtimeFromSettings } from '../shared/dbtRuntime';

const useRuntime: DbtRendererExports['useRuntime'] = () => {
  const { data: settings } = useGetSettings();
  return runtimeFromSettings(settings);
};

/** UI half of the dbt extension. */
const activate = (api: ExtensionRendererApi): DbtRendererExports => {
  // dbt projects and their logo.
  api.projectTypes.register(dbtProjectType, dbtProjectTypeUi);
  // The dbt commands in the dropdown of the project's Run button.
  api.projectMenu.addGroup(dbtRunGroup);

  api.statusBar.addItem(dbtStatusBarItem);

  // First in the Plugins group, before Python (200).
  api.settings.addPage({
    id: 'dbt',
    label: 'dbt™ Core',
    description:
      'dbt runtimes, adapters and packages used to build your projects.',
    icon: DbtMonoIcon,
    category: 'Plugins',
    order: 100,
    Component: DbtSettingsPage,
  });

  // The first questions of the setup wizard: which dbt to install.
  api.setup.addItem(dbtSetupItem);

  // A .sql file of a dbt project is dbt SQL: Jinja, the Execute code
  // lenses, the AI actions on a model and the model's run menu.
  api.fileViews.add(dbtSqlFileView);
  // Plain .sql files (outside models/, analyses/, macros/, tests/ and
  // snapshots/) run as written: on the connection picked in the Data
  // section under the file tree, with the rows in the SQL RESULTS panel.
  api.slots.add(STUDIO_SLOTS.projectExplorerFooter, projectDataSection);
  // Right after the query results (500).
  api.panels.add({ ...plainSqlResultsPanel, order: 550 });

  // Between the shell (200) and the process panel (400).
  api.panels.add({ ...lineagePanel, order: 300 });
  // Between the query results (500) and the cloud logs (700).
  api.panels.add({ ...runHistoryPanel, order: 600 });

  // dbt in the autocomplete: ref(), source(), doc(), var(), env_var() and
  // macros in SQL and YAML, dbt.ref() and dbt.source() in Python models.
  api.subscriptions.push(
    ...registerJinjaSqlCompletions(api.monaco),
    registerPythonCompletionContributor(createDbtPythonCompletions(api.monaco)),
  );

  // `dbt ...` typed into the CONSOLE panel runs the installed dbt in the
  // project folder. After `rosetta` (100) in the list of commands.
  api.console.addCommand({
    id: 'dbt',
    order: 200,
    resolve: (typed, { project, settings }) =>
      `cd "${project.path}" && ${typed.replace('dbt', `"${settings?.dbtPath}"`)}`,
  });

  // What other extensions ask the dbt extension (src/extensionApi/dbt.ts).
  return { apiVersion: 1, useRuntime };
};

export const dbtRenderer: ExtensionRendererModule = { activate };

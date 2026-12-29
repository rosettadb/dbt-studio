import type {
  ExtensionRendererApi,
  ExtensionRendererModule,
} from '../../../extensionApi/renderer';
import type { DbtRendererExports } from '../../../extensionApi/dbt';
import { useGetSettings } from '../../../extensionApi/studio/controllers';
import { registerPythonCompletionContributor } from '../../../extensionApi/studio/pythonCompletions';
import { dbtStatusBarItem } from './DbtStatusBarItem';
import { dbtProjectTypeUi } from './dbtProjectTypeUi';
import { dbtToolCalls } from './dbtToolCalls';
import { dbtModelChatWidget } from './dbtChatWidget';
import { dbtProjectType } from '../shared/dbtProjectType';
import { registerJinjaSqlCompletions } from './languageIntelligence/jinjaSqlCompletions';
import { createDbtPythonCompletions } from './languageIntelligence/pythonDbtCompletions';
import { lineagePanel } from './lineage/LineagePanel';
import { dbtSqlFileView } from './run/DbtSqlFileView';
import { isDbtSqlFile } from './run/sqlFileKind';
import { dbtRunGroup } from './run/ProjectDbtRunOptions';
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

  // dbt SQL (a .sql file in models/, analyses/, macros/, tests/ or
  // snapshots/ of a dbt project) gets what dbt adds: Jinja, the Execute
  // code lenses, the AI actions and the model's run menu, on top of the
  // SQL Editor extension's file editor while that extension is on. A .sql
  // file anywhere else is plain SQL, which is the SQL Editor extension's.
  api.fileViews.add(dbtSqlFileView);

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

  // How the chat shows the calls of the dbt tools of the project agent.
  // They work in the project, Studio's Project item of the sidebar.
  dbtToolCalls.forEach((renderer) =>
    api.ai.chat.renderers.addToolCall({
      ...renderer,
      navigationItemId: 'project',
    }),
  );
  // In the full-window chat: the card of a model a call read or wrote,
  // with its lineage in the side panel.
  api.ai.chat.widgets.add(dbtModelChatWidget);

  // What other extensions ask the dbt extension (src/extensionApi/dbt.ts).
  return { apiVersion: 1, useRuntime, isDbtSqlFile };
};

export const dbtRenderer: ExtensionRendererModule = { activate };

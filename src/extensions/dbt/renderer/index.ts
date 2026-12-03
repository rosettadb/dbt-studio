import type {
  ExtensionRendererApi,
  ExtensionRendererModule,
} from '../../../extensionApi/renderer';
import type { DbtRendererExports } from '../../../extensionApi/dbt';
import { useGetSettings } from '../../../extensionApi/studio/controllers';
import { registerPythonCompletionContributor } from '../../../extensionApi/studio/pythonCompletions';
import { dbtStatusBarItem } from './DbtStatusBarItem';
import { registerJinjaSqlCompletions } from './languageIntelligence/jinjaSqlCompletions';
import { createDbtPythonCompletions } from './languageIntelligence/pythonDbtCompletions';
import { lineagePanel } from './lineage/LineagePanel';
import { runtimeFromSettings } from '../shared/dbtRuntime';

const useRuntime: DbtRendererExports['useRuntime'] = () => {
  const { data: settings } = useGetSettings();
  return runtimeFromSettings(settings);
};

/** UI half of the dbt extension. */
const activate = (api: ExtensionRendererApi): DbtRendererExports => {
  api.statusBar.addItem(dbtStatusBarItem);

  // Between the shell (200) and the process panel (400).
  api.panels.add({ ...lineagePanel, order: 300 });

  // dbt in the autocomplete: ref(), source(), doc(), var(), env_var() and
  // macros in SQL and YAML, dbt.ref() and dbt.source() in Python models.
  api.subscriptions.push(
    ...registerJinjaSqlCompletions(api.monaco),
    registerPythonCompletionContributor(createDbtPythonCompletions(api.monaco)),
  );

  // What other extensions ask the dbt extension (src/extensionApi/dbt.ts).
  return { apiVersion: 1, useRuntime };
};

export const dbtRenderer: ExtensionRendererModule = { activate };

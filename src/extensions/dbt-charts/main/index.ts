import type {
  ExtensionMainApi,
  ExtensionMainModule,
} from '../../../extensionApi/main';
import { createChartsToolset } from './chartsToolset';
import { bindDbtApi } from './dbtApi';
import { registerDbtChartsHandlers } from './dbtChartsHandlers';
import { installServerQuitHook, stopServer } from './dbtChartsServer';
import { installDbtChartsWebviewGuard } from './dbtChartsWebview';

/**
 * Main-process half of the dbt Charts extension: installing dbt Charts
 * (`dct`) in its own Python environment, the board server, validating
 * boards, and the chart tools of the project agent.
 */
const activate = (api: ExtensionMainApi): void => {
  // `dbt parse` runs with the dbt of the dbt extension.
  bindDbtApi(api);

  // The board is shown in a <webview>: it may only load the board server.
  installDbtChartsWebviewGuard();
  installServerQuitHook();

  registerDbtChartsHandlers(api);

  api.ai.projectAgent.addTools(createChartsToolset(api.log));
};

// The board server is stopped when the extension stops, which includes
// Studio quitting.
const deactivate = async (): Promise<void> => {
  await stopServer().catch(() => undefined);
};

export const dbtChartsMain: ExtensionMainModule = { activate, deactivate };

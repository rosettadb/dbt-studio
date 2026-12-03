import type { ExtensionMainApi } from '../../../extensionApi/main';
import { runInstallTask } from '../../../extensionApi/studioMain/installTask';
import { DbtChartsService } from './dbtCharts.service';
import {
  DBT_CHARTS_INSTALL_TASK,
  DBT_CHARTS_VERSION,
} from '../shared/dbtCharts';

/** The channels of the dbt Charts board view and of its server panel. */
export const registerDbtChartsHandlers = (api: ExtensionMainApi): void => {
  api.ipc.handle('dbt-charts:getStatus', async () =>
    DbtChartsService.getStatus(),
  );

  api.ipc.handle(
    'dbt-charts:install',
    async (_event, body: { projectPath?: string }) =>
      runInstallTask(
        DBT_CHARTS_INSTALL_TASK,
        'Installing dbt Charts',
        (control) =>
          DbtChartsService.install({
            projectPath: body?.projectPath,
            signal: control.signal,
            markUnsafeToStop: control.markUnsafeToStop,
          }),
        { subject: `dbt-charts@${DBT_CHARTS_VERSION}`, stoppable: true },
      ),
  );

  api.ipc.handle(
    'dbt-charts:getProjectState',
    async (_event, body: { projectPath: string }) =>
      DbtChartsService.getProjectState(body.projectPath),
  );

  api.ipc.handle(
    'dbt-charts:ensureServer',
    async (_event, body: { projectPath: string }) =>
      DbtChartsService.ensureServer(body.projectPath),
  );

  api.ipc.handle(
    'dbt-charts:stopServer',
    async (_event, body?: { force?: boolean }) =>
      DbtChartsService.stopServer({ force: body?.force }),
  );

  api.ipc.handle(
    'dbt-charts:restartServer',
    async (_event, body: { projectPath: string }) =>
      DbtChartsService.restartServer(body.projectPath),
  );

  api.ipc.handle(
    'dbt-charts:getServerLog',
    async (_event, body: { projectPath: string }) =>
      DbtChartsService.getServerLog(body.projectPath),
  );

  api.ipc.handle('dbt-charts:clearServerLog', async () =>
    DbtChartsService.clearServerLog(),
  );

  api.ipc.handle(
    'dbt-charts:getServerStatus',
    async (_event, body: { projectPath: string }) =>
      DbtChartsService.getServerStatus(body.projectPath),
  );

  api.ipc.handle(
    'dbt-charts:validate',
    async (_event, body: { projectPath: string; filePath: string }) =>
      DbtChartsService.validate(body),
  );

  api.ipc.handle(
    'dbt-charts:runParse',
    async (_event, body: { projectPath: string }) =>
      DbtChartsService.runParse(body.projectPath),
  );
};

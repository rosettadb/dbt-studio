import type { ExtensionMainApi } from '../../../../extensionApi/main';
import { runInstallTask } from '../../../../extensionApi/studioMain/installTask';
import {
  DBT_V2_SWITCH_BLOCKS_ADAPTERS_MESSAGE,
  isDbtRuntimeSubject,
} from '../../../../extensionApi/studioMain/installTasksShared';
import { DBT_ADAPTER_PACKAGES } from '../../shared/dbtAdapterPackages';
import { DbtCoreVersionService } from './dbtCoreVersion.service';
import { getDbtExecutablePath } from './dbtExecutable';
import { isDbtV2SwitchQueued } from './dbtInstallQueue';
import { listDeclaredAdapterPackages } from './declaredAdapters';

const isAdapterPackage = (packageName: string) =>
  (DBT_ADAPTER_PACKAGES as readonly string[]).includes(packageName) ||
  listDeclaredAdapterPackages().some(
    (declared) => declared.packageName === packageName,
  );

const isAdapterBlockedByV2Switch = (packageName: string) =>
  isAdapterPackage(packageName) && isDbtV2SwitchQueued();

/**
 * The channels of the dbt settings page and of the checks before a dbt
 * command: the dbt versions, switching between them, the adapter packages,
 * and whether the adapter of a project can run on the installed dbt.
 */
export const registerDbtRuntimeHandlers = (api: ExtensionMainApi): void => {
  api.ipc.handle('settings:getDbtPath', async () => getDbtExecutablePath());

  // The adapter packages databases of extensions declared, for the page.
  api.ipc.handle('dbt:adapters:declared', async () =>
    listDeclaredAdapterPackages(),
  );

  api.ipc.handle('dbt:versions:list', async (_event, request) =>
    DbtCoreVersionService.listDbtCoreVersions(request),
  );

  api.ipc.handle('dbt:installed:get', async () =>
    DbtCoreVersionService.getInstalledDbtCore(),
  );

  api.ipc.handle('dbt:versionChange:plan', async (_event, request) =>
    DbtCoreVersionService.planVersionChange(request),
  );

  api.ipc.handle('dbt:versionChange:install', async (_event, request) =>
    runInstallTask(
      'install:dbt',
      `Switching to dbt-core ${request.targetVersion}`,
      (control) => DbtCoreVersionService.installVersionChange(request, control),
      { subject: `dbt-core@${request.targetVersion}`, endsOnSignal: true },
    ),
  );

  api.ipc.handle('dbt:compatibility:check', async () =>
    DbtCoreVersionService.checkCurrentProjectCompatibility(),
  );

  api.ipc.handle('dbt:adapters:active', async (_event, request) =>
    DbtCoreVersionService.getActiveAdapterCapabilities(request?.projectPath),
  );

  api.ipc.handle('dbt:adapters:check', async (_event, request) =>
    DbtCoreVersionService.checkProjectAdapterCompatibility(
      request?.projectPath,
    ),
  );

  api.ipc.handle('dbt:packages:installed', async () =>
    DbtCoreVersionService.getInstalledPackages(),
  );

  api.ipc.handle('dbt:package:installLatest', async (_event, request) => {
    if (isAdapterBlockedByV2Switch(request.packageName)) {
      return { ok: false, error: DBT_V2_SWITCH_BLOCKS_ADAPTERS_MESSAGE };
    }
    return runInstallTask(
      'install:dbt',
      `Installing ${request.packageName}`,
      (control) => DbtCoreVersionService.installLatestPackage(request, control),
      { subject: request.packageName, stoppable: true, endsOnSignal: true },
    );
  });

  api.ipc.handle('dbt:package:uninstall', async (_event, request) =>
    runInstallTask(
      'install:dbt',
      `Uninstalling ${request.packageName}`,
      (control) => DbtCoreVersionService.uninstallPackage(request, control),
      { subject: request.packageName, endsOnSignal: true },
    ),
  );

  api.ipc.handle('dbt:packageVersions:list', async (_event, req) =>
    DbtCoreVersionService.listPackageVersions(req?.packageName),
  );

  api.ipc.handle('dbt:packageVersion:install', async (_event, req) => {
    if (isAdapterBlockedByV2Switch(req.packageName)) {
      return { ok: false, error: DBT_V2_SWITCH_BLOCKS_ADAPTERS_MESSAGE };
    }
    return runInstallTask(
      'install:dbt',
      `Installing ${req.packageName} ${req.version}`,
      (control) => DbtCoreVersionService.installPackageVersion(req, control),
      {
        subject: `${req.packageName}@${req.version}`,
        // A dbt Core switch first uninstalls the other runtime, so it can't
        // be stopped halfway; adapters can while pip is still downloading.
        stoppable: !isDbtRuntimeSubject(req.packageName),
        endsOnSignal: true,
      },
    );
  });
};

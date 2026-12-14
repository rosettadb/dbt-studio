import React from 'react';
import { useTaskManager } from '../../../extensionApi/studio/taskManager';
import { ChartsSetupState } from './ChartsSetupState';
import { useDbtRuntime } from './dbtApi';
import {
  chartsErrorMessage,
  useChartsInstallLine,
  useChartsServer,
  useInstallDbtCharts,
  useProjectChartsState,
  useRunChartsDbtParse,
} from './dbtCharts.controller';
import { DBT_CHARTS_INSTALL_TASK } from '../shared/dbtCharts';

/**
 * What a board needs before it can be shown, for whoever shows one (the
 * board view of the project screen, the card of a board in the chat): the
 * state of dbt Charts in the project, its `dct serve` kept running, and
 * what to show in place of the board while it cannot be shown (not
 * installed, installing, parsing, crashed, stopped, starting).
 */
export const useChartsBoardServer = (projectPath: string) => {
  const dbtRuntime = useDbtRuntime();
  const { tasks, cancel: cancelTask } = useTaskManager();
  const installLine = useChartsInstallLine();
  const installMutation = useInstallDbtCharts();
  const parseMutation = useRunChartsDbtParse();
  const stateQuery = useProjectChartsState(projectPath);
  const state = stateQuery.data;

  const installTask = tasks.find(
    (task) =>
      task.type === DBT_CHARTS_INSTALL_TASK &&
      (task.status === 'pending' || task.status === 'running'),
  );
  const ready =
    !!state && state.support.supported && state.extraInstalled && !installTask;

  // An install started from any board: re-read the state when it ends.
  const installing = !!installTask;
  const { refetch } = stateQuery;
  React.useEffect(() => {
    if (!installing) refetch();
  }, [installing, refetch]);

  const {
    status: server,
    startError,
    retry,
  } = useChartsServer(projectPath, ready);

  const [installError, setInstallError] = React.useState<string | null>(null);
  const install = () => {
    setInstallError(null);
    installMutation
      .mutateAsync(projectPath)
      .catch((error) => setInstallError(chartsErrorMessage(error)));
  };
  const runParse = () => {
    parseMutation
      .mutateAsync(projectPath)
      .then((parsed) => (parsed.ok ? retry() : undefined))
      .catch(() => undefined);
  };

  const dbtV2 = dbtRuntime.engine === 'v2';

  const renderSetup = (): React.ReactNode | null => {
    if (stateQuery.isLoading || !state) {
      return <ChartsSetupState kind="loading" />;
    }
    if (!state.support.supported) {
      return (
        <ChartsSetupState
          kind="unsupported"
          adapter={state.adapter}
          reason={state.support.reason}
        />
      );
    }
    if (installTask) {
      return (
        <ChartsSetupState
          kind="installing"
          installLine={installLine}
          onCancelInstall={
            installTask.cancellable
              ? () => cancelTask(installTask.id)
              : undefined
          }
        />
      );
    }
    if (!state.extraInstalled) {
      return (
        <ChartsSetupState
          kind={state.installed ? 'missing-extra' : 'not-installed'}
          adapter={state.adapter}
          extra={state.support.extra}
          installError={installError}
          dbtV2={dbtV2}
          onInstall={install}
        />
      );
    }
    if (parseMutation.isLoading || server.state === 'parsing') {
      return <ChartsSetupState kind="parsing" dbtV2={dbtV2} />;
    }
    if (server.state === 'parse-failed') {
      return (
        <ChartsSetupState
          kind="parse-failed"
          lines={
            parseMutation.data && !parseMutation.data.ok
              ? parseMutation.data.lines
              : server.lines
          }
          dbtV2={dbtV2}
          onRunParse={runParse}
        />
      );
    }
    if (startError || server.state === 'crashed') {
      return (
        <ChartsSetupState
          kind="crashed"
          error={startError ?? server.error}
          lines={server.lines}
          onRetry={() => {
            retry().catch(() => undefined);
          }}
        />
      );
    }
    if (server.state === 'stopped' && server.userStopped) {
      return (
        <ChartsSetupState
          kind="stopped"
          onStart={() => {
            retry().catch(() => undefined);
          }}
        />
      );
    }
    if (server.state !== 'running') {
      return <ChartsSetupState kind="starting" />;
    }
    return null;
  };

  return { state, installTask, ready, server, setup: renderSetup() };
};

import path from 'path';
import type {
  ExtensionMainApi,
  ExtensionMainModule,
} from '../../../extensionApi/main';
import {
  ROSETTA_CLI_EXTENSION_ID,
  type RosettaCliMainExports,
} from '../../../extensionApi/rosettaCli';
import { getDescriptor } from '../../../extensionApi/studioMain/connectionsRegistryShared';
import ConnectorsService from '../../../extensionApi/studioMain/connectorsService';
import {
  rosettaConfEntryOf,
  rosettaEnvironmentOf,
  rosettaSupportOf,
} from '../../../extensionApi/studioMain/rosettaConnections';
import { TaskManagerService } from '../../../extensionApi/studioMain/taskManagerService';
import {
  TRANSFER_CHANNELS,
  type TransferOptions,
  type TransferRequest,
} from '../shared/transferTypes';
import { TransferRunStore } from './transferRuns';
import { TransferService } from './transferService';

let service: TransferService | null = null;

/**
 * Main-process half of the Transfer extension: it runs the Rosetta CLI for
 * the Transfer screen and keeps the runs.
 */
const activate = (api: ExtensionMainApi): void => {
  const rosetta = () =>
    api.extensions.getExports<RosettaCliMainExports>(ROSETTA_CLI_EXTENSION_ID);

  const transfer = new TransferService({
    store: new TransferRunStore(path.join(api.storagePath, 'runs')),
    rosetta,
    connections: {
      // DuckLake instances are listed too: the CLI says whether it can use them.
      list: () => ConnectorsService.loadConnections(true),
      get: (connectionId) => ConnectorsService.getConnectionById(connectionId),
      tables: (connectionId) =>
        ConnectorsService.extractSchemaFromConnection(connectionId),
      labelOf: (type) => getDescriptor(type)?.displayName ?? type,
      supportOf: rosettaSupportOf,
      confEntryOf: rosettaConfEntryOf,
      environmentOf: rosettaEnvironmentOf,
      // Snowflake signed in through the browser hands its session to the
      // CLI through the environment; for every other connection this does nothing.
      prepareSession: async (connection) => {
        await ConnectorsService.materializeSnowflakeOAuthEnv(
          connection.name,
        ).catch(() => false);
      },
    },
    tasks: TaskManagerService,
    onRunChanged: (run) => api.ipc.send(TRANSFER_CHANNELS.runUpdated, { run }),
    onLog: (runId, lines) =>
      api.ipc.send(TRANSFER_CHANNELS.logAppended, { runId, lines }),
    log: api.log,
  });
  service = transfer;

  api.ipc.handle(TRANSFER_CHANNELS.availability, () => transfer.availability());
  api.ipc.handle(TRANSFER_CHANNELS.endpoints, () => transfer.endpoints());
  api.ipc.handle(TRANSFER_CHANNELS.tables, (_event, connectionId: string) =>
    transfer.tables(connectionId),
  );
  api.ipc.handle(
    TRANSFER_CHANNELS.prepare,
    (_event, request: TransferRequest) => transfer.prepare(request),
  );
  api.ipc.handle(
    TRANSFER_CHANNELS.start,
    (_event, runId: string, options?: Partial<TransferOptions>) =>
      transfer.start(runId, options),
  );
  api.ipc.handle(TRANSFER_CHANNELS.cancel, (_event, runId: string) =>
    transfer.cancel(runId),
  );
  api.ipc.handle(TRANSFER_CHANNELS.runs, () => transfer.runs());
  api.ipc.handle(TRANSFER_CHANNELS.run, (_event, runId: string) =>
    transfer.run(runId),
  );
  api.ipc.handle(TRANSFER_CHANNELS.log, (_event, runId: string) =>
    transfer.log(runId),
  );
  api.ipc.handle(TRANSFER_CHANNELS.deleteRun, (_event, runId: string) =>
    transfer.deleteRun(runId),
  );

  // The screen is there only while the installed CLI can transfer: the
  // window asks again when a CLI version was installed or removed.
  const stopListening = rosetta()?.onDidChangeRuntime(() =>
    api.ipc.send(TRANSFER_CHANNELS.availabilityChanged),
  );
  if (stopListening) api.subscriptions.push({ dispose: stopListening });
};

/** A CLI that is still copying is stopped with the extension, and with Studio. */
const deactivate = (): void => {
  service?.dispose();
  service = null;
};

export const transferMain: ExtensionMainModule = { activate, deactivate };

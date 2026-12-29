import {
  TRANSFER_CHANNELS,
  type TransferAvailability,
  type TransferEndpoints,
  type TransferOptions,
  type TransferRequest,
  type TransferRun,
  type TransferSourceTables,
} from '../shared/transferTypes';
import { ipc } from './ipc';

// Calls to the main half of the Transfer extension.

/** IPC errors arrive as "Error invoking remote method 'x': Error: message". */
export const messageOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(
    /^Error invoking remote method '[^']+': (?:\w*Error: )?/,
    '',
  );

const call = async <T>(channel: string, ...args: unknown[]): Promise<T> => {
  try {
    return (await ipc.invoke(channel, ...args)) as T;
  } catch (error) {
    throw new Error(messageOf(error));
  }
};

export const getAvailability = () =>
  call<TransferAvailability>(TRANSFER_CHANNELS.availability);

export const getEndpoints = () =>
  call<TransferEndpoints>(TRANSFER_CHANNELS.endpoints);

export const getTables = (connectionId: string) =>
  call<TransferSourceTables>(TRANSFER_CHANNELS.tables, connectionId);

export const prepareTransfer = (request: TransferRequest) =>
  call<TransferRun>(TRANSFER_CHANNELS.prepare, request);

export const startTransfer = (runId: string, options: TransferOptions) =>
  call<TransferRun>(TRANSFER_CHANNELS.start, runId, options);

export const cancelTransfer = (runId: string) =>
  call<void>(TRANSFER_CHANNELS.cancel, runId);

export const listRuns = () => call<TransferRun[]>(TRANSFER_CHANNELS.runs);

export const getRunLog = (runId: string) =>
  call<string[]>(TRANSFER_CHANNELS.log, runId);

export const deleteRun = (runId: string) =>
  call<void>(TRANSFER_CHANNELS.deleteRun, runId);

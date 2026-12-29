import { client } from '../config/client';
import type {
  TelemetryChoice,
  TelemetrySetupResult,
  TelemetryWindowError,
} from '../../types/telemetry';

export const getTelemetryChoice = async () => {
  const { data } = await client.get<{
    needsAnswer: boolean;
    choice: TelemetryChoice;
  }>('telemetry:choice:get');
  return data;
};

export const saveTelemetryChoice = async (choice: TelemetryChoice) => {
  await client.post<TelemetryChoice>('telemetry:choice:set', choice);
};

export const reportOpenTool = (tool: string | null) =>
  window.electron.ipcRenderer.sendMessage('telemetry:tool', tool);

export const reportSetup = (result: TelemetrySetupResult) =>
  window.electron.ipcRenderer.sendMessage('telemetry:setup', result);

const reportError = (error: unknown) => {
  if (!(error instanceof Error)) return;
  const { name, message } = error;
  // Work that was stopped on purpose, by the code editor for example.
  if (name === 'Canceled' || name === 'AbortError') return;
  const { code } = error as { code?: string | number };
  // The stack starts with the message, which can hold names of the user.
  const stack = error.stack?.replace(message, '');
  const details: TelemetryWindowError = { name, code, stack };
  window.electron.ipcRenderer.sendMessage('telemetry:error', details);
};

/** Reports the errors of the window that nothing else handled. */
export const watchWindowErrors = () => {
  window.addEventListener('error', (event) => reportError(event.error));
  window.addEventListener('unhandledrejection', (event) =>
    reportError(event.reason),
  );
};

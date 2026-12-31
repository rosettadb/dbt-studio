import { client } from '../config/client';
import { getErrorStackFrames } from '../../shared/errorStackFrames';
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

/** For who skips the setup before the question: not asked again. */
export const shareNothingUnlessAnswered = async () => {
  const { needsAnswer } = await getTelemetryChoice();
  if (needsAnswer) await saveTelemetryChoice({ usage: false, crash: false });
};

export const reportOpenTool = (tool: string | null) =>
  window.electron.ipcRenderer.sendMessage('telemetry:tool', tool);

export const reportSetup = (result: TelemetrySetupResult) =>
  window.electron.ipcRenderer.sendMessage('telemetry:setup', result);

const reportError = (error: unknown) => {
  if (!(error instanceof Error)) return;
  const { name } = error;
  // Work that was stopped on purpose, by the code editor for example.
  if (name === 'Canceled' || name === 'AbortError') return;
  const { code } = error as { code?: string | number };
  const stack = getErrorStackFrames(error);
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

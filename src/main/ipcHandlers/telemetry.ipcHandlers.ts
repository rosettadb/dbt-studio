import { ipcMain } from 'electron';
import TelemetryService from '../services/telemetry.service';
import type {
  TelemetryChoice,
  TelemetrySetupResult,
  TelemetryWindowError,
} from '../../types/telemetry';

const registerTelemetryHandlers = () => {
  ipcMain.handle('telemetry:choice:get', () => TelemetryService.getChoice());

  ipcMain.handle('telemetry:choice:set', (_event, choice: TelemetryChoice) =>
    TelemetryService.setChoice(choice),
  );

  // Sent without waiting for an answer.
  ipcMain.on('telemetry:tool', (_event, tool: string | null) =>
    TelemetryService.setOpenTool(tool),
  );

  ipcMain.on('telemetry:setup', (_event, result: TelemetrySetupResult) =>
    TelemetryService.recordSetup(result),
  );

  ipcMain.on('telemetry:error', (_event, error: TelemetryWindowError) =>
    TelemetryService.recordError('window', error),
  );
};

export default registerTelemetryHandlers;

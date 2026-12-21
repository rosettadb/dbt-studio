import { ipcMain } from 'electron';
import type {
  TelemetryConsentUpdate,
  TelemetryRendererErrorInput,
  TelemetryRendererTrackInput,
} from '../../types/telemetry';
import type { TelemetryChannels } from '../../types/ipc';
import TelemetryService from '../services/telemetry.service';

const handlerChannels: TelemetryChannels[] = [
  'telemetry:track',
  'telemetry:error',
  'telemetry:state:get',
  'telemetry:consent:set',
  'telemetry:audit:list',
  'telemetry:id:rotate',
  'telemetry:data:clear',
];

const removeTelemetryIpcHandlers = () => {
  handlerChannels.forEach((channel) => {
    ipcMain.removeHandler(channel);
  });
};

const registerTelemetryHandlers = () => {
  removeTelemetryIpcHandlers();

  ipcMain.handle('telemetry:state:get', async () => {
    return TelemetryService.getState();
  });

  ipcMain.handle(
    'telemetry:consent:set',
    async (_event, update: TelemetryConsentUpdate) => {
      return TelemetryService.setConsent(update ?? {});
    },
  );

  ipcMain.handle('telemetry:audit:list', async (_event, limit?: number) => {
    return TelemetryService.getAuditLog(
      typeof limit === 'number' ? limit : 200,
    );
  });

  ipcMain.handle('telemetry:id:rotate', async () => {
    return TelemetryService.rotateInstallationId();
  });

  ipcMain.handle('telemetry:data:clear', async () => {
    return TelemetryService.clearLocalData();
  });

  ipcMain.handle(
    'telemetry:track',
    async (_event, payload: TelemetryRendererTrackInput) => {
      if (!payload || typeof payload.event !== 'string') return;
      TelemetryService.trackRendererEvent(payload.event, payload.properties);
    },
  );

  ipcMain.handle(
    'telemetry:error',
    async (_event, payload: TelemetryRendererErrorInput) => {
      if (!payload || typeof payload.kind !== 'string') return;
      TelemetryService.trackRendererError(payload);
    },
  );
};

export default registerTelemetryHandlers;

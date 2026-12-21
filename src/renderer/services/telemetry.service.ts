import type {
  TelemetryAuditEntry,
  TelemetryConsentUpdate,
  TelemetryRendererErrorInput,
  TelemetryRendererTrackInput,
  TelemetryState,
} from '../../types/telemetry';

const invoke = <T>(
  channel:
    | 'telemetry:state:get'
    | 'telemetry:consent:set'
    | 'telemetry:audit:list'
    | 'telemetry:id:rotate'
    | 'telemetry:data:clear'
    | 'telemetry:track'
    | 'telemetry:error',
  payload?: unknown,
): Promise<T> => {
  if (typeof window === 'undefined' || !window.electron?.ipcRenderer) {
    return Promise.reject(new Error('Electron IPC bridge unavailable'));
  }
  return window.electron.ipcRenderer.invoke(channel, payload) as Promise<T>;
};

export const telemetryRendererService = {
  getState: (): Promise<TelemetryState> =>
    invoke<TelemetryState>('telemetry:state:get'),

  setConsent: (update: TelemetryConsentUpdate): Promise<TelemetryState> =>
    invoke<TelemetryState>('telemetry:consent:set', update),

  getAuditLog: (limit = 200): Promise<TelemetryAuditEntry[]> =>
    invoke<TelemetryAuditEntry[]>('telemetry:audit:list', limit),

  rotateInstallationId: (): Promise<TelemetryState> =>
    invoke<TelemetryState>('telemetry:id:rotate'),

  clearLocalData: (): Promise<TelemetryState> =>
    invoke<TelemetryState>('telemetry:data:clear'),

  track: (
    event: TelemetryRendererTrackInput['event'],
    properties?: TelemetryRendererTrackInput['properties'],
  ): void => {
    invoke<void>('telemetry:track', { event, properties }).catch(() => {
      // Telemetry failures must never disrupt renderer UX.
    });
  },

  reportError: (payload: TelemetryRendererErrorInput): void => {
    invoke<void>('telemetry:error', payload).catch(() => {
      // Telemetry failures must never disrupt renderer UX.
    });
  },
};

// Install global renderer error listeners once when running inside Electron,
// avoiding any extra React provider/boundary wrapper in App.tsx.
const installGlobalRendererErrorListeners = (): void => {
  if (typeof window === 'undefined' || !window.electron?.ipcRenderer) return;
  const flag = '__rosettaTelemetryErrorListenersInstalled';
  const win = window as unknown as Record<string, unknown>;
  if (win[flag]) return;
  win[flag] = true;

  const getRoute = () =>
    window.location.hash.replace(/^#/, '') || window.location.pathname;

  window.addEventListener('error', (event: ErrorEvent) => {
    telemetryRendererService.reportError({
      kind: 'renderer_unhandled',
      route: getRoute(),
      errorName: event.error?.name || 'Error',
      message: event.message || event.error?.message || 'Renderer error',
    });
  });

  window.addEventListener(
    'unhandledrejection',
    (event: PromiseRejectionEvent) => {
      const { reason } = event;
      telemetryRendererService.reportError({
        kind: 'renderer_unhandled',
        route: getRoute(),
        errorName: reason instanceof Error ? reason.name : 'UnhandledRejection',
        message:
          reason instanceof Error ? reason.message : String(reason ?? ''),
      });
    },
  );
};

installGlobalRendererErrorListeners();

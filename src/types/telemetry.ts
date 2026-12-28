/** What the user agreed to share. */
export type TelemetryChoice = {
  usage: boolean;
  crash: boolean;
};

export type TelemetryErrorSource = 'main' | 'window' | 'process' | 'action';

/** An error of the window, as it is handed to the main process. */
export type TelemetryWindowError = {
  name: string;
  code?: string | number;
  stack?: string;
};

export type TelemetrySetupResult = 'finished' | 'skipped';

export type TelemetryUsage = {
  isNewInstall: boolean;
  updatedFrom?: string;
  secondsOpen: number;
  /** Seconds each tool was on screen while Studio was the window in front. */
  secondsPerTool: Record<string, number>;
  setup?: TelemetrySetupResult;
  installs: { type: string; succeeded: boolean; duration: string }[];
};

export type TelemetryCrash = {
  closedNormally: boolean;
  /** Never the message of an error: it can hold table names or file paths. */
  errors: {
    source: TelemetryErrorSource;
    name: string;
    code?: string;
    /** The file and line of Studio's code, or the name of the action. */
    place?: string;
    count: number;
  }[];
};

/** One run of the app. */
export type TelemetrySession = {
  /** Random, and the same in every run on this computer. */
  installationId: string;
  /** New in every run. */
  sessionId: string;
  startedAt: string;
  appVersion: string;
  os: string;
  arch: string;
  usage?: TelemetryUsage;
  crash?: TelemetryCrash;
};

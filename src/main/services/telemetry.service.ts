import { app, BrowserWindow, net, powerMonitor } from 'electron';
import Store from 'electron-store';
import fs from 'fs-extra';
import path from 'path';
import { v4 as uuidV4, validate as isUuid } from 'uuid';
import { gzipSync } from 'zlib';
import type {
  TelemetryChoice,
  TelemetryErrorSource,
  TelemetrySession,
  TelemetrySetupResult,
  TelemetryUsage,
} from '../../types/telemetry';
import { getErrorStackFrames } from '../../shared/errorStackFrames';
import { ROSETTA_CLOUD_BASE_URL } from '../utils/constants';
import { registerFactoryResetTargets } from './factoryResetTargets';

// Where telemetry is sent. Empty with `npm start`: our own testing must not
// count as real use, so nothing leaves the computer then.
const getTelemetryUrl = (): string =>
  process.env.ROSETTA_TELEMETRY_URL ||
  (app.isPackaged ? `${ROSETTA_CLOUD_BASE_URL}/api/telemetry/sessions` : '');

const CLOSE_SEND_TIMEOUT_MS = 1_500;
const OPEN_SEND_TIMEOUT_MS = 10_000;
const SAVE_TOOL_TIME_EVERY_MS = 5 * 60_000;
const COMPRESS_FROM_BYTES = 10 * 1024;
// What is kept on this computer while the server can't be reached.
const MAX_UNSENT_SESSIONS = 20;
const MAX_ERRORS_PER_SESSION = 50;

// The sidebar items of Studio. Tools of other extensions count as 'other':
// their name could say something about the user.
const KNOWN_TOOLS = [
  'home',
  'project',
  'sql',
  'notebooks',
  'analytics',
  'cloud-explorer',
  'data-lake',
  'flows',
  'ai-workspace',
  'connections',
  'settings',
];

// What Studio installs. Others count as 'other', like the tools.
const KNOWN_INSTALLS = [
  'install:app-update',
  'install:dbt',
  'install:dbt-charts',
  'install:flowfile',
  'install:notebook',
  'install:pyiceberg',
  'install:pyspark',
  'install:python',
  'install:rosetta',
  'install:runner',
  'install:sqlglot',
];

const durationRange = (milliseconds: number): string => {
  const minutes = milliseconds / 60_000;
  if (minutes < 1) return 'under 1 min';
  if (minutes < 5) return '1-5 min';
  if (minutes < 15) return '5-15 min';
  return 'over 15 min';
};

// The place in Studio's own code, never the folders before it: those can
// hold the name of the user.
const placeInStudio = (error: Record<string, unknown>): string | undefined => {
  const stack = getErrorStackFrames(error);
  if (!stack) return undefined;
  const source =
    /^ +at .*[\\/](src[\\/](?:main|renderer|extensions|extensionHost|extensionApi|connections|shared)[\\/][\w.\\/-]+\.[jt]sx?:\d+):\d+\)?$/m.exec(
      stack,
    );
  if (source) return source[1].replace(/\\/g, '/');
  return /^ +at .*[\\/]((?:main|renderer|preload)\.js:\d+:\d+)\)?$/m.exec(
    stack,
  )?.[1];
};

// A damaged file must not keep Studio from starting.
const isWholeSession = (session: any): session is TelemetrySession =>
  typeof session?.sessionId === 'string' &&
  (!session.crash || Array.isArray(session.crash.errors));

const plainWord = (value: unknown): string | undefined => {
  const text = String(value ?? '');
  return /^[\w-]{1,60}$/.test(text) ? text : undefined;
};

/**
 * Keeps one small record of each run in a local file, and sends it when
 * Studio closes. What could not be sent then (a crash, no connection) is
 * sent the next time it opens. Nothing is recorded before the user agreed.
 */
export default class TelemetryService {
  private static folder = '';

  private static choice: TelemetryChoice | null = null;

  private static session: TelemetrySession | null = null;

  /** Earlier runs that were not sent yet. */
  private static unsentSessions: TelemetrySession[] = [];

  private static previousVersion = '';

  /** Later than the start of the session if usage was turned on later. */
  private static usageStartedAtMs = 0;

  private static openTool: string | null = null;

  /** Since when the open tool is counted; null while Studio is not in front. */
  private static countingSince: number | null = null;

  private static closing: Promise<void> | null = null;

  private static isSendingEarlierSessions = false;

  private static readonly installedExtensionActions = new Set<string>();

  static start(): void {
    if (process.env.E2E_TESTING === 'true') return;
    this.folder = path.join(app.getPath('userData'), 'telemetry');
    registerFactoryResetTargets(() => [
      { category: 'telemetry', target: this.folder },
    ]);
    this.previousVersion = this.readPreviousVersion();

    try {
      this.choice = fs.readJsonSync(this.choiceFile);
      this.rememberVersion();
    } catch {
      // Not asked yet.
    }
    try {
      const sessions = fs.readJsonSync(this.unsentFile);
      if (Array.isArray(sessions)) {
        this.unsentSessions = sessions.filter(isWholeSession);
      }
    } catch {
      // Everything was sent.
    }

    app.on('browser-window-blur', () => this.pauseToolTime());
    app.on('browser-window-focus', () => this.resumeToolTime());
    powerMonitor.on('suspend', () => this.pauseToolTime());
    powerMonitor.on('lock-screen', () => this.pauseToolTime());
    powerMonitor.on('resume', () => this.resumeToolTime());
    powerMonitor.on('unlock-screen', () => this.resumeToolTime());
    // Otherwise a crash loses all the time since the last change of tool.
    setInterval(() => this.saveToolTime(), SAVE_TOOL_TIME_EVERY_MS);
    // The computer shuts down: Studio is ended without being asked to quit,
    // which is not a crash. Windows tells the windows, the others the app.
    app.on('browser-window-created', (_event, window) => {
      window.on('session-end', () => this.endSession());
    });
    powerMonitor.on('shutdown', () => this.endSession());

    this.applyChoiceToSession();
    this.save();
    this.sendEarlierSessions();
  }

  /** Whether the popup has to ask, and what was answered. */
  static getChoice(): { needsAnswer: boolean; choice: TelemetryChoice } {
    return {
      needsAnswer: this.folder !== '' && this.choice === null,
      choice: this.choice ?? { usage: false, crash: false },
    };
  }

  static setChoice(choice: TelemetryChoice): void {
    if (!this.folder) return;
    fs.outputJsonSync(this.choiceFile, choice);
    this.choice = choice;
    this.rememberVersion();
    this.applyChoiceToSession();
    this.save();
  }

  static setOpenTool(tool: string | null): void {
    this.pauseToolTime();
    this.openTool = tool && !KNOWN_TOOLS.includes(tool) ? 'other' : tool;
    this.resumeToolTime();
  }

  static recordSetup(result: TelemetrySetupResult): void {
    if (!this.session?.usage) return;
    this.session.usage.setup = result;
    this.save();
  }

  static recordInstall(
    type: string,
    succeeded: boolean,
    milliseconds: number,
  ): void {
    this.session?.usage?.installs.push({
      type: KNOWN_INSTALLS.includes(type) ? type : 'other',
      succeeded,
      duration: durationRange(milliseconds),
    });
    this.save();
  }

  /** The name of such an action could say something about the user. */
  static hideActionName(action: string): void {
    this.installedExtensionActions.add(action);
  }

  static recordError(
    source: TelemetryErrorSource,
    error: unknown,
    action?: string,
  ): void {
    const errors = this.session?.crash?.errors;
    if (!errors) return;
    const details = (error ?? {}) as Record<string, unknown>;
    const name = plainWord(details.name) ?? 'Error';
    const code = plainWord(details.code);
    const place =
      action && this.installedExtensionActions.has(action)
        ? 'extension'
        : (action ?? placeInStudio(details));
    const same = errors.find(
      (known) =>
        known.source === source &&
        known.name === name &&
        known.code === code &&
        known.place === place,
    );
    if (same) {
      // Saved with the next change, so an error in a loop does not write
      // the file again and again.
      same.count += 1;
      return;
    }
    if (errors.length >= MAX_ERRORS_PER_SESSION) return;
    errors.push({ source, name, code, place, count: 1 });
    this.save();
  }

  /** Marks this run as closed on purpose. It is sent the next time. */
  static endSession(): void {
    this.pauseToolTime();
    if (this.session?.crash) this.session.crash.closedNormally = true;
    this.save();
  }

  /** Ends this run and sends it. Quitting asks twice; it is sent once. */
  static close(): Promise<void> {
    this.closing ??= this.endAndSend();
    return this.closing;
  }

  private static async endAndSend(): Promise<void> {
    try {
      this.endSession();
      // Closed right after the start: the earlier ones are still on their way.
      const isOnlyCurrent = this.isSendingEarlierSessions;
      const sessions = this.sessionsToSend().filter(
        (session) => !isOnlyCurrent || session === this.session,
      );
      if (await this.send(sessions, CLOSE_SEND_TIMEOUT_MS)) {
        this.session = null;
        if (!isOnlyCurrent) this.unsentSessions = [];
        this.save();
      }
    } catch {
      // Closing the app never fails because of this.
    }
  }

  private static async sendEarlierSessions(): Promise<void> {
    this.isSendingEarlierSessions = true;
    const wereSent = await this.send(
      this.sessionsToSend(false),
      OPEN_SEND_TIMEOUT_MS,
    );
    this.isSendingEarlierSessions = false;
    if (wereSent) {
      this.unsentSessions = [];
      this.save();
    }
  }

  private static async send(
    sessions: TelemetrySession[],
    timeoutMs: number,
  ): Promise<boolean> {
    const url = getTelemetryUrl();
    if (!url || sessions.length === 0) return false;
    try {
      const json = Buffer.from(JSON.stringify(sessions));
      const isLarge = json.length > COMPRESS_FROM_BYTES;
      const response = await net.fetch(url, {
        method: 'POST',
        // It goes to Rosetta Cloud, where the user may be logged in: the
        // login must not be sent along.
        credentials: 'omit',
        headers: {
          'Content-Type': 'application/json',
          ...(isLarge ? { 'Content-Encoding': 'gzip' } : {}),
        },
        body: isLarge ? gzipSync(json) : json,
        signal: AbortSignal.timeout(timeoutMs),
      });
      // 400: the server will never take these, so they are not kept.
      return response.ok || response.status === 400;
    } catch {
      return false;
    }
  }

  private static applyChoiceToSession(): void {
    this.pauseToolTime();
    // Turned off also means: what was not sent yet is never sent.
    this.unsentSessions = this.unsentSessions.map((session) => ({
      ...session,
      usage: this.choice?.usage ? session.usage : undefined,
      crash: this.choice?.crash ? session.crash : undefined,
    }));
    if (!this.choice?.usage && !this.choice?.crash) {
      this.session = null;
      try {
        fs.removeSync(this.installationFile);
      } catch {
        // It is not sent anymore either way.
      }
      return;
    }
    if (!this.session) {
      // Only what comes after the answer counts.
      this.session = {
        installationId: this.getOrCreateInstallationId(),
        sessionId: uuidV4(),
        startedAt: new Date().toISOString(),
        appVersion: app.getVersion(),
        os: process.platform,
        arch: process.arch,
      };
    }
    if (!this.choice.usage) {
      this.session.usage = undefined;
    } else if (!this.session.usage) {
      this.usageStartedAtMs = Date.now();
      this.session.usage = this.newUsage();
    }
    this.session.crash = this.choice.crash
      ? (this.session.crash ?? { closedNormally: false, errors: [] })
      : undefined;
    this.resumeToolTime();
  }

  // Counts computers instead of runs. Not the id of the old tracker: that
  // one was sent together with the name of the computer.
  private static getOrCreateInstallationId(): string {
    try {
      const saved = fs.readJsonSync(this.installationFile).installationId;
      if (isUuid(saved)) return saved;
    } catch {
      // The first run after the user agreed.
    }
    const installationId = uuidV4();
    try {
      fs.writeJsonSync(this.installationFile, { installationId });
    } catch {
      // This run counts as a computer of its own then.
    }
    return installationId;
  }

  private static newUsage(): TelemetryUsage {
    const isUpdate =
      this.previousVersion !== '' && this.previousVersion !== app.getVersion();
    return {
      isNewInstall: this.previousVersion === '',
      ...(isUpdate ? { updatedFrom: this.previousVersion } : {}),
      secondsOpen: 0,
      secondsPerTool: {},
      installs: [],
    };
  }

  private static resumeToolTime(): void {
    if (this.countingSince !== null || !this.openTool) return;
    if (BrowserWindow.getFocusedWindow()) this.countingSince = Date.now();
  }

  /** Writes nothing while Studio is not in front: no time is counted then. */
  private static saveToolTime(): void {
    if (this.countingSince === null) return;
    this.pauseToolTime();
    this.resumeToolTime();
  }

  private static pauseToolTime(): void {
    if (this.countingSince === null) return;
    const usage = this.session?.usage;
    if (usage && this.openTool) {
      const seconds = (Date.now() - this.countingSince) / 1000;
      usage.secondsPerTool[this.openTool] = Math.round(
        (usage.secondsPerTool[this.openTool] ?? 0) + seconds,
      );
    }
    this.countingSince = null;
    this.save();
  }

  /** The runs that have something to tell, the current one last. */
  private static sessionsToSend(withCurrent = true): TelemetrySession[] {
    return [
      ...this.unsentSessions,
      ...(withCurrent && this.session ? [this.session] : []),
    ]
      .filter(
        ({ usage, crash }) =>
          usage || (crash && (!crash.closedNormally || crash.errors.length)),
      )
      .slice(-MAX_UNSENT_SESSIONS);
  }

  private static save(): void {
    // Made when the user answers, and gone after a factory reset.
    if (!this.folder || !fs.existsSync(this.folder)) return;
    if (this.session?.usage) {
      this.session.usage.secondsOpen = Math.round(
        (Date.now() - this.usageStartedAtMs) / 1000,
      );
    }
    const sessions = this.sessionsToSend();
    const newFile = `${this.unsentFile}.new`;
    try {
      if (sessions.length > 0) {
        // Replaced in one step: a write that is cut off must not cost the
        // sessions that were saved before.
        fs.writeJsonSync(newFile, sessions);
        fs.renameSync(newFile, this.unsentFile);
      } else {
        fs.removeSync(newFile);
        fs.removeSync(this.unsentFile);
      }
    } catch {
      // A full or locked disk must not get in the way of the user.
    }
  }

  // The old tracker kept the last version here, next to an id of the
  // computer: the version tells an update from a new install, the id goes.
  private static readPreviousVersion(): string {
    try {
      const store: any = new Store();
      store.delete('clientId');
      store.delete('clientIdCreatedAt');
      return store.get('lastVersion') || '';
    } catch {
      return '';
    }
  }

  // Only once the user answered: until then, the next start is still the
  // first one of a new install or an update.
  private static rememberVersion(): void {
    try {
      const store: any = new Store();
      store.set('lastVersion', app.getVersion());
    } catch {
      // Counted again the next time then.
    }
  }

  private static get choiceFile(): string {
    return path.join(this.folder, 'choice.json');
  }

  private static get installationFile(): string {
    return path.join(this.folder, 'installation.json');
  }

  private static get unsentFile(): string {
    return path.join(this.folder, 'unsent.json');
  }
}

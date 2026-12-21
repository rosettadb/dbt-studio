import { app } from 'electron';
import Store from 'electron-store';
import { v4 as uuidv4 } from 'uuid';
import type {
  TelemetryAuditEntry,
  TelemetryCategory,
  TelemetryConsentUpdate,
  TelemetryRendererErrorInput,
  TelemetryState,
} from '../../types/telemetry';
import type { StoreSchema } from '../../types/backend';
import SettingsService from './settings.service';
import {
  detectAppDistribution,
  ResolvedTelemetryPolicy,
  resolveTelemetryPolicy,
} from '../utils/telemetry/policy';
import {
  bucketDurationMs,
  bucketSessionMinutes,
  bucketStartupMs,
  CRASH_GATED_EVENTS,
  isKnownTelemetryEvent,
  normalizeRouteGroup,
  normalizeRuntimeType,
  RENDERER_ALLOWED_EVENTS,
  sanitizeAttributes,
  sanitizeText,
  sanitizeTopAppFrame,
  TELEMETRY_EVENT_SCHEMAS,
  TelemetryEventName,
  TelemetryEventProps,
} from '../utils/telemetry/privacy';
import {
  BatchTransport,
  DailyRollupStore,
  PersistedTelemetryState,
  TelemetryHttpSender,
  TelemetryStorage,
} from '../utils/telemetry/transport';

const IPC_ERROR_COOLDOWN_MS = 10_000;
const IPC_ERROR_MAX_CACHE = 100;

function readLegacyAnalyticsSeed():
  | {
      clientId?: string;
      clientIdCreatedAt?: string;
      lastVersion?: string;
      lastVersionUpdatedAt?: string;
    }
  | undefined {
  try {
    const legacyStore = new Store<StoreSchema>({
      defaults: {
        clientId: '',
        clientIdCreatedAt: '',
        lastVersion: '',
        lastVersionUpdatedAt: '',
      },
    });
    const clientId = legacyStore.get('clientId');
    const lastVersion = legacyStore.get('lastVersion');
    if (!clientId && !lastVersion) return undefined;
    return {
      clientId: clientId || undefined,
      clientIdCreatedAt: legacyStore.get('clientIdCreatedAt') || undefined,
      lastVersion: lastVersion || undefined,
      lastVersionUpdatedAt:
        legacyStore.get('lastVersionUpdatedAt') || undefined,
    };
  } catch {
    return undefined;
  }
}

function extractErrorDetails(error: unknown): {
  errorName: string;
  errorCode?: string;
  message: string;
  stack?: string;
} {
  if (error instanceof Error) {
    const codeRaw = (error as { code?: unknown }).code;
    const errorCode =
      typeof codeRaw === 'string' || typeof codeRaw === 'number'
        ? sanitizeText(String(codeRaw), 64)
        : undefined;
    return {
      errorName: sanitizeText(error.name || 'Error', 64) || 'Error',
      errorCode: errorCode || undefined,
      message: sanitizeText(error.message || '', 256),
      stack: error.stack,
    };
  }
  return {
    errorName: 'Error',
    message: sanitizeText(String(error ?? ''), 256),
  };
}

class TelemetryServiceImpl {
  private storage: TelemetryStorage | null = null;

  private rollup: DailyRollupStore | null = null;

  private transport: BatchTransport | null = null;

  private persistedState: PersistedTelemetryState | null = null;

  private policy: ResolvedTelemetryPolicy = resolveTelemetryPolicy({
    userUsageEnabled: false,
    userCrashEnabled: false,
    consentPrompted: false,
  });

  private readonly sessionId = uuidv4();

  private readonly sessionStartMs = Date.now();

  private initialized = false;

  private recentErrorKeys = new Map<string, number>();

  async initialize(options?: {
    baseDir?: string;
    sender?: TelemetryHttpSender;
    env?: Record<string, string | undefined>;
    enterprisePolicyPath?: string;
  }): Promise<void> {
    if (this.initialized) return;
    this.initialized = true;

    this.storage = new TelemetryStorage(options?.baseDir, !options?.baseDir);
    this.rollup = new DailyRollupStore(this.storage);
    this.persistedState = this.storage.loadOrCreateState(
      options?.baseDir ? undefined : readLegacyAnalyticsSeed(),
    );

    let userUsageEnabled = true;
    let userCrashEnabled = true;
    let consentPrompted = false;
    try {
      const settings = await SettingsService.loadSettings();
      userUsageEnabled = settings.telemetryUsageEnabled ?? true;
      userCrashEnabled = settings.telemetryCrashEnabled ?? true;
      consentPrompted = Boolean(settings.telemetryConsentPrompted);
    } catch {
      // Fail closed to disabled if settings cannot be read yet.
      userUsageEnabled = false;
      userCrashEnabled = false;
    }

    this.policy = resolveTelemetryPolicy({
      userUsageEnabled,
      userCrashEnabled,
      consentPrompted,
      env: options?.env,
      enterprisePolicyPath: options?.enterprisePolicyPath,
    });

    this.transport = new BatchTransport({
      storage: this.storage,
      getPolicy: () => this.policy,
      getIdentity: () => ({
        installationId: this.persistedState?.installationId || 'unknown',
        sessionId: this.sessionId,
      }),
      sender: options?.sender,
    });

    this.syncTransportWithPolicy();
  }

  private syncTransportWithPolicy(): void {
    if (!this.transport) return;
    const shouldRun =
      this.policy.effectiveUsageEnabled || this.policy.effectiveCrashEnabled;

    if (shouldRun && !this.transport.isRunning()) {
      this.transport.start();
    } else if (!shouldRun && this.transport.isRunning()) {
      this.transport.stop();
    }
  }

  getState(): TelemetryState {
    const installationId = this.persistedState?.installationId ?? '';
    return {
      usageEnabled: this.policy.usageEnabled,
      crashEnabled: this.policy.crashEnabled,
      effectiveUsageEnabled: this.policy.effectiveUsageEnabled,
      effectiveCrashEnabled: this.policy.effectiveCrashEnabled,
      usageLocked: this.policy.usageLocked,
      crashLocked: this.policy.crashLocked,
      locked: this.policy.locked,
      overrideReason: this.policy.overrideReason,
      consentPrompted: this.policy.consentPrompted,
      installationId,
      endpoint: this.policy.endpoint,
      isCustomEndpoint: this.policy.isCustomEndpoint,
      isDebugDryRun: this.policy.isDebugDryRun,
      queuedCount: this.storage?.getQueueCount() ?? 0,
    };
  }

  async setConsent(
    update: TelemetryConsentUpdate,
    env?: Record<string, string | undefined>,
    enterprisePolicyPath?: string,
  ): Promise<TelemetryState> {
    const nextUsage =
      typeof update.usageEnabled === 'boolean'
        ? update.usageEnabled
        : this.policy.usageEnabled;
    const nextCrash =
      typeof update.crashEnabled === 'boolean'
        ? update.crashEnabled
        : this.policy.crashEnabled;
    const nextPrompted =
      typeof update.consentPrompted === 'boolean'
        ? update.consentPrompted
        : this.policy.consentPrompted;

    try {
      await SettingsService.saveSettings({
        telemetryUsageEnabled: nextUsage,
        telemetryCrashEnabled: nextCrash,
        telemetryConsentPrompted: nextPrompted,
      });
    } catch {
      // Keep in-memory policy aligned even if settings persistence fails.
    }

    this.policy = resolveTelemetryPolicy({
      userUsageEnabled: nextUsage,
      userCrashEnabled: nextCrash,
      consentPrompted: nextPrompted,
      env,
      enterprisePolicyPath,
    });

    this.transport?.purgeDisabledCategories(
      this.policy.effectiveUsageEnabled,
      this.policy.effectiveCrashEnabled,
    );

    this.syncTransportWithPolicy();
    return this.getState();
  }

  rotateInstallationId(): TelemetryState {
    if (this.storage) {
      this.persistedState = this.storage.rotateInstallationId();
    }
    return this.getState();
  }

  getAuditLog(limit = 200): TelemetryAuditEntry[] {
    return this.storage?.readAuditEntries(limit) ?? [];
  }

  clearLocalData(): TelemetryState {
    this.storage?.clearLocalData();
    return this.getState();
  }

  private canEmitEvent(eventName: TelemetryEventName): boolean {
    if (!this.transport?.isRunning()) return false;
    if (CRASH_GATED_EVENTS.has(eventName)) {
      return this.policy.effectiveCrashEnabled;
    }
    if (eventName === 'runtime.install_failed') {
      return (
        this.policy.effectiveUsageEnabled || this.policy.effectiveCrashEnabled
      );
    }
    return this.policy.effectiveUsageEnabled;
  }

  track<K extends TelemetryEventName>(
    eventName: K,
    properties: TelemetryEventProps<K>,
  ): boolean {
    if (!this.canEmitEvent(eventName) || !this.transport) {
      return false;
    }

    const schema = TELEMETRY_EVENT_SCHEMAS[eventName];
    const scrubbed = sanitizeAttributes(properties);
    const parsed = schema.safeParse(scrubbed);
    if (!parsed.success) {
      return false;
    }

    const category: TelemetryCategory =
      CRASH_GATED_EVENTS.has(eventName) ||
      (eventName === 'runtime.install_failed' &&
        !this.policy.effectiveUsageEnabled)
        ? 'crash'
        : 'usage';

    this.transport.enqueueEvent({
      name: eventName,
      category,
      ts: new Date().toISOString(),
      attrs: parsed.data as Record<string, unknown>,
    });

    return true;
  }

  trackRendererEvent(
    eventName: string,
    properties: Record<string, unknown> = {},
  ): boolean {
    if (!isKnownTelemetryEvent(eventName)) return false;
    if (!RENDERER_ALLOWED_EVENTS.has(eventName)) return false;
    return this.track(
      eventName,
      properties as TelemetryEventProps<typeof eventName>,
    );
  }

  trackRendererError(input: TelemetryRendererErrorInput): boolean {
    const eventName =
      input.kind === 'renderer_boundary'
        ? 'error.renderer_boundary'
        : 'error.renderer_unhandled';
    return this.track(eventName, {
      route_group: normalizeRouteGroup(input.route),
      error_name: sanitizeText(input.errorName || 'Error', 64) || 'Error',
      sanitized_message: sanitizeText(input.message || '', 256),
    });
  }

  private shouldThrottleError(dedupeKey: string): boolean {
    const now = Date.now();
    const last = this.recentErrorKeys.get(dedupeKey);
    if (last && now - last < IPC_ERROR_COOLDOWN_MS) {
      return true;
    }
    if (this.recentErrorKeys.size >= IPC_ERROR_MAX_CACHE) {
      const oldestKey = this.recentErrorKeys.keys().next().value;
      if (oldestKey) this.recentErrorKeys.delete(oldestKey);
    }
    this.recentErrorKeys.set(dedupeKey, now);
    return false;
  }

  trackIpcError(channel: string, error: unknown): boolean {
    if (!this.policy.effectiveCrashEnabled || !this.transport?.isRunning()) {
      return false;
    }
    const details = extractErrorDetails(error);
    const dedupeKey = `ipc:${channel}:${details.errorName}:${details.errorCode ?? ''}`;
    if (this.shouldThrottleError(dedupeKey)) return false;

    return this.track('error.ipc_failed', {
      ipc_channel: sanitizeText(channel, 100) || 'unknown',
      error_name: details.errorName,
      ...(details.errorCode ? { error_code: details.errorCode } : {}),
      sanitized_message: details.message,
    });
  }

  trackMainProcessError(
    kind: 'uncaught_main' | 'unhandled_rejection',
    error: unknown,
  ): boolean {
    if (!this.policy.effectiveCrashEnabled || !this.transport?.isRunning()) {
      return false;
    }
    const details = extractErrorDetails(error);
    const topFrame = sanitizeTopAppFrame(details.stack);
    const eventName =
      kind === 'uncaught_main'
        ? 'error.uncaught_main'
        : 'error.unhandled_rejection';

    return this.track(eventName, {
      error_name: details.errorName,
      ...(details.errorCode ? { error_code: details.errorCode } : {}),
      sanitized_message: details.message,
      ...(topFrame ? { top_app_frame: topFrame } : {}),
    });
  }

  trackProcessGone(
    processType: 'renderer' | 'gpu' | 'utility' | 'child',
    reason: string,
    exitCode?: number,
  ): boolean {
    return this.track('error.process_gone', {
      process_type: processType,
      reason: sanitizeText(reason || 'unknown', 64) || 'unknown',
      ...(typeof exitCode === 'number' ? { exit_code: exitCode } : {}),
    });
  }

  trackUpdateFailure(stage: 'check' | 'download', error: unknown): boolean {
    const details = extractErrorDetails(error);
    return this.track('app.update_check_failed', {
      error_name: details.errorName,
      ...(details.errorCode ? { error_code: details.errorCode } : {}),
      stage,
    });
  }

  recordRuntimeInstall(params: {
    taskType: string;
    startTimeMs: number;
    endTimeMs: number;
    succeeded: boolean;
    cancelled?: boolean;
    error?: unknown;
  }): void {
    const runtimeType = normalizeRuntimeType(params.taskType);
    const durationMs = Math.max(0, params.endTimeMs - params.startTimeMs);
    const durationBucket = bucketDurationMs(durationMs);

    if (params.succeeded) {
      this.track('runtime.install_completed', {
        runtime_type: runtimeType,
        success: true,
        cancelled: false,
        duration_bucket_ms: durationBucket,
      });
    } else {
      const details = params.error ? extractErrorDetails(params.error) : null;
      this.track('runtime.install_failed', {
        runtime_type: runtimeType,
        cancelled: Boolean(params.cancelled),
        duration_bucket_ms: durationBucket,
        ...(details?.errorCode ? { error_code: details.errorCode } : {}),
        ...(details?.errorName ? { error_name: details.errorName } : {}),
      });
    }
  }

  recordAppLaunch(appStartTimeMs: number, isFirstRun: boolean): void {
    const now = Date.now();
    const startupMs = Math.max(0, now - appStartTimeMs);
    const currentVersion = app.getVersion() || '0.0.0';
    const distribution = detectAppDistribution();

    if (this.persistedState && this.storage) {
      const previousVersion = this.persistedState.lastVersion;
      if (previousVersion !== currentVersion) {
        const recorded = !previousVersion
          ? this.track('app.installed', {
              version: currentVersion,
              distribution,
            })
          : this.track('app.updated', {
              version: currentVersion,
              previous_version: previousVersion,
              distribution,
            });
        if (recorded) {
          this.persistedState = {
            ...this.persistedState,
            lastVersion: currentVersion,
            lastVersionUpdatedAt: new Date().toISOString(),
          };
          this.storage.saveState(this.persistedState);
        }
      }
    }

    this.track('app.launched', {
      is_first_run: isFirstRun,
      startup_ms: startupMs,
      startup_bucket_ms: bucketStartupMs(startupMs),
    });
  }

  incrementDailyCounter(counterKey: string, delta = 1): void {
    if (!this.policy.effectiveUsageEnabled || !this.rollup) return;
    const rolledOver = this.rollup.increment(counterKey, delta);
    if (rolledOver) {
      this.track('daily.summary', rolledOver);
    }
  }

  async recordSessionEndAndFlush(
    quitReason: 'normal' | 'relaunch' = 'normal',
    timeoutMs = 1_500,
  ): Promise<void> {
    if (this.policy.effectiveUsageEnabled && this.transport?.isRunning()) {
      const drained = this.rollup?.drain();
      if (drained) {
        this.track('daily.summary', drained);
      }
      const durationMin = Math.max(
        0,
        (Date.now() - this.sessionStartMs) / 60_000,
      );
      this.track('app.session_ended', {
        duration_bucket_min: bucketSessionMinutes(durationMin),
        quit_reason: quitReason,
      });
    }

    await this.flush(timeoutMs);
  }

  async flush(timeoutMs = 1_500): Promise<void> {
    if (!this.transport?.isRunning()) return;
    await this.transport.flush(timeoutMs);
  }

  async shutdownForTests(): Promise<void> {
    this.transport?.stop();
    this.transport = null;
    this.storage?.dispose();
    this.storage = null;
    this.rollup = null;
    this.persistedState = null;
    this.recentErrorKeys.clear();
    this.initialized = false;
  }
}

const TelemetryService = new TelemetryServiceImpl();
export default TelemetryService;

export {
  DEFAULT_TELEMETRY_ENDPOINT,
  detectAppDistribution,
  getEnterprisePolicyPath,
  normalizeHttpEndpoint,
  parseOtlpHeaders,
  readEnterprisePolicy,
  resolveTelemetryPolicy,
} from '../utils/telemetry/policy';
export {
  bucketCpuCount,
  bucketDurationMs,
  bucketMemoryGb,
  bucketSessionMinutes,
  bucketSetupSeconds,
  bucketStartupMs,
  normalizeRouteGroup,
  normalizeRuntimeType,
  sanitizeAttributes,
  sanitizeText,
  sanitizeTopAppFrame,
  TELEMETRY_EVENT_SCHEMAS,
} from '../utils/telemetry/privacy';
export {
  BatchTransport,
  DailyRollupStore,
  TelemetryStorage,
} from '../utils/telemetry/transport';

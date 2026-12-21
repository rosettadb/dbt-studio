/* eslint-disable max-classes-per-file */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { app, net } from 'electron';
import { v4 as uuidv4 } from 'uuid';
import type {
  TelemetryAuditEntry,
  TelemetryBatchCategory,
  TelemetryEventBatch,
  TelemetryEventPayload,
  TelemetryResource,
} from '../../../types/telemetry';
import { registerFactoryResetTargets } from '../../services/factoryResetTargets';
import { detectAppDistribution, type ResolvedTelemetryPolicy } from './policy';
import { bucketCpuCount, bucketMemoryGb } from './privacy';

// ---------------------------------------------------------------------------
// Local persistence (state.json, queue.jsonl, audit.jsonl)
// ---------------------------------------------------------------------------

export const TELEMETRY_QUEUE_MAX_RECORDS = 500;
export const TELEMETRY_QUEUE_TTL_MS = 7 * 24 * 60 * 60 * 1000; // 7 days
export const TELEMETRY_QUEUE_MAX_BYTES = 2 * 1024 * 1024; // 2 MB
export const TELEMETRY_AUDIT_MAX_ENTRIES = 200;

export interface PersistedTelemetryState {
  installationId: string;
  installationIdCreatedAt: string;
  lastVersion: string;
  lastVersionUpdatedAt: string;
  dailyDateUtc: string;
  dailyCounters: Record<string, number>;
}

export interface QueuedBatchRecord {
  id: string;
  category: TelemetryBatchCategory;
  enqueuedAt: number;
  attempts: number;
  nextAttemptAt: number;
  eventNames: string[];
  bodyJson: string;
}

function getDefaultBaseDir(): string {
  try {
    return app.getPath('userData');
  } catch {
    return process.cwd();
  }
}

function safeReadJson<T>(filePath: string): T | null {
  try {
    if (!fs.existsSync(filePath)) return null;
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return null;
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
}

function atomicWriteFile(filePath: string, content: string): void {
  const dir = path.dirname(filePath);
  fs.mkdirSync(dir, { recursive: true });
  const tmpPath = `${filePath}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmpPath, content, 'utf8');
  fs.renameSync(tmpPath, filePath);
}

function parseJsonLines<T>(filePath: string): T[] {
  try {
    if (!fs.existsSync(filePath)) return [];
    const raw = fs.readFileSync(filePath, 'utf8');
    if (!raw.trim()) return [];
    const items: T[] = [];
    raw.split('\n').forEach((line) => {
      const trimmed = line.trim();
      if (!trimmed) return;
      try {
        items.push(JSON.parse(trimmed) as T);
      } catch {
        // Ignore corrupted line rather than failing startup.
      }
    });
    return items;
  } catch {
    return [];
  }
}

export function getUtcDateKey(now: Date = new Date()): string {
  return now.toISOString().slice(0, 10);
}

export class TelemetryStorage {
  private readonly dirPath: string;

  private readonly statePath: string;

  private readonly queuePath: string;

  private readonly auditPath: string;

  private unregisterFactoryReset: (() => void) | null = null;

  constructor(baseDir?: string, registerReset = true) {
    this.dirPath = path.join(baseDir ?? getDefaultBaseDir(), 'telemetry');
    this.statePath = path.join(this.dirPath, 'state.json');
    this.queuePath = path.join(this.dirPath, 'queue.jsonl');
    this.auditPath = path.join(this.dirPath, 'audit.jsonl');

    if (registerReset) {
      this.unregisterFactoryReset = registerFactoryResetTargets(() => [
        {
          category: 'Telemetry local state & queue',
          target: this.dirPath,
        },
      ]);
    }
  }

  getDirectoryPath(): string {
    return this.dirPath;
  }

  dispose(): void {
    this.unregisterFactoryReset?.();
    this.unregisterFactoryReset = null;
  }

  loadOrCreateState(legacySeed?: {
    clientId?: string;
    clientIdCreatedAt?: string;
    lastVersion?: string;
    lastVersionUpdatedAt?: string;
  }): PersistedTelemetryState {
    const existing = safeReadJson<Partial<PersistedTelemetryState>>(
      this.statePath,
    );
    const nowIso = new Date().toISOString();
    const todayUtc = getUtcDateKey();

    if (
      existing &&
      typeof existing.installationId === 'string' &&
      existing.installationId
    ) {
      return {
        installationId: existing.installationId,
        installationIdCreatedAt: existing.installationIdCreatedAt || nowIso,
        lastVersion: existing.lastVersion || '',
        lastVersionUpdatedAt: existing.lastVersionUpdatedAt || '',
        dailyDateUtc: existing.dailyDateUtc || todayUtc,
        dailyCounters:
          existing.dailyCounters && typeof existing.dailyCounters === 'object'
            ? existing.dailyCounters
            : {},
      };
    }

    const seeded: PersistedTelemetryState = {
      installationId:
        legacySeed?.clientId && legacySeed.clientId.trim()
          ? legacySeed.clientId.trim()
          : uuidv4(),
      installationIdCreatedAt: legacySeed?.clientIdCreatedAt || nowIso,
      lastVersion: legacySeed?.lastVersion || '',
      lastVersionUpdatedAt: legacySeed?.lastVersionUpdatedAt || '',
      dailyDateUtc: todayUtc,
      dailyCounters: {},
    };
    this.saveState(seeded);
    return seeded;
  }

  saveState(state: PersistedTelemetryState): void {
    atomicWriteFile(this.statePath, JSON.stringify(state, null, 2));
  }

  rotateInstallationId(): PersistedTelemetryState {
    const state = this.loadOrCreateState();
    const updated: PersistedTelemetryState = {
      ...state,
      installationId: uuidv4(),
      installationIdCreatedAt: new Date().toISOString(),
    };
    this.saveState(updated);
    return updated;
  }

  readQueue(nowMs = Date.now()): QueuedBatchRecord[] {
    const records = parseJsonLines<QueuedBatchRecord>(this.queuePath);
    const cutoff = nowMs - TELEMETRY_QUEUE_TTL_MS;
    const valid = records.filter(
      (record) =>
        record &&
        typeof record.id === 'string' &&
        typeof record.bodyJson === 'string' &&
        typeof record.enqueuedAt === 'number' &&
        record.enqueuedAt >= cutoff,
    );
    if (valid.length !== records.length) {
      this.writeQueue(valid);
    }
    return valid;
  }

  writeQueue(records: QueuedBatchRecord[]): void {
    if (records.length === 0) {
      if (fs.existsSync(this.queuePath)) {
        fs.unlinkSync(this.queuePath);
      }
      return;
    }

    let trimmed = records.slice(-TELEMETRY_QUEUE_MAX_RECORDS);
    let serialized = `${trimmed.map((r) => JSON.stringify(r)).join('\n')}\n`;
    while (
      trimmed.length > 1 &&
      Buffer.byteLength(serialized, 'utf8') > TELEMETRY_QUEUE_MAX_BYTES
    ) {
      trimmed = trimmed.slice(1);
      serialized = `${trimmed.map((r) => JSON.stringify(r)).join('\n')}\n`;
    }
    atomicWriteFile(this.queuePath, serialized);
  }

  enqueue(
    record: Omit<
      QueuedBatchRecord,
      'id' | 'enqueuedAt' | 'attempts' | 'nextAttemptAt'
    >,
    nowMs = Date.now(),
  ): QueuedBatchRecord {
    const queue = this.readQueue(nowMs);
    const next: QueuedBatchRecord = {
      id: uuidv4(),
      enqueuedAt: nowMs,
      attempts: 0,
      nextAttemptAt: nowMs,
      ...record,
    };
    queue.push(next);
    this.writeQueue(queue);
    return next;
  }

  getQueueCount(nowMs = Date.now()): number {
    return this.readQueue(nowMs).length;
  }

  clearQueue(): void {
    if (fs.existsSync(this.queuePath)) {
      fs.unlinkSync(this.queuePath);
    }
  }

  appendAuditEntry(entry: TelemetryAuditEntry): void {
    const entries = parseJsonLines<TelemetryAuditEntry>(this.auditPath);
    entries.push(entry);
    const trimmed = entries.slice(-TELEMETRY_AUDIT_MAX_ENTRIES);
    const serialized = `${trimmed.map((e) => JSON.stringify(e)).join('\n')}\n`;
    atomicWriteFile(this.auditPath, serialized);
  }

  readAuditEntries(limit = TELEMETRY_AUDIT_MAX_ENTRIES): TelemetryAuditEntry[] {
    const entries = parseJsonLines<TelemetryAuditEntry>(this.auditPath);
    const clamped = Math.max(1, Math.min(limit, TELEMETRY_AUDIT_MAX_ENTRIES));
    return entries.slice(-clamped).reverse();
  }

  clearAuditLog(): void {
    if (fs.existsSync(this.auditPath)) {
      fs.unlinkSync(this.auditPath);
    }
  }

  clearLocalData(): void {
    this.clearQueue();
    this.clearAuditLog();
  }
}

// ---------------------------------------------------------------------------
// Daily counter rollup store
// ---------------------------------------------------------------------------

const COUNTER_KEY_RE = /^[a-z0-9._-]{1,64}$/;

export interface FlushedDailySummary {
  date_utc: string;
  counters: Record<string, number>;
}

export class DailyRollupStore {
  private readonly storage: TelemetryStorage;

  constructor(storage: TelemetryStorage) {
    this.storage = storage;
  }

  increment(
    counterKey: string,
    delta = 1,
    now: Date = new Date(),
  ): FlushedDailySummary | null {
    if (
      !COUNTER_KEY_RE.test(counterKey) ||
      !Number.isFinite(delta) ||
      delta <= 0
    ) {
      return null;
    }

    const today = getUtcDateKey(now);
    const state = this.storage.loadOrCreateState();
    let rolledOver: FlushedDailySummary | null = null;

    if (state.dailyDateUtc && state.dailyDateUtc !== today) {
      if (Object.keys(state.dailyCounters).length > 0) {
        rolledOver = {
          date_utc: state.dailyDateUtc,
          counters: { ...state.dailyCounters },
        };
      }
      state.dailyDateUtc = today;
      state.dailyCounters = {};
    }

    state.dailyCounters[counterKey] =
      (state.dailyCounters[counterKey] ?? 0) + Math.trunc(delta);
    this.storage.saveState(state);
    return rolledOver;
  }

  drain(now: Date = new Date()): FlushedDailySummary | null {
    const state = this.storage.loadOrCreateState();
    const keys = Object.keys(state.dailyCounters);
    if (keys.length === 0) return null;

    const summary: FlushedDailySummary = {
      date_utc: state.dailyDateUtc || getUtcDateKey(now),
      counters: { ...state.dailyCounters },
    };
    state.dailyDateUtc = getUtcDateKey(now);
    state.dailyCounters = {};
    this.storage.saveState(state);
    return summary;
  }
}

// ---------------------------------------------------------------------------
// Plain JSON batch HTTP transport with disk-backed offline queue
// ---------------------------------------------------------------------------

const BACKOFF_SCHEDULE_MS = [
  30_000, // 30s
  60_000, // 1m
  300_000, // 5m
  900_000, // 15m
];

const DEFAULT_FLUSH_INTERVAL_MS = 60_000;
const MAX_BATCH_SIZE = 50;
const REQUEST_TIMEOUT_MS = 4_000;

export type TelemetryHttpSender = (
  url: string,
  bodyJson: string,
  headers: Record<string, string>,
  timeoutMs: number,
) => Promise<{ ok: boolean; status: number }>;

async function defaultHttpSender(
  url: string,
  bodyJson: string,
  headers: Record<string, string>,
  timeoutMs: number,
): Promise<{ ok: boolean; status: number }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const fetchFn =
      net && typeof net.fetch === 'function' ? net.fetch.bind(net) : fetch;
    const response = await fetchFn(url, {
      method: 'POST',
      headers,
      body: bodyJson,
      signal: controller.signal,
    });
    return { ok: response.ok, status: response.status };
  } catch {
    return { ok: false, status: 0 };
  } finally {
    clearTimeout(timer);
  }
}

function getOsMajorMinor(): string {
  try {
    const release = os.release() || '';
    const parts = release.split('.');
    if (parts.length >= 2) {
      return `${parts[0]}.${parts[1]}`;
    }
    return parts[0] || 'unknown';
  } catch {
    return 'unknown';
  }
}

function buildResource(
  envName: 'production' | 'development',
): TelemetryResource {
  let version = '0.0.0';
  try {
    version = app.getVersion() || '0.0.0';
  } catch {
    version = '0.0.0';
  }
  const cpuCount = os.cpus()?.length || 1;
  const totalMemoryBytes = os.totalmem();

  return {
    app_version: version,
    env: envName,
    os: process.platform,
    os_version: getOsMajorMinor(),
    arch: process.arch,
    distribution: detectAppDistribution(),
    cpu_bucket: bucketCpuCount(cpuCount),
    memory_gb_bucket: bucketMemoryGb(totalMemoryBytes),
  };
}

function resolveBatchCategory(
  events: TelemetryEventPayload[],
): TelemetryBatchCategory {
  let hasUsage = false;
  let hasCrash = false;
  events.forEach((event) => {
    if (event.category === 'crash') {
      hasCrash = true;
    } else {
      hasUsage = true;
    }
  });
  if (hasUsage && hasCrash) return 'mixed';
  return hasCrash ? 'crash' : 'usage';
}

function computeNextBackoff(attempts: number): number {
  const index = Math.min(attempts, BACKOFF_SCHEDULE_MS.length - 1);
  return BACKOFF_SCHEDULE_MS[index];
}

function buildHeaders(policy: ResolvedTelemetryPolicy): Record<string, string> {
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...policy.customHeaders,
  };
  if (!policy.isCustomEndpoint && policy.ingestKey) {
    headers['X-Rosetta-Telemetry-Key'] = policy.ingestKey;
  }
  return headers;
}

function buildEventsUrl(policy: ResolvedTelemetryPolicy): string {
  const base = policy.endpoint.replace(/\/+$/, '');
  if (base.endsWith('/v1/events')) {
    return base;
  }
  return `${base}/v1/events`;
}

export class BatchTransport {
  private readonly storage: TelemetryStorage;

  private readonly getPolicy: () => ResolvedTelemetryPolicy;

  private readonly getIdentity: () => {
    installationId: string;
    sessionId: string;
  };

  private readonly sender: TelemetryHttpSender;

  private readonly flushIntervalMs: number;

  private buffer: TelemetryEventPayload[] = [];

  private flushTimer: ReturnType<typeof setInterval> | null = null;

  private active = false;

  private flushing = false;

  constructor(options: {
    storage: TelemetryStorage;
    getPolicy: () => ResolvedTelemetryPolicy;
    getIdentity: () => { installationId: string; sessionId: string };
    sender?: TelemetryHttpSender;
    flushIntervalMs?: number;
  }) {
    this.storage = options.storage;
    this.getPolicy = options.getPolicy;
    this.getIdentity = options.getIdentity;
    this.sender = options.sender ?? defaultHttpSender;
    this.flushIntervalMs = options.flushIntervalMs ?? DEFAULT_FLUSH_INTERVAL_MS;
  }

  start(): void {
    if (this.active) return;
    this.active = true;
    this.flushTimer = setInterval(() => {
      this.flush(4_000).catch(() => undefined);
    }, this.flushIntervalMs);
    if (typeof this.flushTimer.unref === 'function') {
      this.flushTimer.unref();
    }
    this.flushQueue(4_000).catch(() => undefined);
  }

  stop(): void {
    this.active = false;
    this.buffer = [];
    if (this.flushTimer) {
      clearInterval(this.flushTimer);
      this.flushTimer = null;
    }
  }

  isRunning(): boolean {
    return this.active;
  }

  purgeDisabledCategories(usageEnabled: boolean, crashEnabled: boolean): void {
    this.buffer = this.buffer.filter((event) =>
      event.category === 'crash' ? crashEnabled : usageEnabled,
    );

    if (!usageEnabled && !crashEnabled) {
      this.storage.clearQueue();
      return;
    }

    const queued = this.storage.readQueue();
    if (queued.length === 0) return;

    const kept = queued.filter((record) => {
      if (record.category === 'usage') return usageEnabled;
      if (record.category === 'crash') return crashEnabled;
      return usageEnabled && crashEnabled;
    });
    if (kept.length !== queued.length) {
      this.storage.writeQueue(kept);
    }
  }

  enqueueEvent(event: TelemetryEventPayload): void {
    if (!this.active) return;
    this.buffer.push(event);
    if (this.buffer.length >= MAX_BATCH_SIZE) {
      this.flush(4_000).catch(() => undefined);
    }
  }

  private recordAudit(
    category: TelemetryBatchCategory,
    eventNames: string[],
    url: string,
    status: 'sent' | 'dry_run',
    bodyJson: string,
  ): void {
    let payload: unknown = bodyJson;
    try {
      payload = JSON.parse(bodyJson);
    } catch {
      payload = bodyJson;
    }
    this.storage.appendAuditEntry({
      id: uuidv4(),
      timestamp: new Date().toISOString(),
      category,
      eventNames,
      endpoint: url,
      status,
      payload,
    });
  }

  private async sendBatch(
    category: TelemetryBatchCategory,
    eventNames: string[],
    bodyJson: string,
    timeoutMs: number,
  ): Promise<'ok' | 'retryable_error' | 'permanent_error'> {
    const policy = this.getPolicy();
    const url = buildEventsUrl(policy);

    if (policy.isDebugDryRun && !policy.isCustomEndpoint) {
      this.recordAudit(category, eventNames, url, 'dry_run', bodyJson);
      return 'ok';
    }

    const headers = buildHeaders(policy);
    const result = await this.sender(url, bodyJson, headers, timeoutMs);
    if (result.ok) {
      this.recordAudit(category, eventNames, url, 'sent', bodyJson);
      return 'ok';
    }
    if (
      result.status >= 400 &&
      result.status < 500 &&
      result.status !== 408 &&
      result.status !== 429
    ) {
      return 'permanent_error';
    }
    return 'retryable_error';
  }

  private buildBatchPayload(events: TelemetryEventPayload[]): {
    category: TelemetryBatchCategory;
    eventNames: string[];
    bodyJson: string;
  } {
    const { installationId, sessionId } = this.getIdentity();
    const envName =
      process.env.NODE_ENV === 'development' ? 'development' : 'production';
    const batch: TelemetryEventBatch = {
      schema_version: 1,
      sent_at: new Date().toISOString(),
      resource: buildResource(envName),
      installation_id: installationId || 'unknown',
      session_id: sessionId,
      events,
    };
    return {
      category: resolveBatchCategory(events),
      eventNames: Array.from(new Set(events.map((e) => e.name))),
      bodyJson: JSON.stringify(batch),
    };
  }

  async flush(timeoutMs = 1_500): Promise<void> {
    if (!this.active) return;
    const deadline = Date.now() + Math.max(100, timeoutMs);

    let liveEndpointFailed = false;
    while (this.buffer.length > 0) {
      const events = this.buffer.splice(0, MAX_BATCH_SIZE);
      const { category, eventNames, bodyJson } = this.buildBatchPayload(events);

      if (liveEndpointFailed || Date.now() >= deadline) {
        this.storage.enqueue({ category, eventNames, bodyJson });
        // eslint-disable-next-line no-continue
        continue;
      }

      const remaining = Math.max(100, deadline - Date.now());
      // eslint-disable-next-line no-await-in-loop
      const outcome = await this.sendBatch(
        category,
        eventNames,
        bodyJson,
        Math.min(REQUEST_TIMEOUT_MS, remaining),
      );
      if (outcome === 'retryable_error') {
        this.storage.enqueue({ category, eventNames, bodyJson });
        liveEndpointFailed = true;
      }
    }

    if (liveEndpointFailed) {
      return;
    }

    const remainingForQueue = deadline - Date.now();
    if (remainingForQueue > 50) {
      await this.flushQueue(remainingForQueue);
    }
  }

  async flushQueue(timeoutMs = 1_500): Promise<void> {
    if (this.flushing || !this.active) return;
    this.flushing = true;
    const deadline = Date.now() + Math.max(100, timeoutMs);

    try {
      const now = Date.now();
      const records = this.storage.readQueue(now);
      if (records.length === 0) return;

      const remaining: QueuedBatchRecord[] = [];
      for (let i = 0; i < records.length; i += 1) {
        const record = records[i];
        if (Date.now() >= deadline) {
          remaining.push(...records.slice(i));
          break;
        }
        if (record.nextAttemptAt > Date.now()) {
          remaining.push(record);
          // eslint-disable-next-line no-continue
          continue;
        }
        const perRequestTimeout = Math.max(
          100,
          Math.min(REQUEST_TIMEOUT_MS, deadline - Date.now()),
        );
        // eslint-disable-next-line no-await-in-loop
        const outcome = await this.sendBatch(
          record.category,
          record.eventNames,
          record.bodyJson,
          perRequestTimeout,
        );
        if (outcome === 'retryable_error') {
          const attempts = record.attempts + 1;
          remaining.push({
            ...record,
            attempts,
            nextAttemptAt: Date.now() + computeNextBackoff(attempts),
          });
        }
      }
      this.storage.writeQueue(remaining);
    } finally {
      this.flushing = false;
    }
  }
}

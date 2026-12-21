import fs from 'fs';
import os from 'os';
import path from 'path';
import SettingsService from '../../../src/main/services/settings.service';
import TelemetryService, {
  detectAppDistribution,
  TelemetryStorage,
} from '../../../src/main/services/telemetry.service';
import { collectFactoryResetTargets } from '../../../src/main/services/factoryResetTargets';
import type { TelemetryEventBatch } from '../../../src/types/telemetry';

describe('TelemetryService lightweight JSON batch export, privacy & offline queue', () => {
  let tmpDir: string;
  let savedSettings: Record<string, unknown>;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rosetta-telemetry-test-'));
    savedSettings = {
      telemetryUsageEnabled: false,
      telemetryCrashEnabled: false,
      telemetryConsentPrompted: false,
    };
    jest
      .spyOn(SettingsService, 'loadSettings')
      .mockImplementation(async () => savedSettings as any);
    jest
      .spyOn(SettingsService, 'saveSettings')
      .mockImplementation(async (patch) => {
        savedSettings = { ...savedSettings, ...patch };
      });
  });

  afterEach(async () => {
    await TelemetryService.shutdownForTests();
    jest.restoreAllMocks();
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('makes ZERO network requests and writes ZERO queue records when disabled in settings', async () => {
    const sender = jest.fn(async () => ({ ok: true, status: 200 }));
    await TelemetryService.initialize({
      baseDir: tmpDir,
      sender,
      env: { NODE_ENV: 'production' },
      enterprisePolicyPath: path.join(tmpDir, 'missing.json'),
    });

    TelemetryService.recordAppLaunch(Date.now() - 500, true);
    TelemetryService.trackIpcError('project:list', new Error('boom'));
    TelemetryService.recordRuntimeInstall({
      taskType: 'install:python',
      startTimeMs: Date.now() - 200,
      endTimeMs: Date.now(),
      succeeded: true,
    });
    await TelemetryService.recordSessionEndAndFlush('normal', 500);

    expect(sender).not.toHaveBeenCalled();
    expect(TelemetryService.getState().queuedCount).toBe(0);
    expect(TelemetryService.getAuditLog()).toHaveLength(0);
  });

  it('exports scrubbed plain JSON batches to /v1/events with ingest key and records Audit Log', async () => {
    const calls: Array<{
      url: string;
      body: string;
      headers: Record<string, string>;
    }> = [];
    const sender = jest.fn(async (url, body, headers) => {
      calls.push({ url, body, headers });
      return { ok: true, status: 200 };
    });

    const prodEnv = {
      NODE_ENV: 'production',
      ROSETTA_TELEMETRY_ENDPOINT: 'https://telemetry.rosettadb.io',
      ROSETTA_TELEMETRY_INGEST_KEY: 'ingest-test-key',
    };
    const missingPolicy = path.join(tmpDir, 'missing.json');

    await TelemetryService.initialize({
      baseDir: tmpDir,
      sender,
      env: prodEnv,
      enterprisePolicyPath: missingPolicy,
    });

    await TelemetryService.setConsent(
      { usageEnabled: true, crashEnabled: true, consentPrompted: true },
      prodEnv,
      missingPolicy,
    );

    const canaryError = new Error(
      `Failed on ${os.hostname()} with postgres://admin:topSecret99@db.corp:5432/prod and sk-ant-api03-1234567890abcdef`,
    );

    TelemetryService.recordAppLaunch(Date.now() - 1200, false);
    TelemetryService.trackIpcError('connectors:test', canaryError);
    TelemetryService.recordRuntimeInstall({
      taskType: 'install:dbt',
      startTimeMs: Date.now() - 400,
      endTimeMs: Date.now(),
      succeeded: true,
    });
    TelemetryService.incrementDailyCounter('sql.query_executed', 3);
    await TelemetryService.recordSessionEndAndFlush('normal', 1500);

    expect(calls.length).toBe(1);
    expect(calls[0].url).toBe('https://telemetry.rosettadb.io/v1/events');
    expect(calls[0].headers['X-Rosetta-Telemetry-Key']).toBe('ingest-test-key');

    const batch = JSON.parse(calls[0].body) as TelemetryEventBatch;
    expect(batch.schema_version).toBe(1);
    expect(batch.installation_id).toBeTruthy();
    expect(batch.session_id).toBeTruthy();
    expect(batch.resource.os).toBe(process.platform);

    const eventNames = batch.events.map((e) => e.name);
    expect(eventNames).toEqual(
      expect.arrayContaining([
        'app.installed',
        'app.launched',
        'error.ipc_failed',
        'runtime.install_completed',
        'daily.summary',
        'app.session_ended',
      ]),
    );

    // Zero canary PII in transmitted JSON body
    expect(calls[0].body).not.toContain('topSecret99');
    expect(calls[0].body).not.toContain('sk-ant-api03-1234567890abcdef');
    const hostname = os.hostname();
    expect(hostname.length >= 3 && calls[0].body.includes(hostname)).toBe(
      false,
    );

    // Audit log recorded sent batch & ID rotation / clearLocalData work
    const audit = TelemetryService.getAuditLog();
    expect(audit).toHaveLength(1);
    expect(audit[0].category).toBe('mixed');
    expect(audit[0].status).toBe('sent');

    const oldId = TelemetryService.getState().installationId;
    const rotated = TelemetryService.rotateInstallationId();
    expect(rotated.installationId).not.toBe(oldId);

    const cleared = TelemetryService.clearLocalData();
    expect(cleared.queuedCount).toBe(0);
    expect(TelemetryService.getAuditLog()).toHaveLength(0);
  });

  it('persists failed batches to offline queue, replays on reconnect, and purges queue on opt-out', async () => {
    let online = false;
    const sender = jest.fn(async () =>
      online ? { ok: true, status: 200 } : { ok: false, status: 0 },
    );
    const prodEnv = { NODE_ENV: 'production' };
    const missingPolicy = path.join(tmpDir, 'missing.json');

    await TelemetryService.initialize({
      baseDir: tmpDir,
      sender,
      env: prodEnv,
      enterprisePolicyPath: missingPolicy,
    });
    await TelemetryService.setConsent(
      { usageEnabled: true, crashEnabled: false, consentPrompted: true },
      prodEnv,
      missingPolicy,
    );

    TelemetryService.recordAppLaunch(Date.now() - 250, true);
    await TelemetryService.flush(1000);
    expect(TelemetryService.getState().queuedCount).toBe(1);

    // Reconnect and flush -> queue empties and audit log captures sent batch
    online = true;
    await TelemetryService.flush(1000);
    expect(TelemetryService.getState().queuedCount).toBe(0);
    expect(TelemetryService.getAuditLog()).toHaveLength(1);

    // Go offline again, queue a batch, then opt out -> queue immediately cleared
    online = false;
    TelemetryService.track('setup.started', {});
    await TelemetryService.flush(1000);
    expect(TelemetryService.getState().queuedCount).toBe(1);

    await TelemetryService.setConsent(
      { usageEnabled: false, crashEnabled: false },
      prodEnv,
      missingPolicy,
    );
    expect(TelemetryService.getState().queuedCount).toBe(0);
  });

  it('registers telemetry folder with factory reset and detects Flatpak distribution', async () => {
    const storage = new TelemetryStorage(tmpDir, true);
    const targets = await collectFactoryResetTargets();
    expect(targets.some((t) => t.target === storage.getDirectoryPath())).toBe(
      true,
    );
    storage.dispose();

    expect(
      detectAppDistribution('linux', { FLATPAK_ID: 'io.rosettadb.DbtStudio' }),
    ).toBe('flatpak');
    expect(detectAppDistribution('darwin', {})).toBe('dmg');
    expect(detectAppDistribution('win32', {})).toBe('nsis');
  });

  it('buckets total system memory from bytes, drops permanent 4xx batches, and purges partially disabled categories', async () => {
    jest.spyOn(os, 'totalmem').mockReturnValue(32 * 1024 * 1024 * 1024);

    let mode: 'offline' | 'bad_request' | 'online' = 'offline';
    const sentBatches: TelemetryEventBatch[] = [];
    const sender = jest.fn(async (_url, body) => {
      if (mode === 'offline') return { ok: false, status: 0 };
      if (mode === 'bad_request') return { ok: false, status: 400 };
      sentBatches.push(JSON.parse(body) as TelemetryEventBatch);
      return { ok: true, status: 202 };
    });

    const prodEnv = { NODE_ENV: 'production' };
    const missingPolicy = path.join(tmpDir, 'missing.json');

    await TelemetryService.initialize({
      baseDir: tmpDir,
      sender,
      env: prodEnv,
      enterprisePolicyPath: missingPolicy,
    });

    // Launch while opted out must not consume lastVersion.
    TelemetryService.recordAppLaunch(Date.now() - 100, true);

    await TelemetryService.setConsent(
      { usageEnabled: true, crashEnabled: true, consentPrompted: true },
      prodEnv,
      missingPolicy,
    );

    // Queue a usage batch while offline, then a crash batch while offline.
    TelemetryService.recordAppLaunch(Date.now() - 200, false);
    await TelemetryService.flush(1000);
    TelemetryService.trackIpcError('project:open', new Error('disk full'));
    await TelemetryService.flush(1000);
    expect(TelemetryService.getState().queuedCount).toBe(2);

    // Disable only usage analytics -> queued usage batch is purged, crash stays.
    await TelemetryService.setConsent(
      { usageEnabled: false, crashEnabled: true },
      prodEnv,
      missingPolicy,
    );
    expect(TelemetryService.getState().queuedCount).toBe(1);

    // runtime.install_failed with only crashEnabled is tagged as crash.
    TelemetryService.recordRuntimeInstall({
      taskType: 'install:dbt',
      startTimeMs: Date.now() - 100,
      endTimeMs: Date.now(),
      succeeded: false,
      error: new Error('network error'),
    });

    mode = 'online';
    await TelemetryService.flush(1000);
    expect(TelemetryService.getState().queuedCount).toBe(0);
    expect(sentBatches.length).toBeGreaterThanOrEqual(2);
    expect(sentBatches[0].resource.memory_gb_bucket).toBe('32+');
    const allSentEvents = sentBatches.flatMap((b) => b.events);
    expect(allSentEvents.every((e) => e.category === 'crash')).toBe(true);
    expect(allSentEvents.some((e) => e.name === 'runtime.install_failed')).toBe(
      true,
    );

    // Permanent 400 response is dropped instead of queued.
    mode = 'bad_request';
    TelemetryService.trackIpcError('project:save', new Error('bad payload'));
    await TelemetryService.flush(1000);
    expect(TelemetryService.getState().queuedCount).toBe(0);
  });
});

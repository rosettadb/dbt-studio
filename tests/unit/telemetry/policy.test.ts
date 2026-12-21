import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  DEFAULT_TELEMETRY_ENDPOINT,
  resolveTelemetryPolicy,
} from '../../../src/main/services/telemetry.service';

describe('Telemetry PolicyResolver', () => {
  let tmpDir: string;

  beforeEach(() => {
    tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), 'rosetta-policy-test-'));
  });

  afterEach(() => {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  });

  it('defaults to both toggles off in production until user opts in', () => {
    const policy = resolveTelemetryPolicy({
      userUsageEnabled: false,
      userCrashEnabled: false,
      consentPrompted: false,
      env: { NODE_ENV: 'production' },
      enterprisePolicyPath: path.join(tmpDir, 'missing.json'),
    });

    expect(policy.effectiveUsageEnabled).toBe(false);
    expect(policy.effectiveCrashEnabled).toBe(false);
    expect(policy.locked).toBe(false);
    expect(policy.overrideReason).toBeNull();
    expect(policy.endpoint).toBe(DEFAULT_TELEMETRY_ENDPOINT);
  });

  it('honors DO_NOT_TRACK=1 and ROSETTA_TELEMETRY_DISABLED=1 over user opt-in', () => {
    const dnt = resolveTelemetryPolicy({
      userUsageEnabled: true,
      userCrashEnabled: true,
      consentPrompted: true,
      env: { NODE_ENV: 'production', DO_NOT_TRACK: '1' },
      enterprisePolicyPath: path.join(tmpDir, 'missing.json'),
    });
    expect(dnt.effectiveUsageEnabled).toBe(false);
    expect(dnt.effectiveCrashEnabled).toBe(false);
    expect(dnt.locked).toBe(true);
    expect(dnt.overrideReason).toBe('env_var');

    const appFlag = resolveTelemetryPolicy({
      userUsageEnabled: true,
      userCrashEnabled: true,
      consentPrompted: true,
      env: { NODE_ENV: 'production', ROSETTA_TELEMETRY_DISABLED: '1' },
      enterprisePolicyPath: path.join(tmpDir, 'missing.json'),
    });
    expect(appFlag.effectiveUsageEnabled).toBe(false);
    expect(appFlag.overrideReason).toBe('env_var');
  });

  it('disables telemetry under CI, E2E_TESTING, test, and non-debug development', () => {
    const ci = resolveTelemetryPolicy({
      userUsageEnabled: true,
      userCrashEnabled: true,
      consentPrompted: true,
      env: { NODE_ENV: 'production', CI: 'true' },
      enterprisePolicyPath: path.join(tmpDir, 'missing.json'),
    });
    expect(ci.overrideReason).toBe('test_or_ci');
    expect(ci.effectiveUsageEnabled).toBe(false);

    const dev = resolveTelemetryPolicy({
      userUsageEnabled: true,
      userCrashEnabled: true,
      consentPrompted: true,
      env: { NODE_ENV: 'development' },
      enterprisePolicyPath: path.join(tmpDir, 'missing.json'),
    });
    expect(dev.overrideReason).toBe('development');
    expect(dev.effectiveUsageEnabled).toBe(false);
  });

  it('enables dry-run mode in dev when ROSETTA_TELEMETRY_DEBUG=true without custom endpoint', () => {
    const dryRun = resolveTelemetryPolicy({
      userUsageEnabled: true,
      userCrashEnabled: false,
      consentPrompted: true,
      env: { NODE_ENV: 'development', ROSETTA_TELEMETRY_DEBUG: 'true' },
      enterprisePolicyPath: path.join(tmpDir, 'missing.json'),
    });
    expect(dryRun.effectiveUsageEnabled).toBe(true);
    expect(dryRun.effectiveCrashEnabled).toBe(false);
    expect(dryRun.isDebugDryRun).toBe(true);
  });

  it('supports enterprise policy.json full disable, partial lock, custom endpoint, and malformed fail-closed', () => {
    const policyPath = path.join(tmpDir, 'policy.json');

    fs.writeFileSync(
      policyPath,
      JSON.stringify({
        telemetry: {
          usageEnabled: false,
          otlpEndpoint: 'https://otel.internal.corp:4318/',
        },
      }),
    );
    const partial = resolveTelemetryPolicy({
      userUsageEnabled: true,
      userCrashEnabled: true,
      consentPrompted: true,
      env: { NODE_ENV: 'production' },
      enterprisePolicyPath: policyPath,
    });
    expect(partial.effectiveUsageEnabled).toBe(false);
    expect(partial.usageLocked).toBe(true);
    expect(partial.effectiveCrashEnabled).toBe(true);
    expect(partial.crashLocked).toBe(false);
    expect(partial.overrideReason).toBe('enterprise_policy');
    expect(partial.endpoint).toBe('https://otel.internal.corp:4318');
    expect(partial.isCustomEndpoint).toBe(true);

    // Malformed enterprise file fails closed
    fs.writeFileSync(policyPath, '{ not-json');
    const broken = resolveTelemetryPolicy({
      userUsageEnabled: true,
      userCrashEnabled: true,
      consentPrompted: true,
      env: { NODE_ENV: 'production' },
      enterprisePolicyPath: policyPath,
    });
    expect(broken.effectiveUsageEnabled).toBe(false);
    expect(broken.effectiveCrashEnabled).toBe(false);
    expect(broken.locked).toBe(true);
    expect(broken.overrideReason).toBe('enterprise_policy');
  });

  it('lets OTEL_EXPORTER_OTLP_ENDPOINT and OTEL_EXPORTER_OTLP_HEADERS override defaults', () => {
    const policy = resolveTelemetryPolicy({
      userUsageEnabled: true,
      userCrashEnabled: true,
      consentPrompted: true,
      env: {
        NODE_ENV: 'production',
        OTEL_EXPORTER_OTLP_ENDPOINT: 'http://127.0.0.1:4318/',
        OTEL_EXPORTER_OTLP_HEADERS: 'Authorization=Bearer%20tok123,X-Env=corp',
      },
      enterprisePolicyPath: path.join(tmpDir, 'missing.json'),
    });
    expect(policy.endpoint).toBe('http://127.0.0.1:4318');
    expect(policy.isCustomEndpoint).toBe(true);
    expect(policy.customHeaders).toEqual({
      Authorization: 'Bearer tok123',
      'X-Env': 'corp',
    });
  });
});

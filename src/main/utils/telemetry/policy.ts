import fs from 'fs';
import path from 'path';
import type { TelemetryOverrideReason } from '../../../types/telemetry';
import type { AppDistribution } from './privacy';

export const DEFAULT_TELEMETRY_ENDPOINT = 'https://telemetry.rosettadb.io';

export interface EnterpriseTelemetryPolicy {
  disabled?: boolean;
  usageEnabled?: boolean;
  crashEnabled?: boolean;
  otlpEndpoint?: string;
}

export interface PolicyResolutionInput {
  userUsageEnabled: boolean;
  userCrashEnabled: boolean;
  consentPrompted: boolean;
  env?: Record<string, string | undefined>;
  platform?: string;
  enterprisePolicyPath?: string;
}

export interface ResolvedTelemetryPolicy {
  usageEnabled: boolean;
  crashEnabled: boolean;
  effectiveUsageEnabled: boolean;
  effectiveCrashEnabled: boolean;
  usageLocked: boolean;
  crashLocked: boolean;
  locked: boolean;
  overrideReason: TelemetryOverrideReason;
  consentPrompted: boolean;
  endpoint: string;
  isCustomEndpoint: boolean;
  isDebugDryRun: boolean;
  ingestKey: string;
  customHeaders: Record<string, string>;
}

const isTruthyFlag = (value: string | undefined): boolean => {
  if (!value) return false;
  const normalized = value.trim().toLowerCase();
  return normalized === '1' || normalized === 'true' || normalized === 'yes';
};

export function normalizeHttpEndpoint(raw: string | undefined): string | null {
  if (!raw || !raw.trim()) return null;
  try {
    const parsed = new URL(raw.trim());
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return null;
    }
    return parsed.toString().replace(/\/+$/, '');
  } catch {
    return null;
  }
}

export function parseOtlpHeaders(
  raw: string | undefined,
): Record<string, string> {
  const headers: Record<string, string> = {};
  if (!raw) return headers;
  raw.split(',').forEach((pair) => {
    const idx = pair.indexOf('=');
    if (idx <= 0) return;
    const key = pair.slice(0, idx).trim();
    const value = pair.slice(idx + 1).trim();
    if (key && value) {
      headers[key] = decodeURIComponent(value);
    }
  });
  return headers;
}

export function getEnterprisePolicyPath(
  platform: string = process.platform,
  env: Record<string, string | undefined> = process.env,
): string {
  if (platform === 'darwin') {
    return '/Library/Application Support/rosetta-dbt-studio/policy.json';
  }
  if (platform === 'win32') {
    const programData = env.ProgramData || 'C:\\ProgramData';
    return path.join(programData, 'rosetta-dbt-studio', 'policy.json');
  }
  return '/etc/rosetta-dbt-studio/policy.json';
}

interface EnterprisePolicyReadResult {
  found: boolean;
  malformed: boolean;
  policy: EnterpriseTelemetryPolicy;
}

export function readEnterprisePolicy(
  policyPath: string,
): EnterprisePolicyReadResult {
  try {
    if (!fs.existsSync(policyPath)) {
      return { found: false, malformed: false, policy: {} };
    }
    const raw = fs.readFileSync(policyPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') {
      return { found: true, malformed: true, policy: { disabled: true } };
    }
    const telemetryBlock =
      parsed.telemetry && typeof parsed.telemetry === 'object'
        ? parsed.telemetry
        : parsed;
    return {
      found: true,
      malformed: false,
      policy: {
        disabled:
          typeof telemetryBlock.disabled === 'boolean'
            ? telemetryBlock.disabled
            : undefined,
        usageEnabled:
          typeof telemetryBlock.usageEnabled === 'boolean'
            ? telemetryBlock.usageEnabled
            : undefined,
        crashEnabled:
          typeof telemetryBlock.crashEnabled === 'boolean'
            ? telemetryBlock.crashEnabled
            : undefined,
        otlpEndpoint:
          typeof telemetryBlock.otlpEndpoint === 'string'
            ? telemetryBlock.otlpEndpoint
            : undefined,
      },
    };
  } catch {
    // Fail closed if an enterprise policy file exists but cannot be parsed.
    return { found: true, malformed: true, policy: { disabled: true } };
  }
}

export function resolveTelemetryPolicy(
  input: PolicyResolutionInput,
): ResolvedTelemetryPolicy {
  const env = input.env ?? process.env;
  const platform = input.platform ?? process.platform;
  const policyPath =
    input.enterprisePolicyPath ?? getEnterprisePolicyPath(platform, env);

  const buildDefaultEndpoint =
    normalizeHttpEndpoint(env.ROSETTA_TELEMETRY_ENDPOINT) ??
    DEFAULT_TELEMETRY_ENDPOINT;
  const envOtlpEndpoint = normalizeHttpEndpoint(
    env.OTEL_EXPORTER_OTLP_ENDPOINT,
  );
  const enterprise = readEnterprisePolicy(policyPath);
  const enterpriseEndpoint = normalizeHttpEndpoint(
    enterprise.policy.otlpEndpoint,
  );

  const resolvedEndpoint =
    envOtlpEndpoint ?? enterpriseEndpoint ?? buildDefaultEndpoint;
  const isCustomEndpoint = Boolean(envOtlpEndpoint || enterpriseEndpoint);
  const isDebugMode =
    env.NODE_ENV === 'development' && isTruthyFlag(env.ROSETTA_TELEMETRY_DEBUG);
  // In dev debug mode without an explicit custom endpoint, never send to
  // production — write dry-run entries to audit.jsonl only.
  const isDebugDryRun = isDebugMode && !isCustomEndpoint;

  const customHeaders = isCustomEndpoint
    ? parseOtlpHeaders(env.OTEL_EXPORTER_OTLP_HEADERS)
    : {};
  const ingestKey = !isCustomEndpoint
    ? (env.ROSETTA_TELEMETRY_INGEST_KEY || '').trim()
    : '';

  const base = {
    usageEnabled: Boolean(input.userUsageEnabled),
    crashEnabled: Boolean(input.userCrashEnabled),
    consentPrompted: Boolean(input.consentPrompted),
    endpoint: resolvedEndpoint,
    isCustomEndpoint,
    isDebugDryRun,
    ingestKey,
    customHeaders,
  };

  // 1. Test / E2E / CI override
  if (
    isTruthyFlag(env.E2E_TESTING) ||
    env.NODE_ENV === 'test' ||
    isTruthyFlag(env.CI)
  ) {
    return {
      ...base,
      effectiveUsageEnabled: false,
      effectiveCrashEnabled: false,
      usageLocked: true,
      crashLocked: true,
      locked: true,
      overrideReason: 'test_or_ci',
    };
  }

  // 2. Development mode (unless explicitly opted into debug dry-run/local)
  if (env.NODE_ENV === 'development' && !isDebugMode) {
    return {
      ...base,
      effectiveUsageEnabled: false,
      effectiveCrashEnabled: false,
      usageLocked: true,
      crashLocked: true,
      locked: true,
      overrideReason: 'development',
    };
  }

  // 3. Universal DO_NOT_TRACK and app-specific env opt-out
  if (
    isTruthyFlag(env.DO_NOT_TRACK) ||
    isTruthyFlag(env.ROSETTA_TELEMETRY_DISABLED)
  ) {
    return {
      ...base,
      effectiveUsageEnabled: false,
      effectiveCrashEnabled: false,
      usageLocked: true,
      crashLocked: true,
      locked: true,
      overrideReason: 'env_var',
    };
  }

  // 4. Machine-wide enterprise policy.json
  if (enterprise.found) {
    if (enterprise.malformed || enterprise.policy.disabled === true) {
      return {
        ...base,
        effectiveUsageEnabled: false,
        effectiveCrashEnabled: false,
        usageLocked: true,
        crashLocked: true,
        locked: true,
        overrideReason: 'enterprise_policy',
      };
    }

    const usageLocked = enterprise.policy.usageEnabled === false;
    const crashLocked = enterprise.policy.crashEnabled === false;
    const effectiveUsageEnabled = usageLocked ? false : base.usageEnabled;
    const effectiveCrashEnabled = crashLocked ? false : base.crashEnabled;
    return {
      ...base,
      effectiveUsageEnabled,
      effectiveCrashEnabled,
      usageLocked,
      crashLocked,
      locked: usageLocked && crashLocked,
      overrideReason: usageLocked || crashLocked ? 'enterprise_policy' : null,
    };
  }

  // 5. User settings (both default false until explicitly enabled)
  return {
    ...base,
    effectiveUsageEnabled: base.usageEnabled,
    effectiveCrashEnabled: base.crashEnabled,
    usageLocked: false,
    crashLocked: false,
    locked: false,
    overrideReason: null,
  };
}

/**
 * Detects how Rosetta DBT Studio was packaged/distributed without probing
 * user-identifiable host metadata.
 */
export function detectAppDistribution(
  platform: string = process.platform,
  env: Record<string, string | undefined> = process.env,
  execPath: string = process.execPath,
): AppDistribution {
  if (platform === 'darwin') {
    return 'dmg';
  }
  if (platform === 'win32') {
    return 'nsis';
  }
  if (platform === 'linux') {
    if (env.FLATPAK_ID) return 'flatpak';
    if (env.APPIMAGE) return 'targz';
    if (execPath.startsWith('/opt/') || execPath.startsWith('/usr/')) {
      try {
        if (fs.existsSync('/var/lib/dpkg/status')) return 'deb';
        if (fs.existsSync('/var/lib/rpm')) return 'rpm';
      } catch {
        // Fall through cleanly under restricted sandboxes.
      }
    }
    return 'targz';
  }
  return 'unknown';
}

import os from 'os';
import { app } from 'electron';
import { z } from 'zod';

// ---------------------------------------------------------------------------
// Strict allowlisted event schemas & bucketing helpers
// ---------------------------------------------------------------------------

export const DISTRIBUTION_VALUES = [
  'dmg',
  'nsis',
  'deb',
  'rpm',
  'flatpak',
  'targz',
  'unknown',
] as const;

export type AppDistribution = (typeof DISTRIBUTION_VALUES)[number];

export const RUNTIME_TYPE_VALUES = [
  'python',
  'dbt',
  'flowfile',
  'rosetta',
  'sqlglot',
  'pyspark',
  'kisql',
  'runner',
  'other',
] as const;

export type TelemetryRuntimeType = (typeof RUNTIME_TYPE_VALUES)[number];

export const STARTUP_BUCKET_VALUES = [
  '<1000',
  '1000-3000',
  '3000-10000',
  '10000-30000',
  '30000+',
] as const;

export const DURATION_BUCKET_VALUES = [
  '<1000',
  '1000-5000',
  '5000-30000',
  '30000-120000',
  '120000+',
] as const;

export const SESSION_BUCKET_VALUES = [
  '<1',
  '1-5',
  '5-30',
  '30-120',
  '120+',
] as const;

export const SETUP_BUCKET_VALUES = ['<15', '15-60', '60-300', '300+'] as const;

export const CPU_BUCKET_VALUES = ['1-3', '4-7', '8-15', '16+'] as const;
export const MEMORY_GB_BUCKET_VALUES = ['<8', '8-15', '16-31', '32+'] as const;

const shortString = (max = 64) => z.string().trim().min(1).max(max);

export const TELEMETRY_EVENT_SCHEMAS = {
  'app.installed': z
    .object({
      version: shortString(32),
      distribution: z.enum(DISTRIBUTION_VALUES),
    })
    .strict(),

  'app.updated': z
    .object({
      version: shortString(32),
      previous_version: shortString(32),
      distribution: z.enum(DISTRIBUTION_VALUES),
    })
    .strict(),

  'app.launched': z
    .object({
      is_first_run: z.boolean(),
      startup_ms: z.number().int().min(0).max(3_600_000),
      startup_bucket_ms: z.enum(STARTUP_BUCKET_VALUES),
    })
    .strict(),

  'app.session_ended': z
    .object({
      duration_bucket_min: z.enum(SESSION_BUCKET_VALUES),
      quit_reason: z.enum(['normal', 'relaunch']),
    })
    .strict(),

  'app.update_check_failed': z
    .object({
      error_name: shortString(64),
      error_code: shortString(64).optional(),
      stage: z.enum(['check', 'download']),
    })
    .strict(),

  'setup.started': z.object({}).strict(),

  'setup.completed': z
    .object({
      duration_bucket_s: z.enum(SETUP_BUCKET_VALUES),
      selected_runtimes_count: z.number().int().min(0).max(50),
      skipped: z.boolean(),
    })
    .strict(),

  'setup.skipped': z
    .object({
      duration_bucket_s: z.enum(SETUP_BUCKET_VALUES).optional(),
    })
    .strict(),

  'runtime.install_completed': z
    .object({
      runtime_type: z.enum(RUNTIME_TYPE_VALUES),
      success: z.boolean(),
      cancelled: z.boolean(),
      duration_bucket_ms: z.enum(DURATION_BUCKET_VALUES),
    })
    .strict(),

  'runtime.install_failed': z
    .object({
      runtime_type: z.enum(RUNTIME_TYPE_VALUES),
      cancelled: z.boolean(),
      duration_bucket_ms: z.enum(DURATION_BUCKET_VALUES),
      error_code: shortString(64).optional(),
      error_name: shortString(64).optional(),
    })
    .strict(),

  'daily.summary': z
    .object({
      date_utc: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
      counters: z.record(
        z.string().regex(/^[a-z0-9._-]{1,64}$/),
        z.number().int().min(0).max(1_000_000),
      ),
    })
    .strict(),

  'error.ipc_failed': z
    .object({
      ipc_channel: shortString(100),
      error_name: shortString(64),
      error_code: shortString(64).optional(),
      sanitized_message: z.string().max(256),
    })
    .strict(),

  'error.uncaught_main': z
    .object({
      error_name: shortString(64),
      error_code: shortString(64).optional(),
      sanitized_message: z.string().max(256),
      top_app_frame: z.string().max(160).optional(),
    })
    .strict(),

  'error.unhandled_rejection': z
    .object({
      error_name: shortString(64),
      error_code: shortString(64).optional(),
      sanitized_message: z.string().max(256),
      top_app_frame: z.string().max(160).optional(),
    })
    .strict(),

  'error.process_gone': z
    .object({
      process_type: z.enum(['renderer', 'gpu', 'utility', 'child']),
      reason: shortString(64),
      exit_code: z.number().int().optional(),
    })
    .strict(),

  'error.renderer_boundary': z
    .object({
      route_group: shortString(80),
      error_name: shortString(64),
      sanitized_message: z.string().max(256),
    })
    .strict(),

  'error.renderer_unhandled': z
    .object({
      route_group: shortString(80),
      error_name: shortString(64),
      sanitized_message: z.string().max(256),
    })
    .strict(),
} as const;

export type TelemetryEventName = keyof typeof TELEMETRY_EVENT_SCHEMAS;

export type TelemetryEventProps<K extends TelemetryEventName> = z.infer<
  (typeof TELEMETRY_EVENT_SCHEMAS)[K]
>;

export const RENDERER_ALLOWED_EVENTS: ReadonlySet<TelemetryEventName> = new Set(
  ['setup.started', 'setup.completed', 'setup.skipped'],
);

export const CRASH_GATED_EVENTS: ReadonlySet<TelemetryEventName> = new Set([
  'app.update_check_failed',
  'error.ipc_failed',
  'error.uncaught_main',
  'error.unhandled_rejection',
  'error.process_gone',
  'error.renderer_boundary',
  'error.renderer_unhandled',
]);

export function isKnownTelemetryEvent(
  event: string,
): event is TelemetryEventName {
  return Object.prototype.hasOwnProperty.call(TELEMETRY_EVENT_SCHEMAS, event);
}

export function bucketStartupMs(
  ms: number,
): (typeof STARTUP_BUCKET_VALUES)[number] {
  if (ms < 1000) return '<1000';
  if (ms < 3000) return '1000-3000';
  if (ms < 10000) return '3000-10000';
  if (ms < 30000) return '10000-30000';
  return '30000+';
}

export function bucketDurationMs(
  ms: number,
): (typeof DURATION_BUCKET_VALUES)[number] {
  if (ms < 1000) return '<1000';
  if (ms < 5000) return '1000-5000';
  if (ms < 30000) return '5000-30000';
  if (ms < 120000) return '30000-120000';
  return '120000+';
}

export function bucketSessionMinutes(
  minutes: number,
): (typeof SESSION_BUCKET_VALUES)[number] {
  if (minutes < 1) return '<1';
  if (minutes < 5) return '1-5';
  if (minutes < 30) return '5-30';
  if (minutes < 120) return '30-120';
  return '120+';
}

export function bucketSetupSeconds(
  seconds: number,
): (typeof SETUP_BUCKET_VALUES)[number] {
  if (seconds < 15) return '<15';
  if (seconds < 60) return '15-60';
  if (seconds < 300) return '60-300';
  return '300+';
}

export function bucketCpuCount(
  cpuCount: number,
): (typeof CPU_BUCKET_VALUES)[number] {
  if (cpuCount < 4) return '1-3';
  if (cpuCount < 8) return '4-7';
  if (cpuCount < 16) return '8-15';
  return '16+';
}

export function bucketMemoryGb(
  totalBytes: number,
): (typeof MEMORY_GB_BUCKET_VALUES)[number] {
  const gb = totalBytes / (1024 * 1024 * 1024);
  if (gb < 8) return '<8';
  if (gb < 16) return '8-15';
  if (gb < 32) return '16-31';
  return '32+';
}

/**
 * Maps an install task type (e.g. `install:python`, `install:dbt-adapter`)
 * to a coarse, allowlisted runtime category.
 */
export function normalizeRuntimeType(taskType: string): TelemetryRuntimeType {
  const normalized = taskType.toLowerCase();
  if (normalized.includes('python')) return 'python';
  if (normalized.includes('dbt')) return 'dbt';
  if (normalized.includes('flowfile')) return 'flowfile';
  if (normalized.includes('rosetta')) return 'rosetta';
  if (normalized.includes('sqlglot')) return 'sqlglot';
  if (normalized.includes('pyspark')) return 'pyspark';
  if (normalized.includes('kisql')) return 'kisql';
  if (normalized.includes('runner')) return 'runner';
  return 'other';
}

const KNOWN_ROUTE_PREFIXES = [
  '/setup',
  '/select-project',
  '/app/settings',
  '/app/dbt-project',
  '/app/connections',
  '/app/add-connection',
  '/app/edit-connection',
  '/app/cloud-explorer',
  '/app/data-lake',
  '/app/flows',
  '/app/ai-workspace',
  '/app/loading',
  '/app',
] as const;

/**
 * Reduces any renderer route to a static route group so dynamic IDs,
 * bucket names, table names, or file paths never leak in error telemetry.
 */
export function normalizeRouteGroup(rawRoute: string): string {
  const clean = (rawRoute || '').split('?')[0].split('#').pop() || '';
  const pathOnly = clean.startsWith('/') ? clean : `/${clean}`;
  const matched = KNOWN_ROUTE_PREFIXES.find(
    (prefix) => pathOnly === prefix || pathOnly.startsWith(`${prefix}/`),
  );
  return matched ?? '/other';
}

// ---------------------------------------------------------------------------
// PII / path / credential / SQL sanitizer
// ---------------------------------------------------------------------------

export interface SanitizerContext {
  homedir?: string;
  userDataPath?: string;
  username?: string;
  hostname?: string;
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function defaultContext(): Required<SanitizerContext> {
  let username = '';
  try {
    username = os.userInfo().username || '';
  } catch {
    username = '';
  }

  let userDataPath = '';
  try {
    userDataPath = app?.getPath?.('userData') || '';
  } catch {
    userDataPath = '';
  }

  return {
    homedir: os.homedir() || '',
    userDataPath,
    username,
    hostname: os.hostname() || '',
  };
}

const URI_CREDENTIALS_RE = /\b([a-z][a-z0-9+.-]*:\/\/)[^@\s/]+@[^\s'")\]}]+/gi;
const DB_URI_RE =
  /\b((?:postgres|postgresql|mysql|mariadb|mssql|sqlserver|snowflake|redshift|bigquery|clickhouse|oracle|mongodb|mongodb\+srv|redis|rediss|amqp|amqps|jdbc:[a-z0-9+.-]+):\/\/)[^\s'")\]}]+/gi;
const JWT_RE =
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\b/g;
const BEARER_RE = /\bBearer\s+[A-Za-z0-9._~+/-]+=*/gi;
const OPENAI_ANTHROPIC_KEY_RE = /\bsk-(?:ant-|proj-)?[A-Za-z0-9_-]{12,}\b/g;
const GITHUB_TOKEN_RE = /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{16,}\b/g;
const GOOGLE_KEY_RE = /\bAIza[0-9A-Za-z_-]{20,}\b/g;
const AWS_KEY_RE = /\bAKIA[0-9A-Z]{16}\b/g;
const SECRET_KV_RE =
  /\b(password|passwd|pwd|secret|token|api[_-]?key|access[_-]?key)\s*[:=]\s*(['"]?)[^\s'",;)}\]]+\2/gi;
const EMAIL_RE = /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Z]{2,}\b/gi;
const USER_HOME_PATH_RE =
  /(?:\/Users\/|\/home\/|[A-Za-z]:\\Users\\)[^\s:'")\]}]+/gi;
const ABS_UNIX_PATH_RE =
  /(?<![A-Za-z0-9_.-])\/(?:var|tmp|opt|etc|Volumes|private|mnt|srv|root)\/[^\s:'")\]}]+/g;
const ABS_WIN_PATH_RE = /\b[A-Za-z]:\\[^\s:'")\]}]+/g;
const SQL_STATEMENT_RE =
  /\b(?:SELECT\s+.+?\s+FROM|INSERT\s+INTO|UPDATE\s+\S+\s+SET|DELETE\s+FROM|CREATE\s+(?:OR\s+REPLACE\s+)?(?:TABLE|VIEW|SCHEMA|DATABASE)|DROP\s+(?:TABLE|VIEW|SCHEMA|DATABASE)|ALTER\s+TABLE)\b[\s\S]*/i;

function replaceLiteral(
  input: string,
  literal: string | undefined,
  placeholder: string,
): string {
  if (!literal || literal.trim().length < 2) return input;
  const escaped = escapeRegExp(literal.trim());
  const re = new RegExp(escaped, 'gi');
  return input.replace(re, placeholder);
}

function replacePathPrefix(
  input: string,
  prefix: string | undefined,
  placeholder: string,
): string {
  if (!prefix || prefix.trim().length < 2) return input;
  const escaped = escapeRegExp(prefix.trim());
  const re = new RegExp(`${escaped}(?:[\\\\/][^\\s:'")\\]}]+)*`, 'gi');
  return input.replace(re, placeholder);
}

/**
 * Redacts local paths, machine identifiers, credentials, tokens, emails, and
 * embedded SQL statements from any string before it can enter telemetry.
 */
export function sanitizeText(
  raw: string,
  maxLength?: number,
  contextOverride?: SanitizerContext,
): string {
  if (!raw) return '';
  const limit = maxLength ?? 256;

  const ctx = { ...defaultContext(), ...(contextOverride ?? {}) };
  let value = String(raw);

  value = replacePathPrefix(value, ctx.userDataPath, '<USER_DATA>');
  value = replacePathPrefix(value, ctx.homedir, '<HOME>');
  if (ctx.homedir.includes('\\')) {
    value = replacePathPrefix(value, ctx.homedir.replace(/\\/g, '/'), '<HOME>');
  }
  value = replaceLiteral(value, ctx.hostname, '<HOST>');

  value = value.replace(URI_CREDENTIALS_RE, '$1<REDACTED_URI>');
  value = value.replace(DB_URI_RE, '$1<REDACTED_URI>');
  value = value.replace(JWT_RE, '<REDACTED_JWT>');
  value = value.replace(BEARER_RE, 'Bearer <REDACTED>');
  value = value.replace(OPENAI_ANTHROPIC_KEY_RE, '<REDACTED_KEY>');
  value = value.replace(GITHUB_TOKEN_RE, '<REDACTED_KEY>');
  value = value.replace(GOOGLE_KEY_RE, '<REDACTED_KEY>');
  value = value.replace(AWS_KEY_RE, '<REDACTED_KEY>');
  value = value.replace(SECRET_KV_RE, '$1=<REDACTED>');
  value = value.replace(EMAIL_RE, '<REDACTED_EMAIL>');

  value = value.replace(SQL_STATEMENT_RE, '<REDACTED_SQL>');

  value = value.replace(USER_HOME_PATH_RE, '<LOCAL_PATH>');
  value = value.replace(ABS_UNIX_PATH_RE, '<LOCAL_PATH>');
  value = value.replace(ABS_WIN_PATH_RE, '<LOCAL_PATH>');

  if (ctx.username && ctx.username.trim().length >= 3) {
    const userRe = new RegExp(
      `\\b${escapeRegExp(ctx.username.trim())}\\b`,
      'gi',
    );
    value = value.replace(userRe, '<USER>');
  }

  value = value.replace(/\s+/g, ' ').trim();
  if (value.length > limit) {
    return `${value.slice(0, Math.max(0, limit - 3))}...`;
  }
  return value;
}

/**
 * Extracts only the first app-relative code frame (e.g. `dist/main/main.js:42`)
 * from a stack trace, stripping all host filesystem prefixes.
 */
export function sanitizeTopAppFrame(
  stack?: string,
  contextOverride?: SanitizerContext,
): string | undefined {
  if (!stack) return undefined;
  const lines = stack.split('\n').slice(1);
  const appFramePattern =
    /(?:app\.asar[\\/]|release[\\/]app[\\/]|^|[\\/])((?:dist|src)[\\/][^):\s]+:\d+(?::\d+)?)/i;

  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    const match = line.match(appFramePattern);
    if (match && match[1]) {
      const normalized = match[1].replace(/\\/g, '/');
      return sanitizeText(normalized, 160, contextOverride);
    }
  }
  return undefined;
}

/**
 * Recursively scrubs every string inside an attribute map while preserving
 * primitive booleans, numbers, and plain arrays/records.
 */
export function sanitizeAttributes<T>(
  input: T,
  contextOverride?: SanitizerContext,
): T {
  if (typeof input === 'string') {
    return sanitizeText(input, 256, contextOverride) as unknown as T;
  }
  if (Array.isArray(input)) {
    return input.map((item) =>
      sanitizeAttributes(item, contextOverride),
    ) as unknown as T;
  }
  if (input && typeof input === 'object') {
    const out: Record<string, unknown> = {};
    Object.entries(input as Record<string, unknown>).forEach(([key, val]) => {
      if (val !== undefined) {
        out[key] = sanitizeAttributes(val, contextOverride);
      }
    });
    return out as T;
  }
  return input;
}

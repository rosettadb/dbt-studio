import {
  normalizeRouteGroup,
  normalizeRuntimeType,
  sanitizeAttributes,
  sanitizeText,
  sanitizeTopAppFrame,
} from '../../../src/main/services/telemetry.service';

describe('TelemetrySanitizer', () => {
  const ctx = {
    homedir: '/Users/alice',
    userDataPath: '/Users/alice/Library/Application Support/rosetta-dbt-studio',
    username: 'alice',
    hostname: 'alices-macbook-pro.corp.local',
  };

  it('scrubs every canary PII substring from error messages and attributes', () => {
    const canaries = [
      '/Users/alice/Projects/secret-warehouse/models/stg_users.sql',
      'secret-warehouse',
      'stg_users.sql',
      'alices-macbook-pro.corp.local',
      'alice@acme-corp.com',
      's3cr3tPass',
      'prod.internal',
      'finance',
      'sk-ant-api03-abcdef1234567890xyz',
      'ghp_1234567890abcdefghijklmnop',
      'AKIAIOSFODNN7EXAMPLE',
      'payroll_ssn_table',
    ];

    const dirtyMessage = [
      `Failed reading ${canaries[0]} on ${canaries[3]}`,
      `contact ${canaries[4]}`,
      `postgres://admin:${canaries[5]}@${canaries[6]}:5432/${canaries[7]}`,
      `key=${canaries[8]} gh=${canaries[9]} aws=${canaries[10]}`,
      `SELECT ssn FROM ${canaries[11]} WHERE active = 1`,
    ].join(' | ');

    const scrubbed = sanitizeText(dirtyMessage, 512, ctx);

    canaries.forEach((canary) => {
      expect(scrubbed).not.toContain(canary);
    });
    expect(scrubbed).toContain('<HOME>');
    expect(scrubbed).toContain('<HOST>');
    expect(scrubbed).toContain('<REDACTED_EMAIL>');
    expect(scrubbed).toContain('postgres://<REDACTED_URI>');
    expect(scrubbed).toContain('<REDACTED_KEY>');
    expect(scrubbed).toContain('<REDACTED_SQL>');

    // Also redact database URIs without embedded credentials.
    const noCredUri = sanitizeText(
      'Unable to reach postgresql://warehouse.corp.local:5432/analytics',
      256,
      ctx,
    );
    expect(noCredUri).not.toContain('warehouse.corp.local');
    expect(noCredUri).not.toContain('analytics');
    expect(noCredUri).toContain('postgresql://<REDACTED_URI>');
  });

  it('recursively sanitizes nested attribute objects while preserving booleans and numbers', () => {
    const result = sanitizeAttributes(
      {
        count: 42,
        ok: true,
        message: 'Error at /Users/alice/work/file.sql for alice@corp.io',
      },
      ctx,
    );

    expect(result.count).toBe(42);
    expect(result.ok).toBe(true);
    expect(result.message).not.toContain('alice');
    expect(result.message).not.toContain('corp.io');
  });

  it('extracts only app-relative frames from stack traces', () => {
    const stack = [
      'Error: boom',
      '    at loadFile (/Users/alice/Projects/dbt-studio/release/app/dist/main/main.js:128:14)',
      '    at processTicksAndRejections (node:internal/process/task_queues:95:5)',
    ].join('\n');

    const frame = sanitizeTopAppFrame(stack, ctx);
    expect(frame).toBe('dist/main/main.js:128:14');
    expect(frame).not.toContain('alice');
  });

  it('normalizes renderer routes and runtime types into static allowlisted values', () => {
    expect(
      normalizeRouteGroup(
        '/app/cloud-explorer/bucket/conn-123/my-secret-bucket',
      ),
    ).toBe('/app/cloud-explorer');
    expect(normalizeRouteGroup('/app/settings/telemetry?tab=audit')).toBe(
      '/app/settings',
    );
    expect(normalizeRouteGroup('/unknown/secret/path')).toBe('/other');

    expect(normalizeRuntimeType('install:python')).toBe('python');
    expect(normalizeRuntimeType('install:dbt-adapter')).toBe('dbt');
    expect(normalizeRuntimeType('install:flowfile')).toBe('flowfile');
    expect(normalizeRuntimeType('install:custom-thing')).toBe('other');
  });
});

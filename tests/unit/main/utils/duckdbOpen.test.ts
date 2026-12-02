import {
  buildDuckDBConfig,
  describeDuckDBOpenError,
  DuckDBOpenError,
  openDuckDB,
} from '../../../../src/main/utils/duckdbOpen';
import {
  LEGACY_SQL_COMPAT_SETTINGS,
  STUDIO_STORAGE_COMPAT_VERSION,
} from '../../../../src/shared/duckdbVersion';

jest.mock('@duckdb/node-api', () => ({
  DuckDBInstance: { create: jest.fn() },
}));

const create = jest.requireMock('@duckdb/node-api').DuckDBInstance
  .create as jest.Mock;

describe('buildDuckDBConfig', () => {
  it('always sets the storage compatibility version', () => {
    expect(buildDuckDBConfig({ legacySqlCompat: false })).toEqual({
      storage_compatibility_version: STUDIO_STORAGE_COMPAT_VERSION,
    });
  });

  it('adds the five 1.x SQL settings only when the switch is on', () => {
    const config = buildDuckDBConfig({ legacySqlCompat: true });
    expect(config).toMatchObject(LEGACY_SQL_COMPAT_SETTINGS);
    expect(Object.keys(LEGACY_SQL_COMPAT_SETTINGS)).toEqual([
      'lambda_syntax',
      'regex_match_operator_semantics',
      'error_on_division_by_zero',
      'default_transaction_invalidation_policy',
      'legacy_disable_null_type',
    ]);
  });

  it('keeps caller config and adds read-only access', () => {
    expect(
      buildDuckDBConfig({
        legacySqlCompat: false,
        readOnly: true,
        config: { threads: '2' },
      }),
    ).toEqual({
      threads: '2',
      storage_compatibility_version: STUDIO_STORAGE_COMPAT_VERSION,
      access_mode: 'READ_ONLY',
    });
  });
});

describe('describeDuckDBOpenError', () => {
  it('maps the existing open errors', () => {
    expect(
      describeDuckDBOpenError(
        '/x/data.duckdb',
        'IO Error: The file "/x/data.duckdb" exists, but it is not a valid DuckDB database file!',
      ),
    ).toBe('data.duckdb is not a DuckDB database.');
    expect(
      describeDuckDBOpenError(
        '/x/data.duckdb',
        'IO Error: Could not set lock on file: Conflicting lock is held in duckdb (PID 4242)',
      ),
    ).toBe(
      'data.duckdb is locked by another process (PID 4242). Close any DuckDB CLI sessions and try again.',
    );
  });

  it.each([
    [69, 'DuckDB 2.0'],
    [999, 'DuckDB 2.0 or newer'],
    [70, 'a newer DuckDB'],
  ])('explains a file made by a newer DuckDB (storage %d)', (n, label) => {
    const message = describeDuckDBOpenError(
      '/x/new.duckdb',
      `IO Error: Trying to read a database file with version number ${n}, but we can only read versions between 64 and 68.`,
    );
    expect(message).toContain('new.duckdb can');
    expect(message).toContain(`made by ${label}`);
  });

  it('keeps unknown errors as they are', () => {
    expect(
      describeDuckDBOpenError('/x/a.duckdb', 'Something else'),
    ).toBeUndefined();
  });
});

describe('openDuckDB', () => {
  beforeEach(() => create.mockReset());

  it('passes the built config to DuckDB', async () => {
    create.mockResolvedValue('instance');
    await expect(
      openDuckDB('/x/a.duckdb', { legacySqlCompat: true }),
    ).resolves.toBe('instance');
    expect(create).toHaveBeenCalledWith(
      '/x/a.duckdb',
      buildDuckDBConfig({ legacySqlCompat: true }),
    );
  });

  it('throws a plain message and keeps the original one', async () => {
    create.mockRejectedValue(
      new Error('Conflicting lock is held in duckdb (PID 1)'),
    );
    const error = await openDuckDB('/x/a.duckdb', {
      legacySqlCompat: false,
    }).catch((e) => e);
    expect(error).toBeInstanceOf(DuckDBOpenError);
    expect(error.message).toContain('a.duckdb is locked');
    expect(error.originalMessage).toBe(
      'Conflicting lock is held in duckdb (PID 1)',
    );
  });

  it('rethrows unknown errors unchanged', async () => {
    const original = new Error('boom');
    create.mockRejectedValue(original);
    await expect(
      openDuckDB(':memory:', { legacySqlCompat: false }),
    ).rejects.toBe(original);
  });
});

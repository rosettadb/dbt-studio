import {
  hintForDuckDbError,
  withDuckDbHint,
} from '../../../../src/connections/duckdb/duckdbErrorHints';

// Messages as DuckDB 2.0.1 prints them (plan 97, Phase 0).
describe('hintForDuckDbError', () => {
  it.each([
    [
      'storage version',
      'IO Error: Trying to read a database file with version number 70, but we can only read versions between 64 and 69.',
      'newer than the DuckDB',
    ],
    [
      'extension download offline',
      'IO Error: Failed to download extension "ducklake" at URL "http://x/v2.0.1/osx_amd64/ducklake.duckdb_extension.gz"\n(ERROR Could not establish connection)',
      'Connect to the internet',
    ],
    [
      'S3 keys in the URL',
      "HTTP Error: HTTP GET error reading 's3://b/x.parquet?s3_access_key_id=a'\nS3 URL parameters are disabled by default: '?' and the following text are part of the object key.",
      'CREATE SECRET',
    ],
    [
      'removed setting',
      'Catalog Error: unrecognized configuration parameter "enable_http_logging"\n\nDid you mean: "enable_logging"',
      "CALL enable_logging('HTTP')",
    ],
    [
      'removed profiling setting',
      'Catalog Error: unrecognized configuration parameter "custom_profiling_settings"',
      'tracked_metrics',
    ],
    [
      'single-arrow lambda',
      'Binder Error: Deprecated lambda arrow (->) detected. Please transition to the new lambda syntax',
      'lambda x: x + 1',
    ],
    [
      'aborted transaction',
      'TransactionContext Error: Current transaction is aborted (please ROLLBACK)',
      'ROLLBACK',
    ],
    [
      'division by zero',
      'Invalid Input Error: Division by zero in expression (1 // 0). Use TRY(...) to return NULL',
      'TRY(',
    ],
  ])('%s', (_name, message, expected) => {
    expect(hintForDuckDbError(message)).toContain(expected);
  });

  it('returns undefined for unrelated errors', () => {
    expect(
      hintForDuckDbError('Catalog Error: Table with name nope does not exist!'),
    ).toBeUndefined();
    expect(
      hintForDuckDbError(
        'Catalog Error: unrecognized configuration parameter "not_a_setting"',
      ),
    ).toBeUndefined();
    expect(hintForDuckDbError(undefined)).toBeUndefined();
  });
});

describe('withDuckDbHint', () => {
  it('keeps the raw DuckDB message and adds the hint after it', () => {
    const message =
      'TransactionContext Error: Current transaction is aborted (please ROLLBACK)';
    const result = withDuckDbHint(message);
    expect(result.startsWith(message)).toBe(true);
    expect(result).toContain('\n\nHint: ');
  });

  it('leaves messages without a hint unchanged', () => {
    expect(withDuckDbHint('plain')).toBe('plain');
  });
});

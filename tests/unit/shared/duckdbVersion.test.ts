import {
  compareDuckDbVersions,
  engineVersionFromPackage,
  storageVersionLabel,
} from '../../../src/shared/duckdbVersion';

describe('compareDuckDbVersions', () => {
  it.each([
    ['2.0.1', 'ok'],
    ['2.0.0', 'ok'],
    ['1.5.2', 'info'],
    ['1.4.5', 'info'],
    ['1.3.2', 'warning'],
    ['0.10.3', 'warning'],
    ['2.1.0', 'warning'],
    ['3.0.0', 'warning'],
  ])('Python duckdb %s with app 2.0.1 is %s', (python, level) => {
    expect(compareDuckDbVersions(python, '2.0.1')?.level).toBe(level);
  });

  it('has nothing to compare without a Python duckdb (dbt-oss)', () => {
    expect(compareDuckDbVersions(null, '2.0.1')).toBeNull();
    expect(compareDuckDbVersions('2.0.1', undefined)).toBeNull();
    expect(compareDuckDbVersions('not-a-version', '2.0.1')).toBeNull();
  });
});

describe('engineVersionFromPackage', () => {
  it('drops the node binding release suffix', () => {
    expect(engineVersionFromPackage('2.0.1-r.1')).toBe('2.0.1');
    expect(engineVersionFromPackage('2.0.1')).toBe('2.0.1');
  });
});

describe('storageVersionLabel', () => {
  it('describes the storage_version tag', () => {
    expect(storageVersionLabel('v1.4.0+')).toBe(
      'v1.4.0+ (readable by DuckDB 1.4 and newer)',
    );
    expect(storageVersionLabel(undefined)).toBe('Unknown');
  });
});

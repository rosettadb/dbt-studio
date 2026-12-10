import {
  isDbtSqlFile,
  sqlFileKindOf,
} from '../../../src/extensions/dbt/renderer/run/sqlFileKind';

describe('dbt: what a .sql file of a project is, by its folder', () => {
  it.each([
    ['/shop/models/orders.sql', 'dbt'],
    ['/shop/models/staging/stg_orders.sql', 'dbt'],
    ['/shop/analyses/orders.sql', 'dbt'],
    ['/shop/macros/cents.sql', 'definition'],
    ['/shop/tests/positive.sql', 'definition'],
    ['/shop/snapshots/orders.sql', 'definition'],
    ['/shop/scratch/check.sql', 'plain'],
    ['/shop/check.sql', 'plain'],
    // Only the project's own folders count, not a folder of that name deeper
    ['/shop/scratch/models/orders.sql', 'plain'],
    // A folder that only starts with the name
    ['/shop/models_backup/orders.sql', 'plain'],
  ])('%s is %s', (filePath, kind) => {
    expect(sqlFileKindOf('/shop', filePath)).toBe(kind);
  });
});

// What the SQL Editor extension asks before it runs a file as written.
describe('dbt: which files are dbt SQL', () => {
  const dbtProject = { path: '/shop', type: 'dbt' };

  it.each([
    '/shop/models/orders.sql',
    '/shop/analyses/orders.sql',
    '/shop/macros/cents.sql',
    '/shop/tests/positive.sql',
    '/shop/snapshots/orders.sql',
  ])('%s of a dbt project is', (filePath) => {
    expect(isDbtSqlFile(dbtProject, filePath)).toBe(true);
  });

  it.each(['/shop/scratch/check.sql', '/shop/check.sql'])(
    '%s of a dbt project is plain SQL',
    (filePath) => {
      expect(isDbtSqlFile(dbtProject, filePath)).toBe(false);
    },
  );

  it('a project saved before project types existed is a dbt project', () => {
    expect(isDbtSqlFile({ path: '/shop' }, '/shop/models/orders.sql')).toBe(
      true,
    );
  });

  it('nothing is in a project without dbt, whatever its folder', () => {
    expect(
      isDbtSqlFile(
        { path: '/shop', type: 'analytics' },
        '/shop/models/orders.sql',
      ),
    ).toBe(false);
  });

  it('only .sql files are', () => {
    expect(isDbtSqlFile(dbtProject, '/shop/models/schema.yml')).toBe(false);
  });
});

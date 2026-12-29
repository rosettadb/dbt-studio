/**
 * Analytics pages as Markdown files (Plan 101a): the library of a connection
 * under userData/analytics, its folders, path safety and the one-time move of
 * the pages Studio's database still holds.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import { AnalyticsFileStore } from '../../../src/extensions/analytics/main/analyticsFileStore';

let root: string;
let store: AnalyticsFileStore;
const C = 'conn-1';

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), 'analytics-files-'));
  store = new AnalyticsFileStore(root);
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

const lib = (...parts: string[]) => path.join(root, C, ...parts);
const read = (...parts: string[]) => fs.readFileSync(lib(...parts), 'utf8');

const page = (title: string, routePath: string, body = 'Hello') => ({
  title,
  routePath,
  markdownContent: `---\ntitle: "${title}"\n---\n\n${body}`,
});

describe('AnalyticsFileStore pages', () => {
  it('writes a page as its Markdown, at the file of its route', async () => {
    const created = await store.create(
      C,
      page('Q4 Review', '/sales-reports/q4-review'),
    );
    expect(read('sales-reports', 'q4-review.md')).toBe(
      '---\ntitle: "Q4 Review"\n---\n\nHello',
    );
    expect(created).toMatchObject({
      connectionId: C,
      title: 'Q4 Review',
      routePath: '/sales-reports/q4-review',
    });
    // Same id the next time it is read
    expect((await store.get(C, created.id)).routePath).toBe(
      '/sales-reports/q4-review',
    );
    // `/` is index.md
    await store.create(C, page('Home', '/'));
    expect(fs.existsSync(lib('index.md'))).toBe(true);
  });

  it('round-trips Markdown unchanged and keeps ids out of it', async () => {
    const markdown =
      '---\ntitle: X\nsidebar_position: 2\n---\n\n```sql a\nselect 1\n```\n';
    const created = await store.create(C, {
      title: 'X',
      routePath: '/x',
      markdownContent: markdown,
    });
    expect((await store.get(C, created.id)).markdownContent).toBe(markdown);
    expect(read('x.md')).not.toContain(created.id);
  });

  it('moves a page with its id when its route changes, and refuses a taken route', async () => {
    const a = await store.create(C, page('A', '/a'));
    await store.create(C, page('B', '/hr/b'));
    const moved = await store.update(C, a.id, { routePath: '/hr/a' });
    expect(moved.id).toBe(a.id);
    expect(fs.existsSync(lib('a.md'))).toBe(false);
    expect(fs.existsSync(lib('hr', 'a.md'))).toBe(true);
    await expect(store.update(C, a.id, { routePath: '/hr/b' })).rejects.toThrow(
      'Route path already exists',
    );
    await expect(store.create(C, page('A2', '/hr/a'))).rejects.toThrow(
      'Route path already exists',
    );
  });

  it('two pages can share a title', async () => {
    await store.create(C, page('Overview', '/overview'));
    await store.create(C, page('Overview', '/overview-2'));
    const titles = (await store.list(C)).map((p) => p.title);
    expect(titles).toEqual(['Overview', 'Overview']);
  });

  it('deletes the file of a page', async () => {
    const a = await store.create(C, page('A', '/a'));
    await store.delete(C, a.id);
    expect(fs.existsSync(lib('a.md'))).toBe(false);
    expect(await store.list(C)).toEqual([]);
  });

  it('picks up a page file added outside Studio', async () => {
    fs.mkdirSync(lib('finance'), { recursive: true });
    fs.writeFileSync(lib('finance', 'budget.md'), '# Budget');
    const [found] = await store.list(C);
    expect(found).toMatchObject({
      title: 'Budget',
      routePath: '/finance/budget',
    });
    const again = await store.list(C);
    expect(again[0].id).toBe(found.id);
  });

  it('refuses paths and connection ids that leave the library', async () => {
    await expect(store.create(C, page('X', '/../escape'))).rejects.toThrow();
    await expect(store.create(C, page('X', '/.hidden'))).rejects.toThrow();
    await expect(store.list('../other')).rejects.toThrow(
      'Invalid connection id',
    );
    expect(() => store.connectionDir('a/b')).toThrow('Invalid connection id');
  });
});

describe('AnalyticsFileStore folders', () => {
  it('creates folders with a title, lists them empty, renames and deletes them', async () => {
    await store.createFolder(C, 'sales-reports', 'Sales reports');
    await store.createFolder(C, 'human-resources');
    expect(await store.listFolders(C)).toEqual([
      { path: 'human-resources', title: 'Human Resources' },
      { path: 'sales-reports', title: 'Sales reports' },
    ]);
    await expect(store.createFolder(C, 'sales-reports')).rejects.toThrow(
      'already exists',
    );

    const q4 = await store.create(C, page('Q4', '/sales-reports/q4'));
    await store.renameFolder(C, 'sales-reports', 'sales', 'Sales');
    const after = await store.get(C, q4.id);
    expect(after.routePath).toBe('/sales/q4');
    expect((await store.listFolders(C)).map((f) => f.title)).toEqual([
      'Human Resources',
      'Sales',
    ]);

    await expect(store.deleteFolder(C, 'sales')).rejects.toThrow(
      'Move or delete the pages',
    );
    await store.deleteFolder(C, 'human-resources');
    expect(fs.existsSync(lib('human-resources'))).toBe(false);
  });

  it('moves a folder into another, never into itself', async () => {
    await store.createFolder(C, 'a');
    await store.createFolder(C, 'b');
    await store.create(C, page('P', '/a/p'));
    await store.renameFolder(C, 'a', 'b/a');
    expect((await store.list(C))[0].routePath).toBe('/b/a/p');
    await expect(store.renameFolder(C, 'b', 'b/a/b')).rejects.toThrow(
      'into itself',
    );
  });
});

describe('AnalyticsFileStore migration', () => {
  const row = (id: string, routePath: string, markdownContent: string) => ({
    id,
    title: `Row ${id}`,
    routePath,
    markdownContent,
    createdAt: '2025-01-01T00:00:00.000Z',
    updatedAt: '2025-02-01T00:00:00.000Z',
  });

  it('moves rows once, keeping ids, Markdown and a report', async () => {
    const rows = [
      row('r1', '/', '# Home'),
      row('r2', '/sales/review', 'Sales'),
    ];
    expect(await store.migrate(C, rows)).toEqual({
      migrated: 2,
      conflicts: 0,
      errors: 0,
    });
    expect(read('index.md')).toBe('# Home');
    expect(read('sales', 'review.md')).toBe('Sales');
    const pages = await store.list(C);
    expect(pages.map((p) => p.id).sort()).toEqual(['r1', 'r2']);
    expect(pages.find((p) => p.id === 'r1')?.title).toBe('Row r1');

    // Again: nothing to do, nothing duplicated
    expect(await store.migrate(C, rows)).toEqual({
      migrated: 0,
      conflicts: 0,
      errors: 0,
    });
    expect(await store.list(C)).toHaveLength(2);

    // A page deleted after the move is not brought back
    await store.delete(C, 'r2');
    await store.migrate(C, rows);
    expect((await store.list(C)).map((p) => p.id)).toEqual(['r1']);

    const report = JSON.parse(read('.analytics', 'migration-report.json'));
    expect(report.map((e: any) => e.status)).toEqual(['written', 'written']);
  });

  it('never overwrites a different file at the same path', async () => {
    fs.mkdirSync(lib(), { recursive: true });
    fs.writeFileSync(lib('report.md'), 'mine');
    await store.migrate(C, [row('r1', '/report', 'from the database')]);
    expect(read('report.md')).toBe('mine');
    expect(read('report-2.md')).toBe('from the database');
    expect((await store.get(C, 'r1')).routePath).toBe('/report-2');
  });

  it('adopts a file that already holds the same page (an interrupted run)', async () => {
    fs.mkdirSync(lib(), { recursive: true });
    fs.writeFileSync(lib('report.md'), 'same');
    await store.migrate(C, [row('r1', '/report', 'same')]);
    const pages = await store.list(C);
    expect(pages).toHaveLength(1);
    expect(pages[0].id).toBe('r1');
  });

  it('writes routes that are not valid file names under a safe name', async () => {
    await store.migrate(C, [row('r1', '/a:b/.c', 'x')]);
    expect((await store.get(C, 'r1')).routePath).toBe('/a-b/c');
  });

  it('keeps two rows whose routes make the same file name, even with the same content', async () => {
    // /a:b and /a?b both become a-b.md.
    await store.migrate(C, [
      row('r1', '/a:b', 'same'),
      row('r2', '/a?b', 'same'),
    ]);
    expect((await store.get(C, 'r1')).routePath).toBe('/a-b');
    expect((await store.get(C, 'r2')).routePath).toBe('/a-b-2');
    expect(await store.list(C)).toHaveLength(2);
  });
});

describe('AnalyticsFileStore read errors', () => {
  // Windows chmod only toggles the write bit, so a folder stays readable there.
  const asRoot =
    process.platform === 'win32' ||
    (typeof process.getuid === 'function' && process.getuid() === 0);

  it('fails instead of dropping the pages of a folder it cannot read', async () => {
    // Permissions don't stop root, so this only checks as another user.
    if (asRoot) return;
    const created = await store.create(C, page('Q1', '/sales/q1'));
    fs.chmodSync(lib('sales'), 0o000);
    try {
      await expect(store.list(C)).rejects.toThrow(/Could not read/);
      // Creating an unrelated page still succeeds without rescanning everything.
      const added = await store.create(C, page('Home', '/home'));
      expect(added.routePath).toBe('/home');
    } finally {
      fs.chmodSync(lib('sales'), 0o755);
    }
    // The page keeps its id once the folder can be read again.
    expect((await store.get(C, created.id)).routePath).toBe('/sales/q1');
  });

  it('reads a large library in full', async () => {
    fs.mkdirSync(lib(), { recursive: true });
    for (let i = 0; i < 600; i += 1) {
      fs.writeFileSync(lib(`p${i}.md`), `# ${i}`);
    }
    expect(await store.list(C)).toHaveLength(600);
  });
});

describe('AnalyticsFileStore own changes (for the watcher)', () => {
  it('tells its own writes from a later change made outside Studio', async () => {
    const created = await store.create(C, page('Q1', '/sales/q1'));
    const file = lib('sales', 'q1.md');
    expect(await store.isOwnChange(C, file)).toBe(true);
    // The folder that holds the file counts as Studio's change too.
    expect(await store.isOwnChange(C, lib('sales'))).toBe(true);

    // Edited by another app right after: not Studio's, however soon.
    fs.writeFileSync(file, '# edited elsewhere');
    const later = new Date(Date.now() + 5000);
    fs.utimesSync(file, later, later);
    expect(await store.isOwnChange(C, file)).toBe(false);

    // A file Studio never wrote, and a page deleted outside Studio.
    fs.writeFileSync(lib('other.md'), '# new');
    expect(await store.isOwnChange(C, lib('other.md'))).toBe(false);
    await store.update(C, created.id, { markdownContent: '# again' });
    expect(await store.isOwnChange(C, file)).toBe(true);
    fs.rmSync(file);
    expect(await store.isOwnChange(C, file)).toBe(false);
  });

  it('counts what was inside a folder it moved or deleted as its own', async () => {
    await store.create(C, page('Q1', '/sales/q1'));
    await store.renameFolder(C, 'sales', 'revenue');
    expect(await store.isOwnChange(C, lib('sales', 'q1.md'))).toBe(true);
    expect(await store.isOwnChange(C, lib('revenue', 'q1.md'))).toBe(true);
    // A page deleted inside the moved folder outside Studio is not Studio's.
    fs.rmSync(lib('revenue', 'q1.md'));
    expect(await store.isOwnChange(C, lib('revenue', 'q1.md'))).toBe(false);
  });

  it('asks the watcher to wait only right after its own writes', async () => {
    expect(store.ownWriteSettleLeft(C)).toBe(0);
    await store.create(C, page('Q1', '/q1'));
    expect(store.ownWriteSettleLeft(C)).toBeGreaterThan(0);
  });
});

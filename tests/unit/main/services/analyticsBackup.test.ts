/**
 * @jest-environment node
 */
/**
 * Analytics pages in a backup, end to end (Plan 101a): pages on "machine A"
 * are exported into a real zip (plain and password-protected, as
 * BackupService writes them), read back with adm-zip and restored on
 * "machine B"; then the old database rows from the backup go through the
 * file store's migration, as they do the next time the connection opens.
 */
import fs from 'fs';
import os from 'os';
import path from 'path';
import AdmZip from 'adm-zip';
import archiver from 'archiver';
import {
  ANALYTICS_BACKUP_PREFIX,
  collectAnalyticsFiles,
  restoreAnalyticsFiles,
} from '../../../../src/main/services/analyticsBackup';
import {
  AnalyticsFileStore,
  LegacyPageRow,
} from '../../../../src/extensions/analytics/main/analyticsFileStore';

// eslint-disable-next-line global-require
archiver.registerFormat('zip-encrypted', require('archiver-zip-encrypted'));

const C = 'conn-1';
let tmp: string;
let machineA: string;
let machineB: string;

beforeEach(() => {
  tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'analytics-backup-'));
  machineA = path.join(tmp, 'a');
  machineB = path.join(tmp, 'b');
});

afterEach(() => {
  fs.rmSync(tmp, { recursive: true, force: true });
});

/** What the database still holds: the pages as they were before the move. */
const staleRows: LegacyPageRow[] = [
  {
    id: 'r1',
    title: 'Home',
    routePath: '/',
    markdownContent: '# Home (old)',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  },
  {
    id: 'r2',
    title: 'Headcount',
    routePath: '/hr/headcount',
    markdownContent: '# Headcount (old)',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-02T00:00:00.000Z',
  },
];

/** Machine A: rows moved to files, one page edited, one page added. */
async function setUpMachineA(): Promise<string> {
  const store = new AnalyticsFileStore(machineA);
  await store.migrate(C, staleRows);
  await store.update(C, 'r2', { markdownContent: '# Headcount (edited)' });
  const added = await store.create(C, {
    title: 'Quarterly',
    routePath: '/reports/quarterly',
    markdownContent: '# Quarterly',
  });
  return added.id;
}

/** Exports machine A like BackupService does and reads the zip back. */
async function backUpAndRead(password?: string) {
  const zipPath = path.join(tmp, 'backup.zip');
  const archive = password
    ? archiver(
        'zip-encrypted' as archiver.Format,
        {
          zlib: { level: 9 },
          encryptionMethod: 'zip20',
          password,
        } as any,
      )
    : archiver('zip', { zlib: { level: 9 } });
  const done = new Promise<void>((resolve, reject) => {
    const out = fs.createWriteStream(zipPath);
    out.on('close', () => resolve());
    archive.on('error', reject);
    archive.pipe(out);
  });
  const files = await collectAnalyticsFiles(machineA);
  files.forEach(({ relPath, data }) =>
    archive.append(data, { name: `${ANALYTICS_BACKUP_PREFIX}${relPath}` }),
  );
  archive.append('{}', { name: 'manifest.json' });
  await archive.finalize();
  await done;

  const zip = new AdmZip(zipPath);
  return zip
    .getEntries()
    .filter(
      (e) => e.entryName.startsWith(ANALYTICS_BACKUP_PREFIX) && !e.isDirectory,
    )
    .map((entry) => ({
      relPath: entry.entryName.substring(ANALYTICS_BACKUP_PREFIX.length),
      data: (password
        ? zip.readFile(entry, password)
        : entry.getData()) as Buffer,
    }));
}

const mdFiles = (dir: string): string[] => {
  const out: string[] = [];
  const walk = (d: string, prefix: string) => {
    fs.readdirSync(d, { withFileTypes: true }).forEach((e) => {
      if (e.name.startsWith('.')) return;
      const rel = prefix ? `${prefix}/${e.name}` : e.name;
      if (e.isDirectory()) walk(path.join(d, e.name), rel);
      else if (e.name.endsWith('.md')) out.push(rel);
    });
  };
  walk(dir, '');
  return out.sort();
};

const summary = async (base: string) =>
  (await new AnalyticsFileStore(base).list(C))
    .map((p) => `${p.id} ${p.routePath} ${p.markdownContent.trim()}`)
    .sort();

describe('analytics pages in a backup', () => {
  it.each([
    ['a plain zip', undefined],
    ['a password-protected zip', 'secret-pw'],
  ])(
    'restores on a new machine from %s with ids and edits',
    async (_label, password) => {
      const addedId = await setUpMachineA();
      const files = await backUpAndRead(password);

      const result = restoreAnalyticsFiles(machineB, files);
      expect(result).toMatchObject({
        pagesWritten: 3,
        pagesRenamed: 0,
        skipped: [],
      });

      // The old rows come back with the backup; opening the connection
      // must not turn them into files a second time.
      expect(
        await new AnalyticsFileStore(machineB).migrate(C, staleRows),
      ).toEqual({ migrated: 0, conflicts: 0, errors: 0 });
      expect(await summary(machineB)).toEqual(await summary(machineA));
      expect(await summary(machineB)).toEqual(
        [
          'r1 / # Home (old)',
          'r2 /hr/headcount # Headcount (edited)',
          `${addedId} /reports/quarterly # Quarterly`,
        ].sort(),
      );
    },
  );

  it('restores on the same install without losing newer edits', async () => {
    const addedId = await setUpMachineA();
    const files = await backUpAndRead();

    // After the backup: one page edited again, one deleted.
    const store = new AnalyticsFileStore(machineA);
    await store.update(C, 'r2', { markdownContent: '# Headcount (newest)' });
    await store.delete(C, addedId);

    const result = restoreAnalyticsFiles(machineA, files);
    expect(result).toMatchObject({ pagesWritten: 1, pagesRenamed: 0 });
    expect(await store.migrate(C, staleRows)).toEqual({
      migrated: 0,
      conflicts: 0,
      errors: 0,
    });
    expect(await summary(machineA)).toEqual(
      [
        'r1 / # Home (old)',
        'r2 /hr/headcount # Headcount (newest)',
        `${addedId} /reports/quarterly # Quarterly`,
      ].sort(),
    );
  });

  it('merges into another machine that already has pages, with no duplicates', async () => {
    const addedId = await setUpMachineA();
    const files = await backUpAndRead();

    // Machine B: its own row already moved, and a different page at "/".
    const storeB = new AnalyticsFileStore(machineB);
    await storeB.migrate(C, [
      {
        id: 'b1',
        title: 'B home',
        routePath: '/',
        markdownContent: '# B home',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-02T00:00:00.000Z',
      },
    ]);

    const result = restoreAnalyticsFiles(machineB, files);
    expect(result).toMatchObject({ pagesWritten: 2, pagesRenamed: 1 });

    // This used to write hr/headcount-2.md with the old content.
    expect(await storeB.migrate(C, staleRows)).toEqual({
      migrated: 0,
      conflicts: 0,
      errors: 0,
    });
    expect(mdFiles(path.join(machineB, C))).toEqual([
      'hr/headcount.md',
      'index-2.md',
      'index.md',
      'reports/quarterly.md',
    ]);
    expect(await summary(machineB)).toEqual(
      [
        'b1 / # B home',
        'r1 /index-2 # Home (old)',
        'r2 /hr/headcount # Headcount (edited)',
        `${addedId} /reports/quarterly # Quarterly`,
      ].sort(),
    );
    const migration = JSON.parse(
      fs.readFileSync(
        path.join(machineB, C, '.analytics', 'migration.json'),
        'utf8',
      ),
    );
    expect(migration.migratedRowIds.sort()).toEqual(['b1', 'r1', 'r2']);
  });

  it('restoring the same backup twice changes nothing', async () => {
    await setUpMachineA();
    const files = await backUpAndRead();
    restoreAnalyticsFiles(machineB, files);
    const before = await summary(machineB);
    expect(restoreAnalyticsFiles(machineB, files)).toMatchObject({
      pagesWritten: 0,
      pagesRenamed: 0,
      pagesKept: 3,
    });
    expect(await summary(machineB)).toEqual(before);
  });

  it('refuses paths that leave the analytics folder', () => {
    const data = Buffer.from('# x');
    const result = restoreAnalyticsFiles(machineB, [
      { relPath: '../evil.md', data },
      { relPath: `${C}/../../evil.md`, data },
      { relPath: '/abs/evil.md', data },
      { relPath: `${C}\\..\\evil.md`, data },
      { relPath: `${C}/script.sh`, data },
    ]);
    expect(result.skipped).toHaveLength(5);
    expect(fs.existsSync(path.join(tmp, 'evil.md'))).toBe(false);
    expect(fs.existsSync(machineB)).toBe(false);
  });
});

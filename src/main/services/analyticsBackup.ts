/* eslint-disable no-await-in-loop, no-continue, no-restricted-syntax -- the export reads one file at a time on purpose */
/**
 * Analytics page files in a backup (Plan 101a).
 *
 * Export walks `<userData>/analytics/` and puts every page (`*.md`) and its
 * `.analytics/*.json` metadata in the archive under `analytics/`.
 *
 * Restore never overwrites a page and never duplicates one:
 * - A page that isn't on disk is written, and keeps its id from the backup's
 *   `index.json` (unless that id is already used here).
 * - A page that is on disk with the same content, or with the same id (the
 *   same page, edited since the backup), is kept as it is.
 * - A different page at the same path is written next to it as `name-2.md`.
 * - The backup's `migration.json` ids are merged into the local list, so the
 *   old database rows that came with the backup are never turned into files
 *   a second time.
 *
 * No Electron imports: the module is used by BackupService and by tests.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

export const ANALYTICS_BACKUP_PREFIX = 'analytics/';

const META_DIR = '.analytics';
const INDEX_FILE = 'index.json';
const MIGRATION_FILE = 'migration.json';
const FOLDER_FILE = '_folder.md';

interface IndexEntry {
  id: string;
  title?: string;
  createdAt: string;
  updatedAt: string;
}

interface LibraryIndex {
  version: 1;
  pages: Record<string, IndexEntry>;
}

interface MigrationState {
  version: 1;
  migratedRowIds: string[];
  lastRunAt?: string;
  completedAt?: string;
}

export interface AnalyticsBackupFile {
  /** Path inside the analytics folder, with `/`. */
  relPath: string;
  data: Buffer;
}

export interface AnalyticsRestoreResult {
  /** Pages written where nothing was. */
  pagesWritten: number;
  /** Pages written next to a different page that had their path. */
  pagesRenamed: number;
  /** Pages already on disk (same content, or the same page edited since). */
  pagesKept: number;
  /** Ids from the backup's migration list added to the local one. */
  migratedIdsMerged: number;
  /** Entries refused (unsafe or unreadable paths). */
  skipped: string[];
  /**
   * The pages written or saved under a new name: their id in the backup, or
   * `<connection>/<file>` for one without, so a caller can count them once
   * with database rows of the same pages.
   */
  restoredPageIds: string[];
}

/** A page, as the store sees it: any `.md`, `Report.MD` too. */
const isPageFile = (name: string) => /\.md$/i.test(name);

const isBackupFile = (name: string) =>
  !name.includes('.tmp-') && (isPageFile(name) || /\.json$/i.test(name));

const isMissing = (error: unknown) =>
  (error as { code?: string } | null)?.code === 'ENOENT';

/**
 * Every page and metadata file under `baseDir`, relative, with `/`. A folder
 * or file that can't be read fails the export: a backup that silently lacks
 * pages would look complete.
 */
export async function collectAnalyticsFiles(
  baseDir: string,
): Promise<AnalyticsBackupFile[]> {
  if (!fs.existsSync(baseDir)) return [];
  const results: AnalyticsBackupFile[] = [];
  const walk = async (dir: string, prefix: string): Promise<void> => {
    const entries = await fs.promises
      .readdir(dir, { withFileTypes: true })
      .catch((error: unknown) => {
        if (isMissing(error)) return null; // removed while the backup ran
        throw new Error(
          `Could not read the Analytics folder "${prefix || '.'}": ${
            (error as Error).message
          }`,
        );
      });
    if (!entries) return;
    // One entry at a time keeps the number of open files small.
    for (const entry of entries) {
      const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
      const abs = path.join(dir, entry.name);
      if (entry.name.includes('.tmp-')) continue;
      if (entry.isDirectory()) {
        await walk(abs, relPath);
      } else if (entry.isFile() && isBackupFile(entry.name)) {
        try {
          results.push({ relPath, data: await fs.promises.readFile(abs) });
        } catch (error) {
          if (!isMissing(error)) {
            throw new Error(
              `Could not read the Analytics file "${relPath}": ${
                (error as Error).message
              }`,
            );
          }
        }
      }
    }
  };
  await walk(baseDir, '');
  return results.sort((a, b) => a.relPath.localeCompare(b.relPath));
}

/** Splits a backup path into safe segments, or null if it isn't safe. */
function safeSegments(relPath: string): string[] | null {
  if (!relPath || relPath.includes('\\') || relPath.includes('\0')) return null;
  if (path.isAbsolute(relPath) || /^[a-zA-Z]:/.test(relPath)) return null;
  const segments = relPath.split('/');
  if (segments.some((s) => s === '' || s === '.' || s === '..')) return null;
  return isBackupFile(segments[segments.length - 1]) ? segments : null;
}

function readJson<T>(file: string): T | null {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8')) as T;
  } catch {
    return null;
  }
}

function parseJson<T>(data: Buffer | undefined): T | null {
  if (!data) return null;
  try {
    return JSON.parse(data.toString('utf8')) as T;
  } catch {
    return null;
  }
}

function writeAtomic(file: string, text: string): void {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${crypto.randomBytes(4).toString('hex')}`;
  fs.writeFileSync(tmp, text, 'utf8');
  fs.renameSync(tmp, file);
}

/**
 * True when writing `abs` stays inside the analytics folder: no link on the
 * way to it, a folder or the file itself, leads out.
 */
function staysInside(rootReal: string, abs: string): boolean {
  const link = fs.lstatSync(abs, { throwIfNoEntry: false });
  if (link?.isSymbolicLink()) return false;
  let probe = path.dirname(abs);
  while (!fs.existsSync(probe)) {
    const up = path.dirname(probe);
    if (up === probe) return false;
    probe = up;
  }
  const real = fs.realpathSync(probe);
  return real === rootReal || real.startsWith(rootReal + path.sep);
}

function restoreConnection(
  dir: string,
  files: Map<string, Buffer>,
  result: AnalyticsRestoreResult,
  canWrite: (abs: string, rel: string) => boolean,
  pageKey: (rel: string) => string,
): void {
  const backupIndex = parseJson<LibraryIndex>(
    files.get(`${META_DIR}/${INDEX_FILE}`),
  );
  const backupMigration = parseJson<MigrationState>(
    files.get(`${META_DIR}/${MIGRATION_FILE}`),
  );
  const backupPages = backupIndex?.pages ?? {};

  const indexPath = path.join(dir, META_DIR, INDEX_FILE);
  const migrationPath = path.join(dir, META_DIR, MIGRATION_FILE);
  const localIndex: LibraryIndex = readJson<LibraryIndex>(indexPath) ?? {
    version: 1,
    pages: {},
  };
  if (!localIndex.pages || typeof localIndex.pages !== 'object') {
    localIndex.pages = {};
  }
  const usedIds = new Set(Object.values(localIndex.pages).map((e) => e.id));
  let indexChanged = false;

  const claim = (rel: string, entry: IndexEntry | undefined) => {
    if (!entry?.id || usedIds.has(entry.id)) return;
    localIndex.pages[rel] = entry;
    usedIds.add(entry.id);
    indexChanged = true;
  };

  const absOf = (rel: string) => path.join(dir, ...rel.split('/'));
  // The backup's page is already at `rel`: the same content, or the same
  // page (by id) edited since. An existing file the index lacks (a restore
  // that stopped before writing the index) gets the backup's id back.
  const holdsBackupPage = (
    rel: string,
    text: string,
    entry: IndexEntry | undefined,
  ): boolean => {
    const abs = absOf(rel);
    if (!fs.statSync(abs).isFile()) return false;
    const local = localIndex.pages[rel];
    if (entry && local?.id === entry.id) return true;
    if (fs.readFileSync(abs, 'utf8') !== text) return false;
    if (!local) claim(rel, entry);
    return true;
  };

  files.forEach((data, rel) => {
    const abs = absOf(rel);
    if (!canWrite(abs, rel)) return;
    if (rel.startsWith(`${META_DIR}/`)) {
      // index.json and migration.json are merged below; other metadata
      // (the migration report) is only filled in where it is missing.
      const name = rel.slice(META_DIR.length + 1);
      if (name === INDEX_FILE || name === MIGRATION_FILE) return;
      if (!fs.existsSync(abs)) writeAtomic(abs, data.toString('utf8'));
      return;
    }
    if (!isPageFile(rel)) return;
    const isFolderFile = rel.split('/').pop()?.toLowerCase() === FOLDER_FILE;
    const text = data.toString('utf8');
    if (!fs.existsSync(abs)) {
      writeAtomic(abs, text);
      if (!isFolderFile) {
        claim(rel, backupPages[rel]);
        result.pagesWritten += 1;
        result.restoredPageIds.push(backupPages[rel]?.id ?? pageKey(rel));
      }
      return;
    }
    if (isFolderFile) return;
    const backupEntry = backupPages[rel];
    if (holdsBackupPage(rel, text, backupEntry)) {
      result.pagesKept += 1;
      return;
    }
    // A different page holds this path: keep both. An earlier restore of
    // this backup may have saved it as `name-N.md` already.
    const base = rel.replace(/\.md$/i, '');
    for (let n = 2; ; n += 1) {
      const candidate = `${base}-${n}.md`;
      const candidateAbs = absOf(candidate);
      if (!canWrite(candidateAbs, candidate)) return;
      if (!fs.existsSync(candidateAbs)) {
        writeAtomic(candidateAbs, text);
        claim(candidate, backupEntry);
        result.pagesRenamed += 1;
        result.restoredPageIds.push(backupEntry?.id ?? pageKey(candidate));
        return;
      }
      if (holdsBackupPage(candidate, text, backupEntry)) {
        result.pagesKept += 1;
        return;
      }
    }
  });

  if (
    (indexChanged || (!fs.existsSync(indexPath) && backupIndex)) &&
    canWrite(indexPath, `${META_DIR}/${INDEX_FILE}`)
  ) {
    writeAtomic(indexPath, `${JSON.stringify(localIndex, null, 2)}\n`);
  }

  const backupIds = backupMigration?.migratedRowIds ?? [];
  if (backupIds.length > 0) {
    const localMigration = readJson<MigrationState>(migrationPath);
    const merged = new Set(localMigration?.migratedRowIds ?? []);
    const before = merged.size;
    backupIds.forEach((id) => merged.add(id));
    result.migratedIdsMerged += merged.size - before;
    if (
      (merged.size !== before || !localMigration) &&
      canWrite(migrationPath, `${META_DIR}/${MIGRATION_FILE}`)
    ) {
      const next: MigrationState = {
        ...(backupMigration ?? {}),
        ...(localMigration ?? {}),
        version: 1,
        migratedRowIds: Array.from(merged),
      };
      writeAtomic(migrationPath, `${JSON.stringify(next, null, 2)}\n`);
    }
  }
}

/** Restores backup files into `baseDir` (see the module comment). */
export function restoreAnalyticsFiles(
  baseDir: string,
  files: AnalyticsBackupFile[],
): AnalyticsRestoreResult {
  const result: AnalyticsRestoreResult = {
    pagesWritten: 0,
    pagesRenamed: 0,
    pagesKept: 0,
    migratedIdsMerged: 0,
    skipped: [],
    restoredPageIds: [],
  };
  const safe = files.flatMap(({ relPath, data }) => {
    const segments = safeSegments(relPath);
    if (!segments) {
      result.skipped.push(relPath);
      return [];
    }
    return [{ relPath, data, segments }];
  });
  if (safe.length === 0) return result;
  fs.mkdirSync(baseDir, { recursive: true });
  const rootReal = fs.realpathSync(baseDir);
  // Every write is checked on disk too: a linked folder inside the
  // analytics folder must not take a restored file outside it.
  const canWrite = (abs: string, rel: string) => {
    if (staysInside(rootReal, abs)) return true;
    result.skipped.push(rel);
    return false;
  };
  const byConnection = new Map<string, Map<string, Buffer>>();
  safe.forEach(({ relPath, data, segments }) => {
    if (segments.length === 1) {
      // A file at the top of the analytics folder: fill in if missing.
      const abs = path.join(baseDir, segments[0]);
      if (canWrite(abs, relPath) && !fs.existsSync(abs)) {
        writeAtomic(abs, data.toString('utf8'));
      }
      return;
    }
    const [connection, ...rest] = segments;
    if (!byConnection.has(connection)) byConnection.set(connection, new Map());
    byConnection.get(connection)!.set(rest.join('/'), data);
  });
  byConnection.forEach((connectionFiles, connection) => {
    restoreConnection(
      path.join(baseDir, connection),
      connectionFiles,
      result,
      (abs, rel) => canWrite(abs, `${connection}/${rel}`),
      (rel) => `${connection}/${rel}`,
    );
  });
  return result;
}

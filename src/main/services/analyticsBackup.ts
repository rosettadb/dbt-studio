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
}

const isBackupFile = (name: string) =>
  !name.includes('.tmp-') && (name.endsWith('.md') || name.endsWith('.json'));

/** Every page and metadata file under `baseDir`, relative, with `/`. */
export async function collectAnalyticsFiles(
  baseDir: string,
): Promise<AnalyticsBackupFile[]> {
  if (!fs.existsSync(baseDir)) return [];
  const results: AnalyticsBackupFile[] = [];
  const walk = async (dir: string, prefix: string): Promise<void> => {
    const entries = await fs.promises
      .readdir(dir, { withFileTypes: true })
      .catch(() => null);
    if (!entries) return;
    await Promise.all(
      entries.map(async (entry) => {
        const relPath = prefix ? `${prefix}/${entry.name}` : entry.name;
        const abs = path.join(dir, entry.name);
        if (entry.name.includes('.tmp-')) return;
        if (entry.isDirectory()) {
          await walk(abs, relPath);
        } else if (entry.isFile() && isBackupFile(entry.name)) {
          const data = await fs.promises.readFile(abs).catch(() => null);
          if (data) results.push({ relPath, data });
        }
      }),
    );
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

/** `a/b.md` → the first `a/b-N.md` that doesn't exist. */
function freeName(dir: string, rel: string): string {
  const base = rel.replace(/\.md$/i, '');
  let n = 2;
  while (fs.existsSync(path.join(dir, ...`${base}-${n}.md`.split('/')))) {
    n += 1;
  }
  return `${base}-${n}.md`;
}

function restoreConnection(
  dir: string,
  files: Map<string, Buffer>,
  result: AnalyticsRestoreResult,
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

  files.forEach((data, rel) => {
    if (rel.startsWith(`${META_DIR}/`)) {
      // index.json and migration.json are merged below; other metadata
      // (the migration report) is only filled in where it is missing.
      const name = rel.slice(META_DIR.length + 1);
      if (name === INDEX_FILE || name === MIGRATION_FILE) return;
      const abs = path.join(dir, ...rel.split('/'));
      if (!fs.existsSync(abs)) writeAtomic(abs, data.toString('utf8'));
      return;
    }
    if (!rel.endsWith('.md')) return;
    const isFolderFile = rel.split('/').pop() === FOLDER_FILE;
    const abs = path.join(dir, ...rel.split('/'));
    if (!fs.existsSync(abs)) {
      writeAtomic(abs, data.toString('utf8'));
      if (!isFolderFile) {
        claim(rel, backupPages[rel]);
        result.pagesWritten += 1;
      }
      return;
    }
    if (isFolderFile) return;
    const backupEntry = backupPages[rel];
    // Compared as text: pages and metadata are UTF-8.
    const sameContent = fs.readFileSync(abs, 'utf8') === data.toString('utf8');
    const samePage =
      backupEntry && localIndex.pages[rel]?.id === backupEntry.id;
    if (sameContent || samePage) {
      result.pagesKept += 1;
      return;
    }
    // A different page holds this path: keep both.
    const renamed = freeName(dir, rel);
    writeAtomic(path.join(dir, ...renamed.split('/')), data.toString('utf8'));
    claim(renamed, backupEntry);
    result.pagesRenamed += 1;
  });

  if (indexChanged || (!fs.existsSync(indexPath) && backupIndex)) {
    writeAtomic(indexPath, `${JSON.stringify(localIndex, null, 2)}\n`);
  }

  const backupIds = backupMigration?.migratedRowIds ?? [];
  if (backupIds.length > 0) {
    const localMigration = readJson<MigrationState>(migrationPath);
    const merged = new Set(localMigration?.migratedRowIds ?? []);
    const before = merged.size;
    backupIds.forEach((id) => merged.add(id));
    result.migratedIdsMerged += merged.size - before;
    if (merged.size !== before || !localMigration) {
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
  };
  const byConnection = new Map<string, Map<string, Buffer>>();
  files.forEach(({ relPath, data }) => {
    const segments = safeSegments(relPath);
    if (!segments) {
      result.skipped.push(relPath);
      return;
    }
    if (segments.length === 1) {
      // A file at the top of the analytics folder: fill in if missing.
      const abs = path.join(baseDir, segments[0]);
      if (!fs.existsSync(abs)) writeAtomic(abs, data.toString('utf8'));
      return;
    }
    const [connection, ...rest] = segments;
    if (!byConnection.has(connection)) byConnection.set(connection, new Map());
    byConnection.get(connection)!.set(rest.join('/'), data);
  });
  byConnection.forEach((connectionFiles, connection) => {
    restoreConnection(path.join(baseDir, connection), connectionFiles, result);
  });
  return result;
}

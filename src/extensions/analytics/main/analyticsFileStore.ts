/* eslint-disable class-methods-use-this, no-await-in-loop, no-continue, no-restricted-syntax -- file steps of one library run in order, inside its queue */
/**
 * Analytics pages as Markdown files (Plan 101a).
 *
 * Each connection has a library under `<root>/<connection-id>/`:
 *
 *   index.md, sales-reports/q4-review.md, ...   one file per page, exactly
 *                                               the page's Markdown
 *   sales-reports/_folder.md                    optional folder title/position
 *   .analytics/index.json                       page ids and timestamps
 *   .analytics/migration.json                   database rows already moved
 *   .analytics/migration-report.json            what the migration did
 *
 * A page's route is its file path, so moving a page renames its file. Ids are
 * kept in the index rather than in the page's frontmatter, so a page's
 * Markdown round-trips unchanged. Every operation on a library runs after the
 * previous one on the same library, and files are written atomically.
 */
import fs from 'fs';
import path from 'path';
import crypto from 'crypto';
import type { AnalyticsPage } from '../../../extensionApi/studioMain/analyticsPagesTypes';
import { parseFrontmatter } from '../shared/analyticsBi/parser';
import {
  FOLDER_META_FILE,
  LIBRARY_META_DIR,
  folderMetaMarkdown,
  humanizeSegment,
  isSameOrInside,
  normalizeFolderPath,
  relPathToRoute,
  routeToRelPath,
  sanitizeRoute,
  type AnalyticsFolder,
} from '../shared/analyticsLibrary';

interface IndexEntry {
  id: string;
  /** Title given in Studio; the page's frontmatter title wins. */
  title?: string;
  createdAt: string;
  updatedAt: string;
}

interface LibraryIndex {
  version: 1;
  /** Keyed by the page's file, relative, with `/`. */
  pages: Record<string, IndexEntry>;
}

interface MigrationState {
  version: 1;
  migratedRowIds: string[];
  lastRunAt?: string;
  completedAt?: string;
}

export interface MigrationReportEntry {
  at: string;
  rowId: string;
  routePath: string;
  destination?: string;
  status: 'written' | 'already-present' | 'renamed' | 'error';
  message?: string;
}

export interface MigrationResult {
  migrated: number;
  conflicts: number;
  errors: number;
}

/** A page row from the database, as the migration reads it. */
export type LegacyPageRow = Pick<
  AnalyticsPage,
  'id' | 'title' | 'routePath' | 'markdownContent' | 'createdAt' | 'updatedAt'
>;

const CONNECTION_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/;
/** How long after the store's last write the watcher waits before checking. */
const OWN_WRITE_SETTLE_MS = 300;

/** How long the store remembers what its own changes left on disk. */
const OWN_CHANGE_MEMORY_MS = 10_000;

/** What one of the store's own changes left at a path. */
interface OwnChange {
  /** The file's mtime after the change; null when the change removed it. */
  mtimeMs: number | null;
  /** A folder renamed or deleted: what lies inside it changed too. */
  tree: boolean;
  at: number;
}

const nowIso = () => new Date().toISOString();

/** Page files read at the same time: well under the process's file limit. */
const READ_CONCURRENCY = 16;

const isMissing = (error: unknown) =>
  (error as { code?: string } | null)?.code === 'ENOENT';

/** Runs `fn` over `items`, at most `limit` at a time. */
async function forEachLimit<T>(
  items: T[],
  limit: number,
  fn: (item: T) => Promise<void>,
): Promise<void> {
  let next = 0;
  const worker = async () => {
    while (next < items.length) {
      const item = items[next];
      next += 1;
      await fn(item);
    }
  };
  await Promise.all(
    Array.from({ length: Math.min(limit, items.length) }, worker),
  );
}

function isHiddenName(name: string): boolean {
  return name.startsWith('.') || name.startsWith('_');
}

async function exists(target: string): Promise<boolean> {
  try {
    await fs.promises.lstat(target);
    return true;
  } catch {
    return false;
  }
}

/** Writes through a temporary file in the same folder, then renames. */
async function writeAtomic(file: string, content: string): Promise<void> {
  await fs.promises.mkdir(path.dirname(file), { recursive: true });
  const tmp = path.join(
    path.dirname(file),
    `.${path.basename(file)}.tmp-${crypto.randomBytes(6).toString('hex')}`,
  );
  await fs.promises.writeFile(tmp, content, 'utf8');
  try {
    await fs.promises.rename(tmp, file);
  } catch (error) {
    await fs.promises.rm(tmp, { force: true });
    throw error;
  }
}

async function readJson<T>(file: string, fallback: T): Promise<T> {
  try {
    return JSON.parse(await fs.promises.readFile(file, 'utf8')) as T;
  } catch {
    return fallback;
  }
}

export class AnalyticsFileStore {
  private readonly queues = new Map<string, Promise<unknown>>();

  private readonly lastOwnWrite = new Map<string, number>();

  /** Paths the running operation changes, per library. */
  private readonly pendingOwn = new Map<string, Map<string, boolean>>();

  /** What the store's recent changes left on disk, per library. */
  private readonly ownChanges = new Map<string, Map<string, OwnChange>>();

  readonly rootDir: string;

  constructor(rootDir: string) {
    this.rootDir = rootDir;
  }

  // ─── Paths ────────────────────────────────────────────────────────────

  /** The library folder of a connection. Refuses ids that are not a name. */
  connectionDir(connectionId: string): string {
    if (!CONNECTION_ID_RE.test(connectionId) || connectionId.includes('..')) {
      throw new Error(`Invalid connection id: ${connectionId}`);
    }
    return path.join(path.resolve(this.rootDir), connectionId);
  }

  /**
   * An absolute path inside the library for a relative path. Throws when the
   * path, or a link on the way to it, would leave the library.
   */
  private async resolveInside(dir: string, rel: string): Promise<string> {
    const target = path.resolve(dir, ...rel.split('/').filter(Boolean));
    if (target !== dir && !target.startsWith(dir + path.sep)) {
      throw new Error(`Path is outside the Analytics library: ${rel}`);
    }
    // The deepest part that exists must resolve inside the library too.
    let probe = target;
    while (probe !== dir && !(await exists(probe))) probe = path.dirname(probe);
    if (await exists(probe)) {
      const realDir = await fs.promises.realpath(dir);
      const realProbe = await fs.promises.realpath(probe);
      if (realProbe !== realDir && !realProbe.startsWith(realDir + path.sep)) {
        throw new Error(`Path is outside the Analytics library: ${rel}`);
      }
    }
    return target;
  }

  private metaFile(dir: string, name: string): string {
    return path.join(dir, LIBRARY_META_DIR, name);
  }

  // ─── Serialization and own writes ─────────────────────────────────────

  /** Runs `fn` after every earlier operation on the same library. */
  private run<T>(connectionId: string, fn: () => Promise<T>): Promise<T> {
    const previous = this.queues.get(connectionId) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(() => this.runAndSettle(connectionId, fn));
    this.queues.set(connectionId, next);
    return next.finally(() => {
      if (this.queues.get(connectionId) === next) {
        this.queues.delete(connectionId);
      }
    });
  }

  /** Runs one operation, then records what its writes left on disk. */
  private async runAndSettle<T>(
    connectionId: string,
    fn: () => Promise<T>,
  ): Promise<T> {
    try {
      return await fn();
    } finally {
      await this.settleOwnWrites(connectionId);
    }
  }

  /**
   * Notes the paths the running operation is about to change; `tree` for a
   * folder that is renamed or deleted with what is in it.
   */
  private markOwnWrite(connectionId: string, paths: string[], tree = false) {
    this.lastOwnWrite.set(connectionId, Date.now());
    const pending = this.pendingOwn.get(connectionId) ?? new Map();
    paths.forEach((p) => pending.set(p, tree || pending.get(p) === true));
    this.pendingOwn.set(connectionId, pending);
  }

  /** After an operation: remembers what its changes left at each path. */
  private async settleOwnWrites(connectionId: string): Promise<void> {
    const pending = this.pendingOwn.get(connectionId);
    if (!pending) return;
    this.pendingOwn.delete(connectionId);
    const now = Date.now();
    const known = this.ownChanges.get(connectionId) ?? new Map();
    await Promise.all(
      Array.from(pending).map(async ([p, tree]) => {
        const stat = await fs.promises.stat(p).catch(() => null);
        known.set(p, { mtimeMs: stat ? stat.mtimeMs : null, tree, at: now });
      }),
    );
    known.forEach((change, p) => {
      if (now - change.at > OWN_CHANGE_MEMORY_MS) known.delete(p);
    });
    this.ownChanges.set(connectionId, known);
    this.lastOwnWrite.set(connectionId, now);
  }

  /**
   * For the watcher: how long to wait before telling Studio's own changes
   * from outside ones (0 once the store has been quiet for a moment).
   */
  ownWriteSettleLeft(connectionId: string): number {
    if (this.pendingOwn.has(connectionId)) return OWN_WRITE_SETTLE_MS;
    const at = this.lastOwnWrite.get(connectionId);
    if (at === undefined) return 0;
    return Math.max(0, OWN_WRITE_SETTLE_MS - (Date.now() - at));
  }

  /**
   * For the watcher: true when `absPath` is as one of the store's own
   * changes left it. A file changed again since, by anything else, is not.
   */
  async isOwnChange(connectionId: string, absPath: string): Promise<boolean> {
    const known = this.ownChanges.get(connectionId);
    if (!known) return false;
    const now = Date.now();
    const stat = await fs.promises.stat(absPath).catch(() => null);
    const own = known.get(absPath);
    if (own && own.mtimeMs === (stat ? stat.mtimeMs : null)) return true;
    let result = false;
    known.forEach((change, p) => {
      if (result || now - change.at > OWN_CHANGE_MEMORY_MS) return;
      // Only a folder change made after the store's last write of this path.
      if (own && change.at < own.at) return;
      // A folder that holds a path the store changed.
      if (stat?.isDirectory() && p.startsWith(absPath + path.sep)) {
        result = true;
      }
      // Inside a folder the store moved or deleted, and not changed since.
      if (
        change.tree &&
        absPath.startsWith(p + path.sep) &&
        (change.mtimeMs === null
          ? !stat
          : Boolean(stat && (stat.isDirectory() || stat.mtimeMs <= change.at)))
      ) {
        result = true;
      }
    });
    return result;
  }

  // ─── Index ────────────────────────────────────────────────────────────

  private async readIndex(dir: string): Promise<LibraryIndex> {
    const index = await readJson<LibraryIndex>(
      this.metaFile(dir, 'index.json'),
      {
        version: 1,
        pages: {},
      },
    );
    return index && typeof index.pages === 'object'
      ? index
      : { version: 1, pages: {} };
  }

  private async writeIndex(
    connectionId: string,
    dir: string,
    index: LibraryIndex,
  ): Promise<void> {
    this.markOwnWrite(connectionId, [this.metaFile(dir, 'index.json')]);
    await writeAtomic(
      this.metaFile(dir, 'index.json'),
      `${JSON.stringify(index, null, 2)}\n`,
    );
  }

  // ─── Scanning ─────────────────────────────────────────────────────────

  /**
   * Page files and folders, relative, with `/`. Links are skipped. A folder
   * that can't be read is an error, not an empty folder: pruning the index
   * from a partial list would give its pages new ids once it can be read.
   */
  private async scan(
    dir: string,
  ): Promise<{ files: string[]; folders: string[] }> {
    const files: string[] = [];
    const folders: string[] = [];
    const walk = async (abs: string, rel: string) => {
      const entries = await fs.promises
        .readdir(abs, { withFileTypes: true })
        .catch((error: unknown) => {
          // No library yet, or a folder removed while scanning.
          if (isMissing(error)) return null;
          throw new Error(
            `Could not read Analytics folder "${rel || '.'}": ${
              (error as Error).message
            }`,
          );
        });
      if (!entries) return;
      // One folder at a time keeps the number of open folders small.
      for (const entry of entries) {
        if (isHiddenName(entry.name)) continue;
        const childRel = rel ? `${rel}/${entry.name}` : entry.name;
        if (entry.isDirectory()) {
          folders.push(childRel);
          await walk(path.join(abs, entry.name), childRel);
        } else if (entry.isFile() && /\.md$/i.test(entry.name)) {
          files.push(childRel);
        }
      }
    };
    await walk(dir, '');
    files.sort();
    folders.sort();
    return { files, folders };
  }

  private async readPages(
    connectionId: string,
    dir: string,
  ): Promise<{
    pages: Array<AnalyticsPage & { relPath: string }>;
    index: LibraryIndex;
  }> {
    const { files } = await this.scan(dir);
    const index = await this.readIndex(dir);
    let changed = false;
    const pages: Array<AnalyticsPage & { relPath: string }> = [];

    const present = new Set<string>();
    await forEachLimit(files, READ_CONCURRENCY, async (rel) => {
      const abs = path.join(dir, ...rel.split('/'));
      let content: string;
      let stat: fs.Stats;
      try {
        [content, stat] = await Promise.all([
          fs.promises.readFile(abs, 'utf8'),
          fs.promises.stat(abs),
        ]);
      } catch (error) {
        // Deleted since the scan: gone. Anything else (no access, too many
        // open files) fails the call rather than hiding the page.
        if (isMissing(error)) return;
        throw new Error(
          `Could not read Analytics page "${rel}": ${(error as Error).message}`,
        );
      }
      present.add(rel);
      let entry = index.pages[rel];
      if (!entry) {
        // A file added outside Studio gets an id the first time it is seen.
        entry = {
          id: crypto.randomUUID(),
          createdAt: (stat.birthtime ?? stat.mtime).toISOString(),
          updatedAt: stat.mtime.toISOString(),
        };
        index.pages[rel] = entry;
        changed = true;
      }
      pages.push(this.buildPage(connectionId, rel, content, entry, stat.mtime));
    });

    // Entries whose file is gone (deleted or moved outside Studio).
    Object.keys(index.pages).forEach((rel) => {
      if (!present.has(rel)) {
        delete index.pages[rel];
        changed = true;
      }
    });
    // Two files can never share an id; a copied index line would.
    const seen = new Set<string>();
    Object.entries(index.pages)
      .sort(([a], [b]) => a.localeCompare(b))
      .forEach(([rel, entry]) => {
        if (seen.has(entry.id)) {
          entry.id = crypto.randomUUID();
          const page = pages.find((p) => p.relPath === rel);
          if (page) page.id = entry.id;
          changed = true;
        }
        seen.add(entry.id);
      });

    if (changed) await this.writeIndex(connectionId, dir, index);
    pages.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
    return { pages, index };
  }

  private buildPage(
    connectionId: string,
    rel: string,
    content: string,
    entry: IndexEntry,
    mtime?: Date,
  ): AnalyticsPage & { relPath: string } {
    const fmTitle = parseFrontmatter(content).frontmatter.title;
    const baseName = rel.split('/').pop()!.replace(/\.md$/i, '');
    const mtimeIso = mtime?.toISOString();
    return {
      id: entry.id,
      connectionId,
      title:
        (typeof fmTitle === 'string' && fmTitle.trim()) ||
        entry.title ||
        humanizeSegment(baseName),
      routePath: relPathToRoute(rel),
      markdownContent: content,
      createdAt: entry.createdAt,
      updatedAt:
        mtimeIso && mtimeIso > entry.updatedAt ? mtimeIso : entry.updatedAt,
      relPath: rel,
    };
  }

  private static strip(
    page: AnalyticsPage & { relPath?: string },
  ): AnalyticsPage {
    // eslint-disable-next-line @typescript-eslint/no-unused-vars
    const { relPath, ...rest } = page;
    return rest;
  }

  // ─── Pages ────────────────────────────────────────────────────────────

  list(connectionId: string): Promise<AnalyticsPage[]> {
    return this.run(connectionId, async () => {
      const dir = this.connectionDir(connectionId);
      const { pages } = await this.readPages(connectionId, dir);
      return pages.map(AnalyticsFileStore.strip);
    });
  }

  async get(connectionId: string, pageId: string): Promise<AnalyticsPage> {
    const page = (await this.list(connectionId)).find((p) => p.id === pageId);
    if (!page) throw new Error(`Analytics page not found: ${pageId}`);
    return page;
  }

  create(
    connectionId: string,
    data: { title: string; routePath: string; markdownContent: string },
  ): Promise<AnalyticsPage> {
    return this.run(connectionId, async () => {
      const dir = this.connectionDir(connectionId);
      const rel = routeToRelPath(data.routePath);
      const abs = await this.resolveInside(dir, rel);
      const index = await this.readIndex(dir);
      if (await exists(abs)) {
        throw new Error(`Route path already exists: ${data.routePath}`);
      }
      const at = nowIso();
      const content = data.markdownContent ?? '';
      this.markOwnWrite(connectionId, [abs]);
      await writeAtomic(abs, content);
      const entry: IndexEntry = {
        id: crypto.randomUUID(),
        title: data.title,
        createdAt: at,
        updatedAt: at,
      };
      index.pages[rel] = entry;
      await this.writeIndex(connectionId, dir, index);
      return AnalyticsFileStore.strip(
        this.buildPage(connectionId, rel, content, entry),
      );
    });
  }

  update(
    connectionId: string,
    pageId: string,
    updates: { title?: string; routePath?: string; markdownContent?: string },
  ): Promise<AnalyticsPage> {
    return this.run(connectionId, async () => {
      const dir = this.connectionDir(connectionId);
      const { pages, index } = await this.readPages(connectionId, dir);
      const page = pages.find((p) => p.id === pageId);
      if (!page) throw new Error(`Analytics page not found: ${pageId}`);
      let rel = page.relPath;
      const entry = index.pages[rel];

      if (updates.routePath !== undefined) {
        const nextRel = routeToRelPath(updates.routePath);
        if (nextRel !== rel) {
          const from = await this.resolveInside(dir, rel);
          const to = await this.resolveInside(dir, nextRel);
          if (await exists(to)) {
            throw new Error(`Route path already exists: ${updates.routePath}`);
          }
          await fs.promises.mkdir(path.dirname(to), { recursive: true });
          this.markOwnWrite(connectionId, [from, to]);
          await fs.promises.rename(from, to);
          delete index.pages[rel];
          index.pages[nextRel] = entry;
          rel = nextRel;
        }
      }
      if (updates.markdownContent !== undefined) {
        const target = await this.resolveInside(dir, rel);
        this.markOwnWrite(connectionId, [target]);
        await writeAtomic(target, updates.markdownContent);
      }
      if (updates.title !== undefined) entry.title = updates.title;
      entry.updatedAt = nowIso();
      index.pages[rel] = entry;
      await this.writeIndex(connectionId, dir, index);
      const after = await this.readPages(connectionId, dir);
      return AnalyticsFileStore.strip(
        after.pages.find((p) => p.relPath === rel)!,
      );
    });
  }

  delete(connectionId: string, pageId: string): Promise<void> {
    return this.run(connectionId, async () => {
      const dir = this.connectionDir(connectionId);
      const { pages, index } = await this.readPages(connectionId, dir);
      const page = pages.find((p) => p.id === pageId);
      if (!page) throw new Error(`Analytics page not found: ${pageId}`);
      const target = await this.resolveInside(dir, page.relPath);
      this.markOwnWrite(connectionId, [target]);
      await fs.promises.rm(target, { force: true });
      delete index.pages[page.relPath];
      await this.writeIndex(connectionId, dir, index);
    });
  }

  // ─── Folders ──────────────────────────────────────────────────────────

  private async readFolderMeta(
    dir: string,
    folder: string,
  ): Promise<{ title?: string; position?: number }> {
    try {
      const text = await fs.promises.readFile(
        path.join(dir, ...folder.split('/'), FOLDER_META_FILE),
        'utf8',
      );
      const { frontmatter } = parseFrontmatter(text);
      const position = Number(frontmatter.sidebar_position);
      return {
        title: frontmatter.title?.trim() || undefined,
        position:
          frontmatter.sidebar_position !== undefined &&
          Number.isFinite(position)
            ? position
            : undefined,
      };
    } catch {
      return {};
    }
  }

  listFolders(connectionId: string): Promise<AnalyticsFolder[]> {
    return this.run(connectionId, async () => {
      const dir = this.connectionDir(connectionId);
      const { folders } = await this.scan(dir);
      return Promise.all(
        folders.map(async (folder) => {
          const meta = await this.readFolderMeta(dir, folder);
          return {
            path: folder,
            title: meta.title ?? humanizeSegment(folder.split('/').pop()!),
            ...(meta.position !== undefined && { position: meta.position }),
          };
        }),
      );
    });
  }

  /** Writes or removes `_folder.md` so the folder shows `title`. */
  private async writeFolderTitle(
    connectionId: string,
    dir: string,
    folder: string,
    title: string | undefined,
  ): Promise<void> {
    const metaPath = await this.resolveInside(
      dir,
      `${folder}/${FOLDER_META_FILE}`,
    );
    const current = await this.readFolderMeta(dir, folder);
    const name = folder.split('/').pop()!;
    const clean = title?.trim();
    this.markOwnWrite(connectionId, [metaPath]);
    if (!clean || clean === humanizeSegment(name)) {
      if (current.position === undefined) {
        await fs.promises.rm(metaPath, { force: true });
      } else {
        await writeAtomic(
          metaPath,
          folderMetaMarkdown(humanizeSegment(name), current.position),
        );
      }
      return;
    }
    await writeAtomic(metaPath, folderMetaMarkdown(clean, current.position));
  }

  createFolder(
    connectionId: string,
    folderPath: string,
    title?: string,
  ): Promise<AnalyticsFolder> {
    return this.run(connectionId, async () => {
      const dir = this.connectionDir(connectionId);
      const folder = normalizeFolderPath(folderPath);
      if (!folder) throw new Error('A folder needs a name');
      const abs = await this.resolveInside(dir, folder);
      if (await exists(abs)) {
        throw new Error(`A folder named "${folder}" already exists`);
      }
      this.markOwnWrite(connectionId, [abs]);
      await fs.promises.mkdir(abs, { recursive: true });
      if (title) await this.writeFolderTitle(connectionId, dir, folder, title);
      const meta = await this.readFolderMeta(dir, folder);
      return {
        path: folder,
        title: meta.title ?? humanizeSegment(folder.split('/').pop()!),
      };
    });
  }

  /**
   * Renames or moves a folder with everything in it, and (when given) sets
   * its title. Page ids stay the same; their routes follow the folder.
   */
  renameFolder(
    connectionId: string,
    fromPath: string,
    toPath: string,
    title?: string,
  ): Promise<AnalyticsFolder> {
    return this.run(connectionId, async () => {
      const dir = this.connectionDir(connectionId);
      const from = normalizeFolderPath(fromPath);
      const to = normalizeFolderPath(toPath);
      if (!from || !to) throw new Error('A folder needs a name');
      const fromAbs = await this.resolveInside(dir, from);
      if (!(await exists(fromAbs))) {
        throw new Error(`Folder not found: ${from}`);
      }
      if (to !== from) {
        if (isSameOrInside(to, from)) {
          throw new Error('A folder cannot be moved into itself');
        }
        const toAbs = await this.resolveInside(dir, to);
        if (await exists(toAbs)) {
          throw new Error(`A folder named "${to}" already exists`);
        }
        const index = await this.readIndex(dir);
        await fs.promises.mkdir(path.dirname(toAbs), { recursive: true });
        this.markOwnWrite(connectionId, [fromAbs, toAbs], true);
        await fs.promises.rename(fromAbs, toAbs);
        const pages: LibraryIndex['pages'] = {};
        Object.entries(index.pages).forEach(([rel, entry]) => {
          pages[
            isSameOrInside(rel, from) ? `${to}${rel.slice(from.length)}` : rel
          ] = entry;
        });
        index.pages = pages;
        await this.writeIndex(connectionId, dir, index);
      }
      if (title !== undefined) {
        await this.writeFolderTitle(connectionId, dir, to, title);
      }
      const meta = await this.readFolderMeta(dir, to);
      return {
        path: to,
        title: meta.title ?? humanizeSegment(to.split('/').pop()!),
        ...(meta.position !== undefined && { position: meta.position }),
      };
    });
  }

  /** Deletes a folder that holds no pages (empty folders inside it go too). */
  deleteFolder(connectionId: string, folderPath: string): Promise<void> {
    return this.run(connectionId, async () => {
      const dir = this.connectionDir(connectionId);
      const folder = normalizeFolderPath(folderPath);
      if (!folder) throw new Error('A folder needs a name');
      const abs = await this.resolveInside(dir, folder);
      const { files } = await this.scan(dir);
      if (files.some((rel) => isSameOrInside(rel, folder))) {
        throw new Error('Move or delete the pages in this folder first');
      }
      const stat = await fs.promises.lstat(abs).catch(() => null);
      if (!stat) return;
      if (stat.isSymbolicLink()) throw new Error('Folder is a link');
      this.markOwnWrite(connectionId, [abs], true);
      await fs.promises.rm(abs, { recursive: true, force: true });
    });
  }

  // ─── Migration from the database ──────────────────────────────────────

  /**
   * Writes the rows not moved yet into files. Safe to run again: a row is
   * moved once (its id is recorded), a file already holding the row's page
   * is adopted, and a different file at the same path is never overwritten.
   * Throws when a row could not be moved; the rows that were stay moved.
   */
  migrate(
    connectionId: string,
    rows: LegacyPageRow[],
  ): Promise<MigrationResult> {
    return this.run(connectionId, async () => {
      const dir = this.connectionDir(connectionId);
      const statePath = this.metaFile(dir, 'migration.json');
      const state = await readJson<MigrationState>(statePath, {
        version: 1,
        migratedRowIds: [],
      });
      const migrated = new Set(state.migratedRowIds ?? []);
      const pending = rows.filter((row) => !migrated.has(row.id));
      const result: MigrationResult = { migrated: 0, conflicts: 0, errors: 0 };
      if (pending.length === 0) return result;

      const { pages, index } = await this.readPages(connectionId, dir);
      const idsInLibrary = new Set(pages.map((p) => p.id));
      const report: MigrationReportEntry[] = [];

      for (const row of pending) {
        const at = nowIso();
        try {
          if (idsInLibrary.has(row.id)) {
            // Written by an earlier, interrupted run (or restored from a backup).
            migrated.add(row.id);
            report.push({
              at,
              rowId: row.id,
              routePath: row.routePath,
              status: 'already-present',
            });
            continue;
          }
          const content = row.markdownContent ?? '';
          let rel = routeToRelPath(sanitizeRoute(row.routePath));
          let status: MigrationReportEntry['status'] = 'written';
          // eslint-disable-next-line no-await-in-loop
          let abs = await this.resolveInside(dir, rel);
          // eslint-disable-next-line no-await-in-loop
          if (await exists(abs)) {
            // eslint-disable-next-line no-await-in-loop
            const existing = await fs.promises
              .readFile(abs, 'utf8')
              .catch(() => null);
            const holder = index.pages[rel];
            // Another moved row owns this file (two routes that make the same
            // file name, such as /a:b and /a?b): this row gets a file of its
            // own below, even when the content is the same.
            const ownedByMovedRow = !!holder && migrated.has(holder.id);
            if (existing === content && !ownedByMovedRow) {
              // The same page is already there (an interrupted run, or a
              // restored backup): adopt it under the row's id.
              if (holder) idsInLibrary.delete(holder.id);
              index.pages[rel] = {
                id: row.id,
                title: row.title,
                createdAt: row.createdAt ?? at,
                updatedAt: row.updatedAt ?? at,
              };
              idsInLibrary.add(row.id);
              migrated.add(row.id);
              result.migrated += 1;
              report.push({
                at,
                rowId: row.id,
                routePath: row.routePath,
                destination: rel,
                status: 'already-present',
              });
              continue;
            }
            const base = rel.replace(/\.md$/i, '');
            let n = 2;
            // eslint-disable-next-line no-await-in-loop
            while (
              await exists(path.join(dir, ...`${base}-${n}.md`.split('/')))
            )
              n += 1;
            rel = `${base}-${n}.md`;
            // eslint-disable-next-line no-await-in-loop
            abs = await this.resolveInside(dir, rel);
            status = 'renamed';
            result.conflicts += 1;
          }
          this.markOwnWrite(connectionId, [abs]);
          // eslint-disable-next-line no-await-in-loop
          await writeAtomic(abs, content);
          // eslint-disable-next-line no-await-in-loop
          const check = await fs.promises.readFile(abs, 'utf8');
          if (check !== content)
            throw new Error('File did not read back the same');
          const updated = Date.parse(row.updatedAt ?? '');
          if (Number.isFinite(updated)) {
            // eslint-disable-next-line no-await-in-loop
            await fs.promises
              .utimes(abs, new Date(), new Date(updated))
              .catch(() => undefined);
          }
          index.pages[rel] = {
            id: row.id,
            title: row.title,
            createdAt: row.createdAt ?? at,
            updatedAt: row.updatedAt ?? at,
          };
          idsInLibrary.add(row.id);
          migrated.add(row.id);
          result.migrated += 1;
          report.push({
            at,
            rowId: row.id,
            routePath: row.routePath,
            destination: rel,
            status,
          });
        } catch (error) {
          result.errors += 1;
          report.push({
            at,
            rowId: row.id,
            routePath: row.routePath,
            status: 'error',
            message: (error as Error).message,
          });
        }
      }

      await this.writeIndex(connectionId, dir, index);
      const reportPath = this.metaFile(dir, 'migration-report.json');
      const previous = await readJson<MigrationReportEntry[]>(reportPath, []);
      await writeAtomic(
        reportPath,
        `${JSON.stringify([...(Array.isArray(previous) ? previous : []), ...report], null, 2)}\n`,
      );
      const finishedAt = nowIso();
      let { completedAt } = state;
      if (result.errors === 0) completedAt = finishedAt;
      const nextState: MigrationState = {
        version: 1,
        migratedRowIds: Array.from(migrated),
        lastRunAt: finishedAt,
        ...(completedAt && { completedAt }),
      };
      await writeAtomic(statePath, `${JSON.stringify(nextState, null, 2)}\n`);
      if (result.errors > 0) {
        throw new Error(
          `${result.errors} Analytics page(s) could not be moved to files. See ${reportPath}`,
        );
      }
      return result;
    });
  }
}

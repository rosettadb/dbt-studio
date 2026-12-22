/**
 * The Analytics pages of a connection (Plan 101a).
 *
 * Pages are Markdown files in `userData/analytics/<connection-id>/`
 * (see `analyticsFileStore.ts`). Before a connection's library is used, the
 * pages it still has in Studio's database are moved there once. If that
 * fails, the connection keeps working from the database, as before, and the
 * error is shown in the sidebar; it is tried again next time.
 */
import fs from 'fs';
import path from 'path';
import { app } from 'electron';
import {
  AnalyticsPage,
  NewAnalyticsPage,
  UpdateAnalyticsPage,
} from '../../../extensionApi/studioMain/analyticsPagesTypes';
import MainDatabaseService from '../../../extensionApi/studioMain/mainDatabaseService';
import { AnalyticsFileStore } from './analyticsFileStore';
import { notifyAnalyticsPagesChanged } from './analyticsAgentBridge';
import {
  routeToRelPath,
  type AnalyticsFolder,
  type AnalyticsStorageInfo,
} from '../shared/analyticsLibrary';

let store: AnalyticsFileStore | null = null;

/** Folder that holds every connection's library. */
export const analyticsLibraryRoot = (): string =>
  path.join(app.getPath('userData'), 'analytics');

export const getAnalyticsFileStore = (): AnalyticsFileStore => {
  if (!store) store = new AnalyticsFileStore(analyticsLibraryRoot());
  return store;
};

/** Tests use a temporary folder. */
export const setAnalyticsFileStore = (next: AnalyticsFileStore | null) => {
  store = next;
};

/** Connections whose pages could not be moved to files, with the reason. */
const migrationErrors = new Map<string, string>();

/**
 * 'files' once the connection's database rows are in its library; the
 * rows are read every time, so pages a backup restored into the database
 * are picked up too (rows already moved are skipped).
 */
async function backendFor(connectionId: string): Promise<'files' | 'database'> {
  const fileStore = getAnalyticsFileStore();
  // Throws on an id that cannot be a folder name: such a connection stays
  // in the database.
  try {
    fileStore.connectionDir(connectionId);
  } catch (error) {
    migrationErrors.set(connectionId, (error as Error).message);
    return 'database';
  }
  let rows: AnalyticsPage[] = [];
  try {
    rows = await MainDatabaseService.getAnalyticsPages(connectionId);
  } catch {
    // No table or no database: nothing to move.
  }
  try {
    await fileStore.migrate(connectionId, rows);
    migrationErrors.delete(connectionId);
    return 'files';
  } catch (error) {
    const { message } = error as Error;
    if (migrationErrors.get(connectionId) !== message) {
      // eslint-disable-next-line no-console
      console.error('[Analytics] Moving pages to files failed:', message);
    }
    migrationErrors.set(connectionId, message);
    return 'database';
  }
}

const requireFiles = async (connectionId: string) => {
  if ((await backendFor(connectionId)) !== 'files') {
    throw new Error(
      `Folders need the pages to be stored as files, which failed: ${
        migrationErrors.get(connectionId) ?? 'unknown error'
      }`,
    );
  }
};

// ─── Watching for changes made outside Studio ──────────────────────────────

const watchers = new Map<string, { close: () => void }>();
const watchTimers = new Map<string, ReturnType<typeof setTimeout>>();

/**
 * Watches a library for changes made outside Studio. A change is checked
 * path by path against what Studio's own writes left there, so an outside
 * edit is never mistaken for Studio's just because it came soon after one.
 */
function watchLibrary(connectionId: string): void {
  if (watchers.has(connectionId)) return;
  const fileStore = getAnalyticsFileStore();
  const dir = fileStore.connectionDir(connectionId);
  // Paths changed since the last check; `unknown` when the platform did not
  // say which.
  const changed = new Set<string>();
  let unknown = false;
  try {
    fs.mkdirSync(dir, { recursive: true });
    const schedule = (ms: number) => {
      const pending = watchTimers.get(connectionId);
      if (pending) clearTimeout(pending);
      // eslint-disable-next-line no-use-before-define
      watchTimers.set(connectionId, setTimeout(check, ms));
    };
    const check = async () => {
      watchTimers.delete(connectionId);
      // Let Studio's own operation finish first, then look.
      const wait = fileStore.ownWriteSettleLeft(connectionId);
      if (wait > 0) {
        schedule(wait + 50);
        return;
      }
      const paths = Array.from(changed);
      changed.clear();
      let outside = unknown;
      unknown = false;
      for (let i = 0; i < paths.length && !outside; i += 1) {
        // eslint-disable-next-line no-await-in-loop
        outside = !(await fileStore.isOwnChange(connectionId, paths[i]));
      }
      if (outside) notifyAnalyticsPagesChanged(connectionId, '');
    };
    const onChange = (_event: string, filename: string | Buffer | null) => {
      if (filename) {
        const rel = filename.toString();
        // Hidden: the index, migration state and temporary files of a write.
        if (rel.split(/[\\/]/).some((part) => part.startsWith('.'))) return;
        changed.add(path.join(dir, rel));
      } else {
        unknown = true;
      }
      schedule(300);
    };
    let watcher: fs.FSWatcher;
    try {
      watcher = fs.watch(dir, { recursive: true }, onChange);
    } catch {
      // Recursive watching is not available everywhere: the top level only.
      watcher = fs.watch(dir, onChange);
    }
    watcher.on('error', () => undefined);
    watchers.set(connectionId, watcher);
  } catch {
    // Not watching is fine: the list is read again on every change in Studio.
  }
}

/** Stops every watcher (extension deactivates, factory reset). */
export function stopWatchingLibraries(): void {
  watchers.forEach((watcher) => {
    try {
      watcher.close();
    } catch {
      // already closed
    }
  });
  watchers.clear();
  watchTimers.forEach((timer) => clearTimeout(timer));
  watchTimers.clear();
}

// ─── Service ───────────────────────────────────────────────────────────────

export class AnalyticsPagesService {
  static async list(connectionId: string): Promise<AnalyticsPage[]> {
    if ((await backendFor(connectionId)) === 'database') {
      return MainDatabaseService.getAnalyticsPages(connectionId);
    }
    watchLibrary(connectionId);
    return getAnalyticsFileStore().list(connectionId);
  }

  static async get(
    connectionId: string,
    pageId: string,
  ): Promise<AnalyticsPage> {
    if ((await backendFor(connectionId)) === 'database') {
      return MainDatabaseService.getAnalyticsPage(connectionId, pageId);
    }
    return getAnalyticsFileStore().get(connectionId, pageId);
  }

  static async create(
    connectionId: string,
    data: NewAnalyticsPage,
  ): Promise<AnalyticsPage> {
    if (!data.routePath.startsWith('/')) {
      throw new Error('routePath must start with /');
    }
    if ((await backendFor(connectionId)) === 'database') {
      return MainDatabaseService.createAnalyticsPage(connectionId, data);
    }
    // Checks the route can be a file path before anything is written.
    routeToRelPath(data.routePath);
    return getAnalyticsFileStore().create(connectionId, data);
  }

  static async update(
    connectionId: string,
    pageId: string,
    updates: UpdateAnalyticsPage,
  ): Promise<AnalyticsPage> {
    if (updates.routePath !== undefined && !updates.routePath.startsWith('/')) {
      throw new Error('routePath must start with /');
    }
    if ((await backendFor(connectionId)) === 'database') {
      return MainDatabaseService.updateAnalyticsPage(
        connectionId,
        pageId,
        updates,
      );
    }
    return getAnalyticsFileStore().update(connectionId, pageId, updates);
  }

  static async delete(connectionId: string, pageId: string): Promise<void> {
    if ((await backendFor(connectionId)) === 'database') {
      return MainDatabaseService.deleteAnalyticsPage(connectionId, pageId);
    }
    return getAnalyticsFileStore().delete(connectionId, pageId);
  }

  // ─── Folders ────────────────────────────────────────────────────────

  static async listFolders(connectionId: string): Promise<AnalyticsFolder[]> {
    if ((await backendFor(connectionId)) === 'database') return [];
    return getAnalyticsFileStore().listFolders(connectionId);
  }

  static async createFolder(
    connectionId: string,
    folderPath: string,
    title?: string,
  ): Promise<AnalyticsFolder> {
    await requireFiles(connectionId);
    return getAnalyticsFileStore().createFolder(
      connectionId,
      folderPath,
      title,
    );
  }

  static async renameFolder(
    connectionId: string,
    fromPath: string,
    toPath: string,
    title?: string,
  ): Promise<AnalyticsFolder> {
    await requireFiles(connectionId);
    return getAnalyticsFileStore().renameFolder(
      connectionId,
      fromPath,
      toPath,
      title,
    );
  }

  static async deleteFolder(
    connectionId: string,
    folderPath: string,
  ): Promise<void> {
    await requireFiles(connectionId);
    return getAnalyticsFileStore().deleteFolder(connectionId, folderPath);
  }

  static async storageInfo(
    connectionId: string,
  ): Promise<AnalyticsStorageInfo> {
    if ((await backendFor(connectionId)) === 'database') {
      return { storage: 'database', error: migrationErrors.get(connectionId) };
    }
    return {
      storage: 'files',
      path: getAnalyticsFileStore().connectionDir(connectionId),
    };
  }

  /** The connection's library folder, created if missing. */
  static async libraryPath(connectionId: string): Promise<string> {
    await requireFiles(connectionId);
    const dir = getAnalyticsFileStore().connectionDir(connectionId);
    await fs.promises.mkdir(dir, { recursive: true });
    return dir;
  }
}

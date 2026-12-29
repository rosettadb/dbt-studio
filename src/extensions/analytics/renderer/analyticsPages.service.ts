import {
  AnalyticsPage,
  NewAnalyticsPage,
  UpdateAnalyticsPage,
} from '../../../extensionApi/studio/analyticsPagesTypes';
import type {
  AnalyticsFolder,
  AnalyticsStorageInfo,
} from '../shared/analyticsLibrary';
import { ipc } from './ipc';

export class AnalyticsPagesService {
  static async list(connectionId: string): Promise<AnalyticsPage[]> {
    return ipc.invoke('analyticsPages:list', connectionId);
  }

  /**
   * Fetch a single page without loading all pages from disk.
   * Used by AI tools and any component that needs one page by ID.
   */
  static async get(
    connectionId: string,
    pageId: string,
  ): Promise<AnalyticsPage> {
    return ipc.invoke('analyticsPages:get', {
      connectionId,
      pageId,
    });
  }

  static async create(
    connectionId: string,
    data: NewAnalyticsPage,
  ): Promise<AnalyticsPage> {
    return ipc.invoke('analyticsPages:create', {
      connectionId,
      data,
    });
  }

  static async update(
    connectionId: string,
    pageId: string,
    updates: UpdateAnalyticsPage,
  ): Promise<AnalyticsPage> {
    return ipc.invoke('analyticsPages:update', {
      connectionId,
      pageId,
      updates,
    });
  }

  static async delete(connectionId: string, pageId: string): Promise<void> {
    return ipc.invoke('analyticsPages:delete', {
      connectionId,
      pageId,
    });
  }

  // ─── Folders (Plan 101a) ──────────────────────────────────────────────

  static async listFolders(connectionId: string): Promise<AnalyticsFolder[]> {
    return ipc.invoke('analyticsPages:listFolders', connectionId);
  }

  static async createFolder(
    connectionId: string,
    path: string,
    title?: string,
  ): Promise<AnalyticsFolder> {
    return ipc.invoke('analyticsPages:createFolder', {
      connectionId,
      path,
      title,
    });
  }

  static async renameFolder(
    connectionId: string,
    from: string,
    to: string,
    title?: string,
  ): Promise<AnalyticsFolder> {
    return ipc.invoke('analyticsPages:renameFolder', {
      connectionId,
      from,
      to,
      title,
    });
  }

  static async deleteFolder(connectionId: string, path: string): Promise<void> {
    return ipc.invoke('analyticsPages:deleteFolder', { connectionId, path });
  }

  static async storageInfo(
    connectionId: string,
  ): Promise<AnalyticsStorageInfo> {
    return ipc.invoke('analyticsPages:storageInfo', connectionId);
  }

  /** Opens the connection's library folder in Finder / Explorer. */
  static async revealLibrary(connectionId: string): Promise<void> {
    return ipc.invoke('analyticsPages:revealLibrary', connectionId);
  }

  /**
   * Listens for stored pages the AI agent changed from the main process
   * (a page that is not open in an editor), and for page files changed
   * outside Studio. Returns the function that stops
   * listening (FE-03: the subscription lives here, not in components).
   */
  static onChanged(
    listener: (change: { connectionId: string; pageId: string }) => void,
  ): () => void {
    return ipc.on('analyticsPages:changed', listener);
  }
}

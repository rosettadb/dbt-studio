import { shell } from 'electron';
import type { ExtensionMainApi } from '../../../extensionApi/main';
import { AnalyticsPagesService } from './analyticsPages.service';
import {
  NewAnalyticsPage,
  UpdateAnalyticsPage,
} from '../../../extensionApi/studioMain/analyticsPagesTypes';

export const registerAnalyticsPagesHandlers = (api: ExtensionMainApi) => {
  api.ipc.handle('analyticsPages:list', async (_event, connectionId: string) =>
    AnalyticsPagesService.list(connectionId),
  );

  api.ipc.handle(
    'analyticsPages:get',
    async (
      _event,
      { connectionId, pageId }: { connectionId: string; pageId: string },
    ) => AnalyticsPagesService.get(connectionId, pageId),
  );

  api.ipc.handle(
    'analyticsPages:create',
    async (
      _event,
      { connectionId, data }: { connectionId: string; data: NewAnalyticsPage },
    ) => AnalyticsPagesService.create(connectionId, data),
  );

  api.ipc.handle(
    'analyticsPages:update',
    async (
      _event,
      {
        connectionId,
        pageId,
        updates,
      }: {
        connectionId: string;
        pageId: string;
        updates: UpdateAnalyticsPage;
      },
    ) => AnalyticsPagesService.update(connectionId, pageId, updates),
  );

  api.ipc.handle(
    'analyticsPages:delete',
    async (
      _event,
      { connectionId, pageId }: { connectionId: string; pageId: string },
    ) => AnalyticsPagesService.delete(connectionId, pageId),
  );

  // Folders (sections) of the connection's library (Plan 101a)
  api.ipc.handle(
    'analyticsPages:listFolders',
    async (_event, connectionId: string) =>
      AnalyticsPagesService.listFolders(connectionId),
  );

  api.ipc.handle(
    'analyticsPages:createFolder',
    async (
      _event,
      {
        connectionId,
        path,
        title,
      }: { connectionId: string; path: string; title?: string },
    ) => AnalyticsPagesService.createFolder(connectionId, path, title),
  );

  api.ipc.handle(
    'analyticsPages:renameFolder',
    async (
      _event,
      {
        connectionId,
        from,
        to,
        title,
      }: { connectionId: string; from: string; to: string; title?: string },
    ) => AnalyticsPagesService.renameFolder(connectionId, from, to, title),
  );

  api.ipc.handle(
    'analyticsPages:deleteFolder',
    async (
      _event,
      { connectionId, path }: { connectionId: string; path: string },
    ) => AnalyticsPagesService.deleteFolder(connectionId, path),
  );

  api.ipc.handle(
    'analyticsPages:storageInfo',
    async (_event, connectionId: string) =>
      AnalyticsPagesService.storageInfo(connectionId),
  );

  api.ipc.handle(
    'analyticsPages:revealLibrary',
    async (_event, connectionId: string) => {
      const dir = await AnalyticsPagesService.libraryPath(connectionId);
      const error = await shell.openPath(dir);
      if (error) throw new Error(error);
    },
  );
};

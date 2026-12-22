import { useEffect } from 'react';
import { useQuery, useMutation, useQueryClient } from 'react-query';
import { AnalyticsPagesService } from './analyticsPages.service';
import {
  AnalyticsPage,
  NewAnalyticsPage,
  UpdateAnalyticsPage,
} from '../../../extensionApi/studio/analyticsPagesTypes';

export const ANALYTICS_PAGES_KEYS = {
  all: ['analyticsPages'] as const,
  lists: () => [...ANALYTICS_PAGES_KEYS.all, 'list'] as const,
  list: (connectionId: string) =>
    [...ANALYTICS_PAGES_KEYS.lists(), connectionId] as const,
  details: () => [...ANALYTICS_PAGES_KEYS.all, 'detail'] as const,
  detail: (connectionId: string, pageId: string) =>
    [...ANALYTICS_PAGES_KEYS.details(), connectionId, pageId] as const,
  folders: (connectionId: string) =>
    [...ANALYTICS_PAGES_KEYS.all, 'folders', connectionId] as const,
  storage: (connectionId: string) =>
    [...ANALYTICS_PAGES_KEYS.all, 'storage', connectionId] as const,
};

/** Pages, folders and storage state of a connection are read again. */
const invalidateLibrary = (
  queryClient: ReturnType<typeof useQueryClient>,
  connectionId: string,
) => {
  queryClient.invalidateQueries({
    queryKey: ANALYTICS_PAGES_KEYS.list(connectionId),
  });
  queryClient.invalidateQueries({
    queryKey: ANALYTICS_PAGES_KEYS.folders(connectionId),
  });
  queryClient.invalidateQueries({
    queryKey: ANALYTICS_PAGES_KEYS.storage(connectionId),
  });
};

export const useGetAnalyticsPages = (connectionId?: string) => {
  const queryClient = useQueryClient();

  // The AI agent writes a page that is not open straight to the store: read
  // the list again, so the page opens with what the agent wrote.
  useEffect(() => {
    if (!connectionId) return undefined;
    return AnalyticsPagesService.onChanged((change) => {
      if (change?.connectionId !== connectionId) return;
      invalidateLibrary(queryClient, connectionId);
    });
  }, [connectionId, queryClient]);

  return useQuery({
    queryKey: ANALYTICS_PAGES_KEYS.list(connectionId!),
    queryFn: () => AnalyticsPagesService.list(connectionId!),
    enabled: !!connectionId,
  });
};

export const useGetAnalyticsPage = (connectionId?: string, pageId?: string) => {
  return useQuery({
    queryKey: ANALYTICS_PAGES_KEYS.detail(connectionId!, pageId!),
    queryFn: () => AnalyticsPagesService.get(connectionId!, pageId!),
    enabled: !!connectionId && !!pageId,
  });
};

export const useCreateAnalyticsPage = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      connectionId,
      data,
    }: {
      connectionId: string;
      data: NewAnalyticsPage;
    }) => AnalyticsPagesService.create(connectionId, data),
    onSuccess: (data: AnalyticsPage, variables) => {
      queryClient.invalidateQueries({
        queryKey: ANALYTICS_PAGES_KEYS.list(variables.connectionId),
      });
    },
  });
};

export const useUpdateAnalyticsPage = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      connectionId,
      pageId,
      updates,
    }: {
      connectionId: string;
      pageId: string;
      updates: UpdateAnalyticsPage;
    }) => AnalyticsPagesService.update(connectionId, pageId, updates),
    onSuccess: (data: AnalyticsPage, variables) => {
      invalidateLibrary(queryClient, variables.connectionId);
      queryClient.invalidateQueries({
        queryKey: ANALYTICS_PAGES_KEYS.detail(
          variables.connectionId,
          variables.pageId,
        ),
      });
    },
  });
};

export const useDeleteAnalyticsPage = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      connectionId,
      pageId,
    }: {
      connectionId: string;
      pageId: string;
    }) => AnalyticsPagesService.delete(connectionId, pageId),
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({
        queryKey: ANALYTICS_PAGES_KEYS.list(variables.connectionId),
      });
    },
  });
};

// ─── Folders (Plan 101a) ──────────────────────────────────────────────────

export const useGetAnalyticsFolders = (connectionId?: string) =>
  useQuery({
    queryKey: ANALYTICS_PAGES_KEYS.folders(connectionId!),
    queryFn: () => AnalyticsPagesService.listFolders(connectionId!),
    enabled: !!connectionId,
  });

export const useAnalyticsStorageInfo = (connectionId?: string) =>
  useQuery({
    queryKey: ANALYTICS_PAGES_KEYS.storage(connectionId!),
    queryFn: () => AnalyticsPagesService.storageInfo(connectionId!),
    enabled: !!connectionId,
  });

export const useCreateAnalyticsFolder = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      connectionId,
      path,
      title,
    }: {
      connectionId: string;
      path: string;
      title?: string;
    }) => AnalyticsPagesService.createFolder(connectionId, path, title),
    onSuccess: (_data, variables) =>
      invalidateLibrary(queryClient, variables.connectionId),
  });
};

export const useRenameAnalyticsFolder = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      connectionId,
      from,
      to,
      title,
    }: {
      connectionId: string;
      from: string;
      to: string;
      title?: string;
    }) => AnalyticsPagesService.renameFolder(connectionId, from, to, title),
    onSuccess: (_data, variables) =>
      invalidateLibrary(queryClient, variables.connectionId),
  });
};

export const useDeleteAnalyticsFolder = () => {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: ({
      connectionId,
      path,
    }: {
      connectionId: string;
      path: string;
    }) => AnalyticsPagesService.deleteFolder(connectionId, path),
    onSuccess: (_data, variables) =>
      invalidateLibrary(queryClient, variables.connectionId),
  });
};

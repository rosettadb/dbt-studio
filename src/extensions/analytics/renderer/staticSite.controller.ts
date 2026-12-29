import { useQuery, useMutation, useQueryClient } from 'react-query';
import { StaticSiteService } from './staticSite.service';
import type {
  PublishedSite,
  StaticSiteBuildOptions,
  StaticSitePublishOptions,
} from '../shared/staticSite';

export const STATIC_SITE_KEYS = {
  all: ['staticSite'] as const,
  state: (connectionId: string) =>
    [...STATIC_SITE_KEYS.all, 'state', connectionId] as const,
  published: (connectionId: string) =>
    [...STATIC_SITE_KEYS.all, 'published', connectionId] as const,
};

/** Fetch the persisted last-build state for a connection */
export const useGetStaticSiteState = (connectionId?: string) => {
  return useQuery({
    queryKey: STATIC_SITE_KEYS.state(connectionId!),
    queryFn: () => StaticSiteService.getState(connectionId!),
    enabled: !!connectionId,
    // Poll occasionally so the button reappears if user builds from another window
    staleTime: 30_000,
  });
};

/** Trigger a site build */
export const useBuildStaticSite = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (opts: StaticSiteBuildOptions) => StaticSiteService.build(opts),
    onSuccess: (_, variables) => {
      // Invalidate state so the "Open Folder" button reflects the new build
      queryClient.invalidateQueries({
        queryKey: STATIC_SITE_KEYS.state(variables.connectionId),
      });
    },
  });
};

/** Pick an output folder via the native folder picker */
export const usePickSiteFolder = () => {
  return useMutation({
    mutationFn: (defaultPath: string) =>
      StaticSiteService.pickFolder(defaultPath),
  });
};

/** Delete a site build */
export const useDeleteStaticSiteBuild = () => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: ({
      connectionId,
      outputPath,
    }: {
      connectionId: string;
      outputPath: string;
    }) => StaticSiteService.deleteBuild(connectionId, outputPath),
    onSuccess: (_, variables) => {
      // Invalidate state so the sidebar resets to initial state
      queryClient.invalidateQueries({
        queryKey: STATIC_SITE_KEYS.state(variables.connectionId),
      });
    },
  });
};

/** The connection's site on Rosetta Cloud, asked again each time it is shown */
export const useGetPublishedSite = (connectionId: string, enabled: boolean) => {
  return useQuery<PublishedSite | null, Error>({
    queryKey: STATIC_SITE_KEYS.published(connectionId),
    queryFn: () => StaticSiteService.getPublished(connectionId),
    enabled: enabled && !!connectionId,
    cacheTime: 0,
    staleTime: 0,
    retry: false,
  });
};

/** Publish the last build to Rosetta Cloud */
export const usePublishStaticSite = () => {
  const queryClient = useQueryClient();

  return useMutation<PublishedSite, Error, StaticSitePublishOptions>({
    mutationFn: (opts) => StaticSiteService.publish(opts),
    onSuccess: (site, { connectionId }) => {
      queryClient.setQueryData(STATIC_SITE_KEYS.published(connectionId), site);
    },
  });
};

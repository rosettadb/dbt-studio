/**
 * Static site actions for the Analytics page menu (Plan 100).
 *
 * Build, open folder, preview, publish and delete-build are menu rows in the page header's
 * more-actions menu. The dialogs and the build progress bar live outside that menu
 * (see `dialogs` and `progress`), so they stay mounted when the menu closes.
 */
import React, { useEffect, useMemo, useState } from 'react';
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  LinearProgress,
  Typography,
} from '@mui/material';
import {
  useDeleteStaticSiteBuild,
  useGetStaticSiteState,
} from './staticSite.controller';
import { StaticSiteBuildDialog } from './StaticSiteBuildDialog';
import { StaticSitePublishDialog } from './StaticSitePublishDialog';
import { StaticSiteService } from './staticSite.service';
import type {
  StaticSiteBuildProgress,
  StaticSiteState,
} from '../shared/staticSite';

export interface StaticSiteActionsOptions {
  connectionId: string;
  connectionName?: string;
  pageCount: number;
}

export interface StaticSiteActionsApi {
  /** A build can start: no build is running and the connection has pages. */
  canBuild: boolean;
  /** A site build exists and is not being rebuilt. */
  hasBuild: boolean;
  openBuild: () => void;
  openFolder: () => void;
  openPreview: () => void;
  openPublish: () => void;
  openDelete: () => void;
  /** Build progress bar, shown only while a build runs. Render it in the header. */
  progress: React.ReactNode;
  /** Build, publish and delete dialogs. Render them outside any menu. */
  dialogs: React.ReactNode;
}

export function useStaticSiteActions({
  connectionId,
  connectionName,
  pageCount,
}: StaticSiteActionsOptions): StaticSiteActionsApi {
  const { data: siteState, refetch: refetchSiteState } =
    useGetStaticSiteState(connectionId);
  const [buildDialogOpen, setBuildDialogOpen] = useState(false);
  const [isBuilding, setIsBuilding] = useState(false);
  const [buildProgress, setBuildProgress] =
    useState<StaticSiteBuildProgress | null>(null);
  const [lastSuccessState, setLastSuccessState] =
    useState<StaticSiteState | null>(null);
  const [publishDialogOpen, setPublishDialogOpen] = useState(false);
  const [deleteSiteDialogOpen, setDeleteSiteDialogOpen] = useState(false);
  const deleteSiteMutation = useDeleteStaticSiteBuild();

  const currentSiteState = useMemo(() => {
    if (lastSuccessState?.connectionId === connectionId) {
      return lastSuccessState;
    }
    if (siteState?.connectionId === connectionId) {
      return siteState;
    }
    return null;
  }, [connectionId, lastSuccessState, siteState]);

  useEffect(() => {
    setLastSuccessState(null);
    setBuildDialogOpen(false);
    setPublishDialogOpen(false);
    setDeleteSiteDialogOpen(false);
  }, [connectionId]);

  // Streaming build progress (subscription lives in the service)
  useEffect(() => {
    if (!isBuilding) return undefined;
    return StaticSiteService.subscribeToBuildProgress((p) => {
      setBuildProgress(p);
      if (p.phase === 'done' || p.phase === 'error') {
        setIsBuilding(false);
      }
    });
  }, [isBuilding]);

  const buildPath = currentSiteState?.lastBuildPath;

  const progress =
    isBuilding && buildProgress ? (
      <Box sx={{ width: 160, display: 'flex', flexDirection: 'column' }}>
        <LinearProgress
          variant={
            buildProgress.current !== undefined && buildProgress.total
              ? 'determinate'
              : 'indeterminate'
          }
          value={
            buildProgress.current !== undefined && buildProgress.total
              ? Math.round((buildProgress.current / buildProgress.total) * 100)
              : undefined
          }
        />
        <Typography
          variant="caption"
          color="text.secondary"
          noWrap
          sx={{ fontSize: '0.7rem' }}
        >
          {buildProgress.message}
        </Typography>
      </Box>
    ) : null;

  const dialogs = (
    <>
      <StaticSiteBuildDialog
        open={buildDialogOpen}
        connectionId={connectionId}
        connectionName={connectionName || connectionId}
        pageCount={pageCount}
        existingState={currentSiteState}
        onClose={() => setBuildDialogOpen(false)}
        onBuildSuccess={(result) => {
          setBuildDialogOpen(false);
          setLastSuccessState({
            connectionId,
            lastBuildPath: result.outputPath,
            lastBuildAt: new Date().toISOString(),
            lastBuildPageCount: result.pageCount,
            lastBuildQueryCount: result.queryCount,
          });
          refetchSiteState();
        }}
      />

      {publishDialogOpen && (
        <StaticSitePublishDialog
          connectionId={connectionId}
          lastBuildAt={currentSiteState?.lastBuildAt}
          onClose={() => setPublishDialogOpen(false)}
        />
      )}

      <Dialog
        open={deleteSiteDialogOpen}
        onClose={() => setDeleteSiteDialogOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>Delete site build?</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            This will permanently delete all files at:
          </Typography>
          <Typography
            variant="caption"
            component="div"
            sx={{ fontFamily: 'monospace', wordBreak: 'break-all', mt: 1 }}
          >
            {buildPath}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button
            size="small"
            variant="outlined"
            onClick={() => setDeleteSiteDialogOpen(false)}
          >
            Cancel
          </Button>
          <Button
            size="small"
            variant="contained"
            color="error"
            disabled={deleteSiteMutation.isLoading}
            onClick={() => {
              if (!buildPath) return;
              deleteSiteMutation.mutate(
                { connectionId, outputPath: buildPath },
                {
                  onSuccess: () => {
                    setLastSuccessState(null);
                    setDeleteSiteDialogOpen(false);
                    refetchSiteState();
                  },
                },
              );
            }}
          >
            {deleteSiteMutation.isLoading ? 'Deleting...' : 'Delete build'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  );

  return {
    canBuild: !isBuilding && pageCount > 0,
    hasBuild: Boolean(buildPath) && !isBuilding,
    openBuild: () => setBuildDialogOpen(true),
    openFolder: () => {
      if (buildPath) StaticSiteService.openFolder(buildPath);
    },
    openPreview: () => {
      if (buildPath) StaticSiteService.openPreview(buildPath);
    },
    openPublish: () => setPublishDialogOpen(true),
    openDelete: () => setDeleteSiteDialogOpen(true),
    progress,
    dialogs,
  };
}

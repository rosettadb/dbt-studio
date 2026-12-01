import React, { useMemo, useState, useCallback, useEffect } from 'react';
import {
  Box,
  Typography,
  CircularProgress,
  IconButton,
  Menu,
  MenuItem,
  ListItemIcon,
  ListItemText,
  Divider,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Button,
  TextField,
  Tooltip,
  LinearProgress,
} from '@mui/material';
import { TreeItem } from '@mui/x-tree-view';
import {
  NoteAdd,
  Description,
  Edit,
  Delete,
  Dashboard as DashboardIcon,
  Language as LanguageIcon,
  FolderOpen as FolderOpenIcon,
  OpenInBrowser as OpenInBrowserIcon,
  DeleteOutline,
} from '@mui/icons-material';
import {
  useGetAnalyticsPages,
  useCreateAnalyticsPage,
  useUpdateAnalyticsPage,
  useDeleteAnalyticsPage,
} from './analyticsPages.controller';
import {
  useGetStaticSiteState,
  useDeleteStaticSiteBuild,
} from './staticSite.controller';
import { buildAnalyticsTree } from './utils/analyticsTree';
import {
  AnalyticsPageItem,
  expandableItemIds,
  pageIdFromItemId,
  pageItemId,
} from './AnalyticsPageItem';
import {
  AnalyticsTree,
  openOnKeyboardSelect,
  TreeRow,
  treeIconSx,
} from './AnalyticsTree';
import { StaticSiteBuildDialog } from './StaticSiteBuildDialog';
import { AnalyticsExamplesSection } from './bi/examples/AnalyticsExamplesSection';
import { StaticSiteService } from './staticSite.service';
import type {
  StaticSiteBuildProgress,
  StaticSiteState,
} from '../shared/staticSite';

const PAGES_ROOT = 'pages-root';

interface AnalyticsPagesTreeViewProps {
  connectionId: string;
  connectionName?: string;
  activePageId: string | null;
  onOpenPage: (pageId: string) => void;
  onDeletePage?: (pageId: string) => void;
}

type ContextMenuState = {
  mouseX: number;
  mouseY: number;
  pageId: string;
  title: string;
} | null;

export const AnalyticsPagesTreeView: React.FC<AnalyticsPagesTreeViewProps> = ({
  connectionId,
  connectionName,
  activePageId,
  onOpenPage,
  onDeletePage,
}) => {
  const { data: pages = [], isLoading } = useGetAnalyticsPages(connectionId);
  const createPageMutation = useCreateAnalyticsPage();
  const updatePageMutation = useUpdateAnalyticsPage();
  const deletePageMutation = useDeleteAnalyticsPage();

  const treeNodes = useMemo(() => buildAnalyticsTree(pages), [pages]);

  // ── Static site state ─────────────────────────────────────────────────────
  const { data: siteState, refetch: refetchSiteState } =
    useGetStaticSiteState(connectionId);
  const [buildDialogOpen, setBuildDialogOpen] = useState(false);
  const [isBuilding, setIsBuilding] = useState(false);
  const [buildProgress, setBuildProgress] =
    useState<StaticSiteBuildProgress | null>(null);
  const [lastSuccessState, setLastSuccessState] =
    useState<StaticSiteState | null>(null);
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
    setDeleteSiteDialogOpen(false);
  }, [connectionId]);

  // Subscribe to streaming progress events (FE-03 — subscription in service)
  useEffect(() => {
    if (!isBuilding) return undefined;
    return StaticSiteService.subscribeToBuildProgress((p) => {
      setBuildProgress(p);
      if (p.phase === 'done' || p.phase === 'error') {
        setIsBuilding(false);
      }
    });
  }, [isBuilding]);

  const [contextMenu, setContextMenu] = useState<ContextMenuState>(null);
  // Rows the user closed; everything else, new folders too, starts open.
  const [collapsedItems, setCollapsedItems] = useState<string[]>([]);
  const expandableItems = useMemo(
    () => [PAGES_ROOT, ...expandableItemIds(treeNodes)],
    [treeNodes],
  );
  const expandedItems = expandableItems.filter(
    (id) => !collapsedItems.includes(id),
  );

  // Dialog state: Create Page
  const [createDialogOpen, setCreateDialogOpen] = useState(false);
  const [newTitle, setNewTitle] = useState('');

  // Dialog state: Rename Page
  const [renameDialogOpen, setRenameDialogOpen] = useState(false);
  const [renamePageId, setRenamePageId] = useState('');
  const [renameTitle, setRenameTitle] = useState('');

  // Dialog state: Delete Page
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);
  const [deletePageId, setDeletePageId] = useState('');
  const [deleteTitle, setDeleteTitle] = useState('');

  // Context Menu Handlers
  const handleContextMenu = useCallback(
    (event: React.MouseEvent, pageId: string, title: string) => {
      event.preventDefault();
      event.stopPropagation();
      setContextMenu({
        mouseX: event.clientX,
        mouseY: event.clientY,
        pageId,
        title,
      });
    },
    [],
  );

  const handleCloseContextMenu = useCallback(() => {
    setContextMenu(null);
  }, []);

  const handleMenuAction = useCallback(
    (action: 'open' | 'rename' | 'delete') => {
      if (!contextMenu) return;

      switch (action) {
        case 'open':
          onOpenPage(contextMenu.pageId);
          break;
        case 'rename':
          setRenamePageId(contextMenu.pageId);
          setRenameTitle(contextMenu.title);
          setRenameDialogOpen(true);
          break;
        case 'delete':
          setDeletePageId(contextMenu.pageId);
          setDeleteTitle(contextMenu.title);
          setDeleteDialogOpen(true);
          break;
        default:
          break;
      }
      handleCloseContextMenu();
    },
    [contextMenu, onOpenPage, handleCloseContextMenu],
  );

  // Create Handlers
  const handleOpenCreateDialog = () => {
    setNewTitle('');
    setCreateDialogOpen(true);
  };

  const buildUniqueRoutePath = (title: string) => {
    const slug =
      title
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/(^-|-$)+/g, '') || 'untitled';
    const existingRoutes = new Set(pages.map((page) => page.routePath));
    let route = `/${slug}`;
    let suffix = 2;

    while (existingRoutes.has(route)) {
      route = `/${slug}-${suffix}`;
      suffix += 1;
    }

    return route;
  };

  const handleCreateSubmit = () => {
    const trimmedTitle = newTitle.trim();
    if (!trimmedTitle) return;

    const route = buildUniqueRoutePath(trimmedTitle);

    createPageMutation.mutate(
      {
        connectionId,
        data: {
          title: trimmedTitle,
          routePath: route,
          markdownContent: `---\ntitle: "${trimmedTitle.replace(/"/g, '\\"').replace(/\n/g, ' ')}"\n---\n\nStart building your analytics page here.`,
        },
      },
      {
        onSuccess: (newPage: { id: string }) => {
          setCreateDialogOpen(false);
          onOpenPage(newPage.id);
        },
      },
    );
  };

  // Rename Handlers
  const handleRenameSubmit = () => {
    if (!renameTitle.trim() || !renamePageId) return;

    const page = pages.find((p) => p.id === renamePageId);
    let newMarkdown = page?.markdownContent ?? '';

    if (newMarkdown.startsWith('---')) {
      const endOfFrontmatter = newMarkdown.indexOf('---', 3);
      if (endOfFrontmatter > 3) {
        const frontmatter = newMarkdown.substring(0, endOfFrontmatter + 3);
        const restOfDoc = newMarkdown.substring(endOfFrontmatter + 3);

        if (/\ntitle:/.test(frontmatter)) {
          const updatedFrontmatter = frontmatter.replace(
            /\ntitle:[^\n]*/,
            `\ntitle: "${renameTitle.replace(/"/g, '\\"').replace(/\n/g, ' ')}"`,
          );
          newMarkdown = updatedFrontmatter + restOfDoc;
        } else {
          const updatedFrontmatter = frontmatter.replace(
            /\n---\s*$/,
            `\ntitle: "${renameTitle.replace(/"/g, '\\"').replace(/\n/g, ' ')}"\n---`,
          );
          newMarkdown = updatedFrontmatter + restOfDoc;
        }
      }
    }

    updatePageMutation.mutate(
      {
        connectionId,
        pageId: renamePageId,
        updates: {
          title: renameTitle,
          markdownContent: newMarkdown,
        },
      },
      {
        onSuccess: () => {
          setRenameDialogOpen(false);
        },
      },
    );
  };

  // Delete Handlers
  const handleDeleteSubmit = () => {
    if (!deletePageId) return;

    deletePageMutation.mutate(
      { connectionId, pageId: deletePageId },
      {
        onSuccess: () => {
          setDeleteDialogOpen(false);
          if (onDeletePage) onDeletePage(deletePageId);
        },
      },
    );
  };

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      {/* The Pages tree, then the Examples tree, styled like the Data tree */}
      <Box sx={{ flex: 1, overflow: 'auto', p: 1 }}>
        {/* Inline build progress (shown while building) */}
        {isBuilding && buildProgress && (
          <Box
            sx={{
              px: 1,
              pb: 1,
              display: 'flex',
              flexDirection: 'column',
              gap: 0.75,
            }}
          >
            <LinearProgress
              variant={
                buildProgress.current !== undefined && buildProgress.total
                  ? 'determinate'
                  : 'indeterminate'
              }
              value={
                buildProgress.current !== undefined && buildProgress.total
                  ? Math.round(
                      (buildProgress.current / buildProgress.total) * 100,
                    )
                  : undefined
              }
            />
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ fontSize: '0.7rem', lineHeight: 1.4 }}
            >
              {buildProgress.message}
            </Typography>
          </Box>
        )}

        <AnalyticsTree
          expandedItems={expandedItems}
          onExpandedItemsChange={(_event, ids) =>
            setCollapsedItems(expandableItems.filter((id) => !ids.includes(id)))
          }
          selectedItems={activePageId ? pageItemId(activePageId) : null}
          onItemSelectionToggle={openOnKeyboardSelect((itemId) => {
            const pageId = pageIdFromItemId(itemId);
            if (pageId) onOpenPage(pageId);
          })}
        >
          <TreeItem
            itemId={PAGES_ROOT}
            label={
              <TreeRow
                icon={<DashboardIcon sx={treeIconSx} />}
                label="Pages"
                trailing={
                  // The buttons act on their own, without folding the tree
                  <Box
                    sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Tooltip title="Create Page">
                      <IconButton
                        size="small"
                        onClick={() => handleOpenCreateDialog()}
                        sx={{ p: 0.25 }}
                      >
                        <NoteAdd sx={{ fontSize: 16 }} />
                      </IconButton>
                    </Tooltip>
                    <Tooltip
                      title={
                        pages.length === 0
                          ? 'Create a page first to build the site'
                          : 'Build Static Site'
                      }
                    >
                      {/* span lets the tooltip show while the button is disabled */}
                      <span>
                        <IconButton
                          size="small"
                          aria-label="Build Static Site"
                          onClick={() => setBuildDialogOpen(true)}
                          disabled={isBuilding || pages.length === 0}
                          color={isBuilding ? 'primary' : 'default'}
                          sx={{ p: 0.25 }}
                        >
                          <LanguageIcon sx={{ fontSize: 16 }} />
                        </IconButton>
                      </span>
                    </Tooltip>
                  </Box>
                }
              />
            }
          >
            {isLoading && (
              <Box component="li" sx={{ listStyle: 'none', py: 0.5, pl: 2 }}>
                <CircularProgress size={14} />
              </Box>
            )}
            {!isLoading && treeNodes.length === 0 && (
              <Box component="li" sx={{ listStyle: 'none', py: 0.5, pl: 2 }}>
                <Typography
                  variant="caption"
                  color="text.secondary"
                  sx={{ whiteSpace: 'normal', wordBreak: 'break-word' }}
                >
                  No analytics pages yet. Click + to create your first
                  dashboard.
                </Typography>
              </Box>
            )}
            {!isLoading &&
              treeNodes.map((node: any, index: number) => (
                <AnalyticsPageItem
                  key={`${node.routePath}-${index}`}
                  node={node}
                  onOpenPage={onOpenPage}
                  onRenamePage={(id, title) => {
                    setRenamePageId(id);
                    setRenameTitle(title);
                    setRenameDialogOpen(true);
                  }}
                  onDeletePage={(id, title) => {
                    setDeletePageId(id);
                    setDeleteTitle(title);
                    setDeleteDialogOpen(true);
                  }}
                  onContextMenu={handleContextMenu}
                />
              ))}
          </TreeItem>
        </AnalyticsTree>

        <AnalyticsExamplesSection
          activePageId={activePageId}
          onOpenPage={onOpenPage}
        />
      </Box>

      {/* Context Menu */}
      <Menu
        open={contextMenu !== null}
        onClose={handleCloseContextMenu}
        anchorReference="anchorPosition"
        anchorPosition={
          contextMenu !== null
            ? { top: contextMenu.mouseY, left: contextMenu.mouseX }
            : undefined
        }
      >
        <MenuItem
          onClick={() => handleMenuAction('open')}
          sx={{ fontSize: '0.75rem', py: 0.5, px: 1 }}
        >
          <ListItemIcon sx={{ minWidth: 28 }}>
            <Description fontSize="small" />
          </ListItemIcon>
          <ListItemText
            primary="Open"
            primaryTypographyProps={{ fontSize: '0.75rem' }}
          />
        </MenuItem>
        <MenuItem
          onClick={() => handleMenuAction('rename')}
          sx={{ fontSize: '0.75rem', py: 0.5, px: 1 }}
        >
          <ListItemIcon sx={{ minWidth: 28 }}>
            <Edit fontSize="small" />
          </ListItemIcon>
          <ListItemText
            primary="Rename"
            primaryTypographyProps={{ fontSize: '0.75rem' }}
          />
        </MenuItem>
        <Divider sx={{ my: 0.25 }} />
        <MenuItem
          onClick={() => handleMenuAction('delete')}
          sx={{ color: 'error.main', fontSize: '0.75rem', py: 0.5, px: 1 }}
        >
          <ListItemIcon sx={{ minWidth: 28 }}>
            <Delete fontSize="small" sx={{ color: 'error.main' }} />
          </ListItemIcon>
          <ListItemText
            primary="Delete"
            primaryTypographyProps={{ fontSize: '0.75rem' }}
          />
        </MenuItem>
      </Menu>

      {/* Create Dialog */}
      <Dialog
        open={createDialogOpen}
        onClose={() => setCreateDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Create Page</DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            <TextField
              autoFocus
              label="Title"
              fullWidth
              value={newTitle}
              onChange={(e) => setNewTitle(e.target.value)}
              placeholder="e.g. Sales Performance"
              required
              onKeyPress={(e) => {
                if (e.key === 'Enter') handleCreateSubmit();
              }}
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setCreateDialogOpen(false)}>Cancel</Button>
          <Button
            onClick={handleCreateSubmit}
            variant="contained"
            disabled={!newTitle.trim() || createPageMutation.isLoading}
          >
            {createPageMutation.isLoading ? 'Creating...' : 'Create'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Rename Dialog */}
      <Dialog
        open={renameDialogOpen}
        onClose={() => setRenameDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Rename Page</DialogTitle>
        <DialogContent>
          <Box sx={{ pt: 1 }}>
            <TextField
              autoFocus
              label="New Title"
              fullWidth
              value={renameTitle}
              onChange={(e) => setRenameTitle(e.target.value)}
              placeholder="Enter new title"
              required
              onKeyPress={(e) => {
                if (e.key === 'Enter') handleRenameSubmit();
              }}
            />
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setRenameDialogOpen(false)}>Cancel</Button>
          <Button
            onClick={handleRenameSubmit}
            variant="contained"
            disabled={!renameTitle.trim() || updatePageMutation.isLoading}
          >
            {updatePageMutation.isLoading ? 'Renaming...' : 'Rename'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Delete Confirmation Dialog */}
      <Dialog
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
      >
        <DialogTitle>Delete Page</DialogTitle>
        <DialogContent>
          Are you sure you want to delete the analytics page &quot;{deleteTitle}
          &quot;? This action cannot be undone.
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteDialogOpen(false)}>Cancel</Button>
          <Button
            onClick={handleDeleteSubmit}
            color="error"
            variant="contained"
            disabled={deletePageMutation.isLoading}
          >
            {deletePageMutation.isLoading ? 'Deleting...' : 'Delete'}
          </Button>
        </DialogActions>
      </Dialog>

      {/* Build Site Dialog */}
      <StaticSiteBuildDialog
        open={buildDialogOpen}
        connectionId={connectionId}
        connectionName={connectionName || connectionId}
        pageCount={pages.length}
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

      {/* Open Folder / Preview actions — shown when a previous build exists */}
      {currentSiteState && !isBuilding && (
        <Box
          sx={{
            px: 1.5,
            py: 1,
            borderTop: (theme) => `1px solid ${theme.palette.divider}`,
            display: 'flex',
            gap: 0.5,
          }}
        >
          <Tooltip
            title={`Open site folder: ${currentSiteState.lastBuildPath}`}
          >
            <Button
              size="small"
              variant="text"
              startIcon={<FolderOpenIcon sx={{ fontSize: 14 }} />}
              sx={{
                fontSize: '0.7rem',
                py: 0.25,
                textTransform: 'none',
                flex: 1,
              }}
              onClick={() =>
                StaticSiteService.openFolder(currentSiteState.lastBuildPath)
              }
            >
              Open Site Folder
            </Button>
          </Tooltip>
          <Tooltip title="Preview site in browser">
            <IconButton
              size="small"
              onClick={() =>
                StaticSiteService.openPreview(currentSiteState.lastBuildPath)
              }
            >
              <OpenInBrowserIcon sx={{ fontSize: 14 }} />
            </IconButton>
          </Tooltip>
          <Tooltip title="Delete build">
            <IconButton
              size="small"
              color="error"
              onClick={() => setDeleteSiteDialogOpen(true)}
            >
              <DeleteOutline sx={{ fontSize: 14 }} />
            </IconButton>
          </Tooltip>
        </Box>
      )}

      {/* Delete Site Build Confirmation Dialog */}
      <Dialog
        open={deleteSiteDialogOpen}
        onClose={() => setDeleteSiteDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <DeleteOutline color="error" /> Delete site build?
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            This will permanently delete all files at:
          </Typography>
          <Box
            sx={{
              px: 1.5,
              py: 1,
              bgcolor: 'action.hover',
              borderRadius: 1,
              fontFamily: 'monospace',
              fontSize: '0.8rem',
              wordBreak: 'break-all',
              mb: 2,
            }}
          >
            {currentSiteState?.lastBuildPath}
          </Box>
          <Typography variant="body2" color="text.secondary">
            This cannot be undone.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDeleteSiteDialogOpen(false)}>Cancel</Button>
          <Button
            color="error"
            variant="contained"
            disabled={deleteSiteMutation.isLoading}
            onClick={() => {
              const path = currentSiteState?.lastBuildPath;
              if (path) {
                deleteSiteMutation.mutate(
                  { connectionId, outputPath: path },
                  {
                    onSuccess: () => {
                      setLastSuccessState(null);
                      setDeleteSiteDialogOpen(false);
                      refetchSiteState();
                    },
                  },
                );
              }
            }}
          >
            {deleteSiteMutation.isLoading ? 'Deleting...' : 'Delete Build'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

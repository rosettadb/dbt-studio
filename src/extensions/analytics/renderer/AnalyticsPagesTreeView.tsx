import React, { useMemo, useState, useCallback } from 'react';
import {
  Box,
  Typography,
  CircularProgress,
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
} from '@mui/material';
import { TreeItem } from '@mui/x-tree-view';
import {
  NoteAdd,
  Description,
  Edit,
  Delete,
  Dashboard as DashboardIcon,
} from '@mui/icons-material';
import {
  useGetAnalyticsPages,
  useCreateAnalyticsPage,
  useUpdateAnalyticsPage,
  useDeleteAnalyticsPage,
} from './analyticsPages.controller';
import { buildAnalyticsTree } from './utils/analyticsTree';
import {
  AnalyticsPageItem,
  expandableItemIds,
  pageItemId,
} from './AnalyticsPageItem';
import { AnalyticsTree, TreeRow, treeIconSx } from './AnalyticsTree';
import { AnalyticsExamplesSection } from './bi/examples/AnalyticsExamplesSection';

const PAGES_ROOT = 'pages-root';

interface AnalyticsPagesTreeViewProps {
  connectionId: string;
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
  activePageId,
  onOpenPage,
  onDeletePage,
}) => {
  const { data: pages = [], isLoading } = useGetAnalyticsPages(connectionId);
  const createPageMutation = useCreateAnalyticsPage();
  const updatePageMutation = useUpdateAnalyticsPage();
  const deletePageMutation = useDeleteAnalyticsPage();

  const treeNodes = useMemo(() => buildAnalyticsTree(pages), [pages]);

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
        <AnalyticsTree
          expandedItems={expandedItems}
          onExpandedItemsChange={(_event, ids) =>
            setCollapsedItems(expandableItems.filter((id) => !ids.includes(id)))
          }
          selectedItems={activePageId ? pageItemId(activePageId) : null}
        >
          <TreeItem
            itemId={PAGES_ROOT}
            label={
              <TreeRow icon={<DashboardIcon sx={treeIconSx} />} label="Pages" />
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
                  No analytics pages yet. Use Create Page below to make your
                  first dashboard.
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

      {/* Bottom action, like the other sidebars (New DataLake, New Source) */}
      <Box
        sx={{
          px: 1,
          pb: 1,
          pt: 0.75,
          flexShrink: 0,
          borderTop: 1,
          borderColor: 'divider',
        }}
      >
        <Button
          fullWidth
          variant="contained"
          size="small"
          startIcon={<NoteAdd sx={{ fontSize: 16 }} />}
          onClick={() => handleOpenCreateDialog()}
          sx={{ fontSize: '0.72rem', py: 0.75, textTransform: 'none' }}
        >
          Create Page
        </Button>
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
    </Box>
  );
};

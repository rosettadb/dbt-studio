/**
 * The Pages section of the Analytics side panel (Plan 101a): the connection
 * as the root row, its folders (sections) and pages under it, then the
 * read-only Examples. Pages and folders are created, renamed, moved (by
 * dragging or with "Move to…") and deleted here; the connection row also
 * builds and publishes the connection's site.
 */
import React, { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  IconButton,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Snackbar,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { TreeItem } from '@mui/x-tree-view';
import {
  Build as BuildIcon,
  CloudUpload,
  ContentCopy,
  CreateNewFolder,
  Delete,
  Description,
  DriveFileMove,
  Edit,
  FolderOpen,
  NoteAdd,
  MoreHoriz,
  Language,
  SnippetFolder,
  SpaceDashboardOutlined,
} from '@mui/icons-material';
import type { AnalyticsPage } from '../../../extensionApi/studio/analyticsPagesTypes';
import {
  useAnalyticsStorageInfo,
  useCreateAnalyticsFolder,
  useCreateAnalyticsPage,
  useDeleteAnalyticsFolder,
  useDeleteAnalyticsPage,
  useGetAnalyticsFolders,
  useGetAnalyticsPages,
  useRenameAnalyticsFolder,
  useUpdateAnalyticsPage,
} from './analyticsPages.controller';
import { AnalyticsPagesService } from './analyticsPages.service';
import { buildAnalyticsTree } from './utils/analyticsTree';
import {
  AnalyticsPageItem,
  expandableItemIds,
  folderItemId,
  isAnalyticsDrag,
  pageItemId,
  readDragItem,
  type AnalyticsDragItem,
} from './AnalyticsPageItem';
import { AnalyticsTree, TreeRow, treeIconSx } from './AnalyticsTree';
import { AnalyticsExamplesSection } from './bi/examples/AnalyticsExamplesSection';
import { useStaticSiteActions } from './StaticSiteActions';
import {
  folderOfRoute,
  isSameOrInside,
  joinRoute,
  routeName,
  slugifySegment,
  uniqueRoute,
} from '../shared/analyticsLibrary';

const PAGES_ROOT = 'pages-root';

interface AnalyticsPagesTreeViewProps {
  connectionId: string;
  /** Shown as the root row; "Pages" when not known. */
  connectionName?: string;
  activePageId: string | null;
  onOpenPage: (pageId: string) => void;
  onDeletePage?: (pageId: string) => void;
}

type MenuTarget =
  | { kind: 'page'; pageId: string; title: string }
  | { kind: 'folder'; path: string; title: string }
  | { kind: 'root' };

type MenuState = { mouseX: number; mouseY: number; target: MenuTarget } | null;

type DialogState =
  | { kind: 'create-page'; folder: string }
  | { kind: 'create-folder'; parent: string }
  | { kind: 'rename-page'; pageId: string; title: string }
  | { kind: 'rename-folder'; path: string; title: string }
  | { kind: 'move'; item: AnalyticsDragItem; label: string }
  | { kind: 'delete-page'; pageId: string; title: string }
  | { kind: 'delete-folder'; path: string; title: string }
  | null;

const escapeYaml = (text: string) =>
  text.replace(/"/g, '\\"').replace(/\n/g, ' ');

/** The page's Markdown with its frontmatter title set to `title`. */
export function withFrontmatterTitle(markdown: string, title: string): string {
  const line = `title: "${escapeYaml(title)}"`;
  if (markdown.startsWith('---')) {
    const end = markdown.indexOf('\n---', 3);
    if (end > 0) {
      const frontmatter = markdown.substring(0, end);
      const rest = markdown.substring(end);
      return /\ntitle:/.test(frontmatter)
        ? frontmatter.replace(/\ntitle:[^\n]*/, `\n${line}`) + rest
        : `${frontmatter}\n${line}${rest}`;
    }
  }
  return `---\n${line}\n---\n\n${markdown}`;
}

const parentOf = (folderPath: string) =>
  folderPath.split('/').slice(0, -1).join('/');

const menuItemSx = { fontSize: '0.75rem', py: 0.5, px: 1 };

const MenuRow: React.FC<{
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
  disabled?: boolean;
  danger?: boolean;
}> = ({ icon, label, onClick, disabled, danger }) => (
  <MenuItem
    onClick={onClick}
    disabled={disabled}
    sx={{ ...menuItemSx, ...(danger && { color: 'error.main' }) }}
  >
    <ListItemIcon sx={{ minWidth: 28, ...(danger && { color: 'error.main' }) }}>
      {icon}
    </ListItemIcon>
    <ListItemText
      primary={label}
      primaryTypographyProps={{ fontSize: '0.75rem' }}
    />
  </MenuItem>
);

export const AnalyticsPagesTreeView: React.FC<AnalyticsPagesTreeViewProps> = ({
  connectionId,
  connectionName,
  activePageId,
  onOpenPage,
  onDeletePage,
}) => {
  const { data: pages = [], isLoading } = useGetAnalyticsPages(connectionId);
  const { data: folders = [] } = useGetAnalyticsFolders(connectionId);
  const { data: storage } = useAnalyticsStorageInfo(connectionId);
  const createPage = useCreateAnalyticsPage();
  const updatePage = useUpdateAnalyticsPage();
  const deletePage = useDeleteAnalyticsPage();
  const createFolder = useCreateAnalyticsFolder();
  const renameFolder = useRenameAnalyticsFolder();
  const deleteFolder = useDeleteAnalyticsFolder();
  const foldersSupported = storage?.storage !== 'database';

  const treeNodes = useMemo(
    () => buildAnalyticsTree(pages, folders),
    [pages, folders],
  );
  const folderPaths = useMemo(() => folders.map((f) => f.path), [folders]);
  const pageById = useMemo(
    () => new Map(pages.map((page) => [page.id, page])),
    [pages],
  );

  const siteActions = useStaticSiteActions({
    connectionId,
    connectionName,
    pageCount: pages.length,
  });

  // New pages go into the folder of the open page, or the folder last clicked.
  const [selectedFolder, setSelectedFolder] = useState('');
  useEffect(() => {
    const page = activePageId ? pageById.get(activePageId) : undefined;
    if (page) setSelectedFolder(folderOfRoute(page.routePath));
  }, [activePageId, pageById]);
  useEffect(() => {
    if (selectedFolder && !folderPaths.includes(selectedFolder)) {
      setSelectedFolder('');
    }
  }, [folderPaths, selectedFolder]);

  const [menu, setMenu] = useState<MenuState>(null);
  const [dialog, setDialog] = useState<DialogState>(null);
  // Kept apart from `dialog`, so the dialog keeps its content while it fades out.
  const [dialogOpen, setDialogOpen] = useState(false);
  const [nameValue, setNameValue] = useState('');
  const [moveTarget, setMoveTarget] = useState('');
  const [dialogError, setDialogError] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);

  // Rows the user closed; everything else, new folders too, starts open.
  const [collapsedItems, setCollapsedItems] = useState<string[]>([]);
  const expandableItems = useMemo(
    () => [PAGES_ROOT, ...expandableItemIds(treeNodes)],
    [treeNodes],
  );
  const expandedItems = expandableItems.filter(
    (id) => !collapsedItems.includes(id),
  );

  const openDialog = (next: DialogState, initialName = '') => {
    setMenu(null);
    setDialogError(null);
    setNameValue(initialName);
    setDialog(next);
    setDialogOpen(true);
  };
  const closeDialog = () => setDialogOpen(false);
  const fail = (error: unknown) => {
    const message = error instanceof Error ? error.message : String(error);
    setDialogError(message);
    // Also outside the dialog, so it is seen even after the dialog closes.
    setToast(message);
  };

  const openMenu = useCallback(
    (
      event: React.MouseEvent | { clientX: number; clientY: number },
      target: MenuTarget,
    ) => {
      if ('preventDefault' in event) {
        event.preventDefault();
        event.stopPropagation();
      }
      setMenu({ mouseX: event.clientX, mouseY: event.clientY, target });
    },
    [],
  );

  // ─── Actions ───────────────────────────────────────────────────────────

  const routes = () => pages.map((p) => p.routePath);

  const submitCreatePage = (title: string, folder: string) => {
    const route = uniqueRoute(
      joinRoute(folder, slugifySegment(title)),
      routes(),
    );
    createPage.mutate(
      {
        connectionId,
        data: {
          title,
          routePath: route,
          markdownContent: `---\ntitle: "${escapeYaml(title)}"\n---\n\nStart building your analytics page here.`,
        },
      },
      {
        onSuccess: (page: { id: string }) => {
          closeDialog();
          onOpenPage(page.id);
        },
        onError: fail,
      },
    );
  };

  const submitCreateFolder = (name: string, parent: string) => {
    const folderPath = [parent, slugifySegment(name)].filter(Boolean).join('/');
    if (folderPaths.includes(folderPath)) {
      setDialogError('A folder with this name already exists here');
      return;
    }
    createFolder.mutate(
      { connectionId, path: folderPath, title: name },
      {
        onSuccess: () => {
          closeDialog();
          setSelectedFolder(folderPath);
          // Show it: open the connection row and every folder above it.
          const ancestors = new Set([PAGES_ROOT]);
          parent
            .split('/')
            .filter(Boolean)
            .forEach((_segment, i, all) =>
              ancestors.add(folderItemId(all.slice(0, i + 1).join('/'))),
            );
          setCollapsedItems((items) =>
            items.filter((id) => !ancestors.has(id)),
          );
        },
        onError: fail,
      },
    );
  };

  const submitRenamePage = (pageId: string, title: string) => {
    const page = pageById.get(pageId);
    updatePage.mutate(
      {
        connectionId,
        pageId,
        updates: {
          title,
          markdownContent: withFrontmatterTitle(
            page?.markdownContent ?? '',
            title,
          ),
        },
      },
      { onSuccess: closeDialog, onError: fail },
    );
  };

  const submitRenameFolder = (folderPath: string, title: string) => {
    const to = [parentOf(folderPath), slugifySegment(title)]
      .filter(Boolean)
      .join('/');
    if (to !== folderPath && folderPaths.includes(to)) {
      setDialogError('A folder with this name already exists here');
      return;
    }
    renameFolder.mutate(
      { connectionId, from: folderPath, to, title },
      {
        onSuccess: () => {
          closeDialog();
          if (isSameOrInside(selectedFolder, folderPath)) {
            setSelectedFolder(to + selectedFolder.slice(folderPath.length));
          }
        },
        onError: fail,
      },
    );
  };

  const duplicatePage = (page: AnalyticsPage) => {
    setMenu(null);
    const title = `${page.title} (copy)`;
    createPage.mutate(
      {
        connectionId,
        data: {
          title,
          routePath: uniqueRoute(
            joinRoute(
              folderOfRoute(page.routePath),
              `${routeName(page.routePath)}-copy`,
            ),
            routes(),
          ),
          markdownContent: withFrontmatterTitle(page.markdownContent, title),
        },
      },
      {
        onSuccess: (copy: { id: string }) => onOpenPage(copy.id),
        onError: (error) =>
          setToast(error instanceof Error ? error.message : String(error)),
      },
    );
  };

  /** Moves a page or a folder into `destination` ('' is the top). */
  const moveItem = (
    item: AnalyticsDragItem,
    destination: string,
    onDone?: () => void,
    onFail: (error: unknown) => void = (error) =>
      setToast(error instanceof Error ? error.message : String(error)),
  ) => {
    if (item.kind === 'page') {
      const page = pageById.get(item.pageId);
      if (!page) return;
      if (folderOfRoute(page.routePath) === destination) {
        onDone?.();
        return;
      }
      const route = uniqueRoute(
        joinRoute(destination, routeName(page.routePath)),
        routes(),
      );
      updatePage.mutate(
        { connectionId, pageId: page.id, updates: { routePath: route } },
        { onSuccess: () => onDone?.(), onError: onFail },
      );
      return;
    }
    const name = item.path.split('/').pop()!;
    const to = [destination, name].filter(Boolean).join('/');
    if (to === item.path) {
      onDone?.();
      return;
    }
    if (isSameOrInside(destination, item.path)) {
      onFail(new Error('A folder cannot be moved into itself'));
      return;
    }
    if (folderPaths.includes(to)) {
      onFail(
        new Error(
          `"${destination || 'the top'}" already has a folder named "${name}"`,
        ),
      );
      return;
    }
    const folder = folders.find((f) => f.path === item.path);
    renameFolder.mutate(
      { connectionId, from: item.path, to, title: folder?.title },
      { onSuccess: () => onDone?.(), onError: onFail },
    );
  };

  const submitDeletePage = (pageId: string) => {
    deletePage.mutate(
      { connectionId, pageId },
      {
        onSuccess: () => {
          closeDialog();
          onDeletePage?.(pageId);
        },
        onError: fail,
      },
    );
  };

  const pagesInFolder = (folderPath: string) =>
    pages.filter((page) =>
      isSameOrInside(folderOfRoute(page.routePath), folderPath),
    ).length;

  const submitDeleteFolder = (folderPath: string) => {
    deleteFolder.mutate(
      { connectionId, path: folderPath },
      {
        onSuccess: () => {
          closeDialog();
          if (isSameOrInside(selectedFolder, folderPath)) setSelectedFolder('');
        },
        onError: fail,
      },
    );
  };

  const busy =
    createPage.isLoading ||
    updatePage.isLoading ||
    deletePage.isLoading ||
    createFolder.isLoading ||
    renameFolder.isLoading ||
    deleteFolder.isLoading;

  const submitDialog = () => {
    if (!dialog || !dialogOpen || busy) return;
    const name = nameValue.trim();
    switch (dialog.kind) {
      case 'create-page':
        if (name) submitCreatePage(name, dialog.folder);
        break;
      case 'create-folder':
        if (name) submitCreateFolder(name, dialog.parent);
        break;
      case 'rename-page':
        if (name) submitRenamePage(dialog.pageId, name);
        break;
      case 'rename-folder':
        if (name) submitRenameFolder(dialog.path, name);
        break;
      case 'move':
        moveItem(dialog.item, moveTarget, closeDialog, fail);
        break;
      case 'delete-page':
        submitDeletePage(dialog.pageId);
        break;
      case 'delete-folder':
        submitDeleteFolder(dialog.path);
        break;
      default:
        break;
    }
  };

  // ─── Menus ─────────────────────────────────────────────────────────────

  const target = menu?.target;
  const menuPage =
    target?.kind === 'page' ? pageById.get(target.pageId) : undefined;
  const runFromMenu = (action: () => void) => {
    setMenu(null);
    action();
  };

  const folderLabel = (folderPath: string) =>
    folderPath
      ? folderPath
          .split('/')
          .map(
            (_segment, i, all) =>
              folders.find((f) => f.path === all.slice(0, i + 1).join('/'))
                ?.title ?? all[i],
          )
          .join(' / ')
      : 'Pages';

  const moveDestinations = (item: AnalyticsDragItem) =>
    ['', ...folderPaths].filter(
      (folderPath) =>
        item.kind === 'page' || !isSameOrInside(folderPath, item.path),
    );

  const startMove = (item: AnalyticsDragItem, label: string) => {
    const current =
      item.kind === 'page'
        ? folderOfRoute(pageById.get(item.pageId)?.routePath ?? '/')
        : parentOf(item.path);
    setMoveTarget(current);
    openDialog({ kind: 'move', item, label });
  };

  // ─── Render ────────────────────────────────────────────────────────────

  // The connection is named in the picker above the tabs, so the root is
  // just "Pages".
  const rootLabel = 'Pages';
  // The Pages row's quick actions, then everything in the ⋮ menu (also on
  // right-click).
  const rootButtonSx = { width: 20, height: 20, p: 0 };
  const rootActions = (
    <Box
      sx={{ display: 'flex', alignItems: 'center', gap: 0.5, ml: 1 }}
      data-testid="analytics-pages-actions"
    >
      <Tooltip title="New page">
        <IconButton
          size="small"
          aria-label="New page"
          sx={rootButtonSx}
          onClick={(e) => {
            e.stopPropagation();
            openDialog({ kind: 'create-page', folder: '' });
          }}
        >
          <NoteAdd sx={{ fontSize: 15 }} />
        </IconButton>
      </Tooltip>
      {foldersSupported && (
        <Tooltip title="New folder">
          <IconButton
            size="small"
            aria-label="New folder"
            sx={rootButtonSx}
            onClick={(e) => {
              e.stopPropagation();
              openDialog({ kind: 'create-folder', parent: '' });
            }}
          >
            <CreateNewFolder sx={{ fontSize: 15 }} />
          </IconButton>
        </Tooltip>
      )}
      <Tooltip
        title={
          siteActions.canBuild
            ? `Build static site (${pages.length} page${pages.length === 1 ? '' : 's'})`
            : 'Create a page first to build the site'
        }
      >
        {/* span lets the tooltip show while the button is disabled */}
        <span>
          <IconButton
            size="small"
            aria-label="Build static site"
            sx={rootButtonSx}
            disabled={!siteActions.canBuild}
            onClick={(e) => {
              e.stopPropagation();
              siteActions.openBuild();
            }}
          >
            <BuildIcon sx={{ fontSize: 15 }} />
          </IconButton>
        </span>
      </Tooltip>
      <Tooltip title="More actions">
        <IconButton
          size="small"
          aria-label="Connection actions"
          sx={rootButtonSx}
          onClick={(e) => {
            e.stopPropagation();
            const rect = e.currentTarget.getBoundingClientRect();
            openMenu(
              { clientX: rect.left, clientY: rect.bottom },
              { kind: 'root' },
            );
          }}
        >
          <MoreHoriz sx={{ fontSize: 16 }} />
        </IconButton>
      </Tooltip>
    </Box>
  );

  const [rootDropActive, setRootDropActive] = useState(false);
  const rootDropProps = foldersSupported
    ? {
        onDragOver: (event: React.DragEvent) => {
          if (!isAnalyticsDrag(event)) return;
          event.preventDefault();
          event.dataTransfer.dropEffect = 'move';
          setRootDropActive(true);
        },
        onDragLeave: () => setRootDropActive(false),
        onDrop: (event: React.DragEvent) => {
          setRootDropActive(false);
          const item = readDragItem(event);
          if (!item) return;
          event.preventDefault();
          moveItem(item, '');
        },
      }
    : {};

  const dialogTitle = (() => {
    switch (dialog?.kind) {
      case 'create-page':
        return 'New page';
      case 'create-folder':
        return 'New folder';
      case 'rename-page':
        return 'Rename page';
      case 'rename-folder':
        return 'Rename folder';
      case 'move':
        return `Move "${dialog.label}" to…`;
      case 'delete-page':
        return 'Delete page';
      case 'delete-folder':
        return 'Delete folder';
      default:
        return '';
    }
  })();

  const isNameDialog =
    dialog?.kind === 'create-page' ||
    dialog?.kind === 'create-folder' ||
    dialog?.kind === 'rename-page' ||
    dialog?.kind === 'rename-folder';

  let dialogFolder: string | null = null;
  // Only a new page asks where it goes; a new folder goes where it was asked
  // for (the connection, or the folder whose menu was used).
  if (dialog?.kind === 'create-page') dialogFolder = dialog.folder;

  const setDialogFolder = (folderPath: string) =>
    setDialog((current) => {
      if (current?.kind === 'create-page') {
        return { ...current, folder: folderPath };
      }
      if (current?.kind === 'create-folder') {
        return { ...current, parent: folderPath };
      }
      return current;
    });

  return (
    <Box sx={{ height: '100%', display: 'flex', flexDirection: 'column' }}>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', p: 1 }}>
        <AnalyticsTree
          expandedItems={expandedItems}
          onExpandedItemsChange={(_event, ids) =>
            setCollapsedItems(expandableItems.filter((id) => !ids.includes(id)))
          }
          selectedItems={
            activePageId && pageById.has(activePageId)
              ? pageItemId(activePageId)
              : null
          }
        >
          <TreeItem
            itemId={PAGES_ROOT}
            label={
              <TreeRow
                data-testid="analytics-pages-root"
                icon={<SpaceDashboardOutlined sx={treeIconSx} />}
                label={rootLabel}
                bold
                trailing={rootActions}
                onClick={() => setSelectedFolder('')}
                onContextMenu={(e) => openMenu(e, { kind: 'root' })}
                style={
                  rootDropActive
                    ? {
                        outline: '1px dashed',
                        outlineOffset: -1,
                        borderRadius: 2,
                      }
                    : undefined
                }
                // eslint-disable-next-line react/jsx-props-no-spreading
                {...rootDropProps}
              />
            }
          >
            {storage?.storage === 'database' && (
              <Box component="li" sx={{ listStyle: 'none', py: 0.5, pr: 1 }}>
                <Alert
                  severity="warning"
                  sx={{
                    py: 0,
                    px: 1,
                    fontSize: '0.7rem',
                    '& .MuiAlert-icon': { py: 0.5 },
                  }}
                >
                  Pages are still read from the database, so folders are off.
                  {storage.error ? ` ${storage.error}` : ''}
                </Alert>
              </Box>
            )}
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
              treeNodes.map((node, index) => (
                <AnalyticsPageItem
                  key={`${node.routePath}-${index}`}
                  node={node}
                  onOpenPage={onOpenPage}
                  onRenamePage={(pageId, title) =>
                    openDialog({ kind: 'rename-page', pageId, title }, title)
                  }
                  onDeletePage={(pageId, title) =>
                    openDialog({ kind: 'delete-page', pageId, title })
                  }
                  onContextMenu={(event, pageId, title) =>
                    openMenu(event, { kind: 'page', pageId, title })
                  }
                  onFolderContextMenu={(event, path, title) =>
                    openMenu(event, { kind: 'folder', path, title })
                  }
                  onSelectFolder={setSelectedFolder}
                  onNewPageInFolder={(folder) =>
                    openDialog({ kind: 'create-page', folder })
                  }
                  onDropOnFolder={
                    foldersSupported
                      ? (folder, item) => moveItem(item, folder)
                      : undefined
                  }
                />
              ))}
          </TreeItem>
        </AnalyticsTree>
      </Box>

      {/* Examples: a collapsible section above Create Page, like VS Code's views */}
      <AnalyticsExamplesSection
        activePageId={activePageId}
        onOpenPage={onOpenPage}
      />

      {siteActions.progress && (
        <Box sx={{ px: 1, pb: 0.5 }}>{siteActions.progress}</Box>
      )}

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
          onClick={() =>
            openDialog({ kind: 'create-page', folder: selectedFolder })
          }
          sx={{ fontSize: '0.72rem', py: 0.75, textTransform: 'none' }}
        >
          Create Page
        </Button>
      </Box>

      {/* Right-click and "…" menus */}
      <Menu
        open={menu !== null}
        onClose={() => setMenu(null)}
        anchorReference="anchorPosition"
        anchorPosition={
          menu ? { top: menu.mouseY, left: menu.mouseX } : undefined
        }
      >
        {target?.kind === 'page' && [
          <MenuRow
            key="open"
            icon={<Description fontSize="small" />}
            label="Open"
            onClick={() => runFromMenu(() => onOpenPage(target.pageId))}
          />,
          <MenuRow
            key="rename"
            icon={<Edit fontSize="small" />}
            label="Rename"
            onClick={() =>
              openDialog(
                {
                  kind: 'rename-page',
                  pageId: target.pageId,
                  title: target.title,
                },
                target.title,
              )
            }
          />,
          <MenuRow
            key="duplicate"
            icon={<ContentCopy fontSize="small" />}
            label="Duplicate"
            disabled={!menuPage}
            onClick={() => menuPage && duplicatePage(menuPage)}
          />,
          foldersSupported && (
            <MenuRow
              key="move"
              icon={<DriveFileMove fontSize="small" />}
              label="Move to…"
              onClick={() =>
                startMove({ kind: 'page', pageId: target.pageId }, target.title)
              }
            />
          ),
          <Divider key="divider" sx={{ my: 0.25 }} />,
          <MenuRow
            key="delete"
            icon={<Delete fontSize="small" />}
            label="Delete"
            danger
            onClick={() =>
              openDialog({
                kind: 'delete-page',
                pageId: target.pageId,
                title: target.title,
              })
            }
          />,
        ]}
        {target?.kind === 'folder' && [
          <MenuRow
            key="new-page"
            icon={<NoteAdd fontSize="small" />}
            label="New page here"
            onClick={() =>
              openDialog({ kind: 'create-page', folder: target.path })
            }
          />,
          <MenuRow
            key="new-folder"
            icon={<CreateNewFolder fontSize="small" />}
            label="New folder here"
            onClick={() =>
              openDialog({ kind: 'create-folder', parent: target.path })
            }
          />,
          <Divider key="d1" sx={{ my: 0.25 }} />,
          <MenuRow
            key="rename"
            icon={<Edit fontSize="small" />}
            label="Rename"
            onClick={() =>
              openDialog(
                {
                  kind: 'rename-folder',
                  path: target.path,
                  title: target.title,
                },
                target.title,
              )
            }
          />,
          <MenuRow
            key="move"
            icon={<DriveFileMove fontSize="small" />}
            label="Move to…"
            onClick={() =>
              startMove({ kind: 'folder', path: target.path }, target.title)
            }
          />,
          <Divider key="d2" sx={{ my: 0.25 }} />,
          <MenuRow
            key="delete"
            icon={<Delete fontSize="small" />}
            label={
              pagesInFolder(target.path) > 0
                ? 'Delete (move its pages out first)'
                : 'Delete'
            }
            danger
            disabled={pagesInFolder(target.path) > 0}
            onClick={() =>
              openDialog({
                kind: 'delete-folder',
                path: target.path,
                title: target.title,
              })
            }
          />,
        ]}
        {/* New page, New folder and Build are buttons on the Pages row. */}
        {target?.kind === 'root' && [
          <MenuRow
            key="open-site-folder"
            icon={<FolderOpen fontSize="small" />}
            label="Open site folder"
            disabled={!siteActions.hasBuild}
            onClick={() => runFromMenu(siteActions.openFolder)}
          />,
          <MenuRow
            key="preview"
            icon={<Language fontSize="small" />}
            label="Preview site in browser"
            disabled={!siteActions.hasBuild}
            onClick={() => runFromMenu(siteActions.openPreview)}
          />,
          <MenuRow
            key="publish"
            icon={<CloudUpload fontSize="small" />}
            label="Publish site"
            disabled={!siteActions.hasBuild}
            onClick={() => runFromMenu(siteActions.openPublish)}
          />,
          <MenuRow
            key="delete-build"
            icon={<Delete fontSize="small" />}
            label="Delete build"
            danger
            disabled={!siteActions.hasBuild}
            onClick={() => runFromMenu(siteActions.openDelete)}
          />,
          foldersSupported && <Divider key="d2" sx={{ my: 0.25 }} />,
          foldersSupported && (
            <MenuRow
              key="reveal"
              icon={<SnippetFolder fontSize="small" />}
              label="Open pages folder"
              onClick={() =>
                runFromMenu(() => {
                  AnalyticsPagesService.revealLibrary(connectionId).catch(
                    (error) => setToast(String(error?.message ?? error)),
                  );
                })
              }
            />
          ),
        ]}
      </Menu>

      {siteActions.dialogs}

      {/* Create, rename, move and delete */}
      <Dialog
        open={dialogOpen}
        onClose={closeDialog}
        TransitionProps={{ onExited: () => setDialog(null) }}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle sx={{ fontSize: '1rem' }}>{dialogTitle}</DialogTitle>
        <DialogContent>
          <Box sx={{ display: 'flex', flexDirection: 'column', gap: 2, pt: 1 }}>
            {isNameDialog && (
              <TextField
                autoFocus
                size="small"
                label={
                  dialog?.kind === 'create-folder' ||
                  dialog?.kind === 'rename-folder'
                    ? 'Folder name'
                    : 'Title'
                }
                placeholder={
                  dialog?.kind === 'create-folder'
                    ? 'e.g. Sales reports'
                    : 'e.g. Sales Performance'
                }
                fullWidth
                value={nameValue}
                onChange={(e) => setNameValue(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') submitDialog();
                }}
                helperText={
                  dialog?.kind === 'create-folder'
                    ? `Created in ${folderLabel(dialog.parent)}`
                    : undefined
                }
              />
            )}
            {dialogFolder !== null && foldersSupported && (
              <TextField
                select
                size="small"
                label="Folder"
                InputLabelProps={{ shrink: true }}
                value={dialogFolder}
                onChange={(e) => setDialogFolder(e.target.value)}
                SelectProps={{ native: true }}
              >
                {['', ...folderPaths].map((folderPath) => (
                  <option key={folderPath || '(top)'} value={folderPath}>
                    {folderLabel(folderPath)}
                  </option>
                ))}
              </TextField>
            )}
            {dialog?.kind === 'move' && (
              <TextField
                select
                size="small"
                label="Destination"
                InputLabelProps={{ shrink: true }}
                value={moveTarget}
                onChange={(e) => setMoveTarget(e.target.value)}
                SelectProps={{ native: true }}
              >
                {moveDestinations(dialog.item).map((folderPath) => (
                  <option key={folderPath || '(top)'} value={folderPath}>
                    {folderLabel(folderPath)}
                  </option>
                ))}
              </TextField>
            )}
            {dialog?.kind === 'delete-page' && (
              <Typography variant="body2">
                Delete the page &quot;{dialog.title}&quot;? Its Markdown file is
                deleted too. This cannot be undone.
              </Typography>
            )}
            {dialog?.kind === 'delete-folder' && (
              <Typography variant="body2">
                Delete the empty folder &quot;{dialog.title}&quot;?
              </Typography>
            )}
            {dialogError && (
              <Alert severity="error" sx={{ py: 0 }}>
                {dialogError}
              </Alert>
            )}
          </Box>
        </DialogContent>
        <DialogActions>
          <Button onClick={closeDialog}>Cancel</Button>
          <Button
            onClick={submitDialog}
            variant="contained"
            color={
              dialog?.kind === 'delete-page' || dialog?.kind === 'delete-folder'
                ? 'error'
                : 'primary'
            }
            disabled={busy || (isNameDialog && !nameValue.trim())}
          >
            {(() => {
              switch (dialog?.kind) {
                case 'create-page':
                case 'create-folder':
                  return busy ? 'Creating...' : 'Create';
                case 'rename-page':
                case 'rename-folder':
                  return busy ? 'Renaming...' : 'Rename';
                case 'move':
                  return busy ? 'Moving...' : 'Move';
                default:
                  return busy ? 'Deleting...' : 'Delete';
              }
            })()}
          </Button>
        </DialogActions>
      </Dialog>

      <Snackbar
        open={toast !== null}
        autoHideDuration={5000}
        onClose={() => setToast(null)}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
      >
        <Alert
          severity="error"
          onClose={() => setToast(null)}
          sx={{ fontSize: '0.75rem' }}
        >
          {toast}
        </Alert>
      </Snackbar>
    </Box>
  );
};

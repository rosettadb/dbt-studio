import React, { useState } from 'react';
import { Box, IconButton, Tooltip } from '@mui/material';
import { TreeItem } from '@mui/x-tree-view';
import {
  Web,
  Folder,
  FolderOpen,
  Edit,
  Delete,
  NoteAdd,
  MoreHoriz,
} from '@mui/icons-material';
import type { AnalyticsTreeNode } from '../../../extensionApi/studio/analyticsPagesTypes';
import { TreeRow, treeIconSx } from './AnalyticsTree';

/** The tree item id of a page. */
export const pageItemId = (pageId: string) => `page:${pageId}`;

/** The tree item id of a folder of the library. */
export const folderItemId = (folderPath: string) => `folder:/${folderPath}`;

const nodePath = (node: AnalyticsTreeNode, parentPath: string) =>
  `${parentPath}/${node.label}`;

/**
 * A page's id, or for a folder that is not a page, its route. Two folders can
 * share a label (`/a/reports` and `/b/reports` under pages both titled
 * "Overview"), but not a route.
 */
const nodeItemId = (node: AnalyticsTreeNode, parentPath: string) =>
  node.pageId !== null
    ? pageItemId(node.pageId)
    : `folder:${node.routePath ?? nodePath(node, parentPath)}`;

/** Enter on a focused row; not on a row inside it, nor in a text field. */
export const isEnterOnRow = (event: React.KeyboardEvent) =>
  event.key === 'Enter' && event.target === event.currentTarget;

/** The ids of every row that has rows under it, to keep them open. */
export const expandableItemIds = (
  nodes: AnalyticsTreeNode[],
  parentPath = '',
): string[] =>
  nodes.flatMap((node) =>
    node.children.length > 0
      ? [
          nodeItemId(node, parentPath),
          ...expandableItemIds(node.children, nodePath(node, parentPath)),
        ]
      : [],
  );

/** What is dragged between rows of the Pages tree. */
export type AnalyticsDragItem =
  | { kind: 'page'; pageId: string }
  | { kind: 'folder'; path: string };

export const ANALYTICS_DRAG_TYPE = 'application/x-rosetta-analytics-item';

/** Reads what a drop carries, or null for anything else (a table, a file). */
export const readDragItem = (
  event: React.DragEvent,
): AnalyticsDragItem | null => {
  try {
    const raw = event.dataTransfer.getData(ANALYTICS_DRAG_TYPE);
    return raw ? (JSON.parse(raw) as AnalyticsDragItem) : null;
  } catch {
    return null;
  }
};

/** True while something from the Pages tree is dragged over. */
export const isAnalyticsDrag = (event: React.DragEvent) =>
  Array.from(event.dataTransfer?.types ?? []).includes(ANALYTICS_DRAG_TYPE);

/** The folder path of a folder node: `/a/b` → `a/b`. */
const folderPathOf = (node: AnalyticsTreeNode) =>
  (node.routePath ?? '').replace(/^\/+/, '');

interface AnalyticsPageItemProps {
  node: AnalyticsTreeNode;
  /** Path of the folders above this row. */
  parentPath?: string;
  onOpenPage: (pageId: string) => void;
  onRenamePage: (pageId: string, currentTitle: string) => void;
  onDeletePage: (pageId: string, title: string) => void;
  onContextMenu: (
    event: React.MouseEvent,
    pageId: string,
    title: string,
  ) => void;
  /** Folders of the library (Plan 101a): right-click and the row's actions. */
  onFolderContextMenu?: (
    event: React.MouseEvent | { clientX: number; clientY: number },
    folderPath: string,
    title: string,
  ) => void;
  /** A folder row was clicked: new pages go there. */
  onSelectFolder?: (folderPath: string) => void;
  /** New page in a folder, from the folder row's button. */
  onNewPageInFolder?: (folderPath: string) => void;
  /** Something from the tree was dropped on a folder row. */
  onDropOnFolder?: (folderPath: string, item: AnalyticsDragItem) => void;
}

/**
 * One item of the Pages tree: a page, or a folder of pages. Clicking a page
 * opens it; clicking a folder opens or closes it. Pages and folders can be
 * dragged onto a folder to move them there.
 */
export const AnalyticsPageItem: React.FC<AnalyticsPageItemProps> = ({
  node,
  parentPath = '',
  onOpenPage,
  onRenamePage,
  onDeletePage,
  onContextMenu,
  onFolderContextMenu,
  onSelectFolder,
  onNewPageInFolder,
  onDropOnFolder,
}) => {
  const { pageId } = node;
  const path = nodePath(node, parentPath);
  const isFolder = pageId === null;
  // Folders of the library have a route; older trees built from routes only
  // may not, and then are only grouping rows.
  const folderPath = isFolder && node.routePath ? folderPathOf(node) : null;
  const [dropActive, setDropActive] = useState(false);

  const actionSx = { width: 20, height: 20, p: 0 };
  const pageActions = pageId !== null && (
    <Box
      className="hover-actions"
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 0.5,
        ml: 1,
        opacity: 0,
        transition: 'opacity 0.1s',
      }}
    >
      <IconButton
        size="small"
        aria-label="Rename page"
        onClick={(e) => {
          e.stopPropagation();
          onRenamePage(pageId, node.label);
        }}
        sx={actionSx}
      >
        <Edit sx={{ fontSize: 14 }} />
      </IconButton>
      <IconButton
        size="small"
        aria-label="Delete page"
        onClick={(e) => {
          e.stopPropagation();
          onDeletePage(pageId, node.label);
        }}
        sx={actionSx}
      >
        <Delete sx={{ fontSize: 14 }} />
      </IconButton>
    </Box>
  );

  const folderActions = folderPath !== null &&
    (onNewPageInFolder || onFolderContextMenu) && (
      <Box
        className="hover-actions"
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.5,
          ml: 1,
          opacity: 0,
          transition: 'opacity 0.1s',
        }}
      >
        {onNewPageInFolder && (
          <Tooltip title="New page in this folder">
            <IconButton
              size="small"
              aria-label="New page in folder"
              onClick={(e) => {
                e.stopPropagation();
                onNewPageInFolder(folderPath);
              }}
              sx={actionSx}
            >
              <NoteAdd sx={{ fontSize: 14 }} />
            </IconButton>
          </Tooltip>
        )}
        {onFolderContextMenu && (
          <IconButton
            size="small"
            aria-label="Folder actions"
            onClick={(e) => {
              e.stopPropagation();
              const rect = e.currentTarget.getBoundingClientRect();
              onFolderContextMenu(
                { clientX: rect.left, clientY: rect.bottom },
                folderPath,
                node.label,
              );
            }}
            sx={actionSx}
          >
            <MoreHoriz sx={{ fontSize: 14 }} />
          </IconButton>
        )}
      </Box>
    );

  // Drag: pages, and folders of the library.
  let dragItem: AnalyticsDragItem | null = null;
  if (pageId !== null) dragItem = { kind: 'page', pageId };
  else if (folderPath !== null) dragItem = { kind: 'folder', path: folderPath };
  // Drop: on a folder, or on a page that holds pages (its folder).
  const dropFolder =
    folderPath ??
    (node.children.length > 0 && node.routePath && node.routePath !== '/'
      ? folderPathOf(node)
      : null);

  const dragProps = onDropOnFolder
    ? {
        draggable: dragItem !== null,
        onDragStart: (event: React.DragEvent) => {
          if (!dragItem) return;
          event.stopPropagation();
          event.dataTransfer.setData(
            ANALYTICS_DRAG_TYPE,
            JSON.stringify(dragItem),
          );
          event.dataTransfer.effectAllowed = 'move';
        },
        ...(dropFolder !== null && {
          onDragOver: (event: React.DragEvent) => {
            if (!isAnalyticsDrag(event)) return;
            event.preventDefault();
            event.stopPropagation();
            event.dataTransfer.dropEffect = 'move';
            if (!dropActive) setDropActive(true);
          },
          onDragLeave: () => setDropActive(false),
          onDrop: (event: React.DragEvent) => {
            setDropActive(false);
            const item = readDragItem(event);
            if (!item) return;
            event.preventDefault();
            event.stopPropagation();
            onDropOnFolder(dropFolder, item);
          },
        }),
      }
    : {};

  let rowTestId: string | undefined;
  let rowClick: ((e: React.MouseEvent) => void) | undefined;
  let rowContextMenu: ((e: React.MouseEvent) => void) | undefined;
  if (pageId !== null) {
    rowTestId = `analytics-page-${pageId}`;
    rowClick = (e) => {
      // A page that also holds pages opens rather than folds; its chevron
      // folds it.
      e.stopPropagation();
      onOpenPage(pageId);
    };
    rowContextMenu = (e) => onContextMenu(e, pageId, node.label);
  } else if (folderPath !== null) {
    rowTestId = `analytics-folder-${folderPath}`;
    if (onSelectFolder) rowClick = () => onSelectFolder(folderPath);
    if (onFolderContextMenu) {
      rowContextMenu = (e) => {
        e.preventDefault();
        e.stopPropagation();
        onFolderContextMenu(e, folderPath, node.label);
      };
    }
  }

  const folderIcon = dropActive ? (
    <FolderOpen sx={{ ...treeIconSx, color: 'primary.main' }} />
  ) : (
    <Folder sx={treeIconSx} />
  );

  return (
    <TreeItem
      itemId={nodeItemId(node, parentPath)}
      // Enter opens a page, like a click; the tree would only select it, or
      // fold it if it holds pages. The arrow keys still fold and move.
      onKeyDown={
        pageId !== null
          ? (event: React.KeyboardEvent<HTMLLIElement>) => {
              if (!isEnterOnRow(event)) return;
              // eslint-disable-next-line no-param-reassign
              (event as { defaultMuiPrevented?: boolean }).defaultMuiPrevented =
                true;
              event.preventDefault();
              onOpenPage(pageId);
            }
          : undefined
      }
      label={
        <TreeRow
          data-testid={rowTestId}
          icon={pageId !== null ? <Web sx={treeIconSx} /> : folderIcon}
          label={node.label}
          trailing={pageId !== null ? pageActions : folderActions}
          // eslint-disable-next-line react/jsx-props-no-spreading
          {...dragProps}
          style={
            dropActive
              ? { outline: '1px dashed', outlineOffset: -1, borderRadius: 2 }
              : undefined
          }
          onClick={rowClick}
          onContextMenu={rowContextMenu}
        />
      }
    >
      {node.children.map((child, index) => (
        <AnalyticsPageItem
          key={`${child.routePath}-${index}`}
          node={child}
          parentPath={path}
          onOpenPage={onOpenPage}
          onRenamePage={onRenamePage}
          onDeletePage={onDeletePage}
          onContextMenu={onContextMenu}
          onFolderContextMenu={onFolderContextMenu}
          onSelectFolder={onSelectFolder}
          onNewPageInFolder={onNewPageInFolder}
          onDropOnFolder={onDropOnFolder}
        />
      ))}
    </TreeItem>
  );
};

import React from 'react';
import { Box, IconButton } from '@mui/material';
import { TreeItem } from '@mui/x-tree-view';
import { Web, Folder, Edit, Delete } from '@mui/icons-material';
import type { AnalyticsTreeNode } from '../../../extensionApi/studio/analyticsPagesTypes';
import { TreeRow, treeIconSx } from './AnalyticsTree';

/** The tree item id of a page. */
export const pageItemId = (pageId: string) => `page:${pageId}`;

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
}

/**
 * One item of the Pages tree: a page, or a folder of pages. Clicking a page
 * opens it; clicking a folder opens or closes it.
 */
export const AnalyticsPageItem: React.FC<AnalyticsPageItemProps> = ({
  node,
  parentPath = '',
  onOpenPage,
  onRenamePage,
  onDeletePage,
  onContextMenu,
}) => {
  const { pageId } = node;
  const path = nodePath(node, parentPath);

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
          icon={
            pageId !== null ? (
              <Web sx={treeIconSx} />
            ) : (
              <Folder sx={treeIconSx} />
            )
          }
          label={node.label}
          trailing={pageActions}
          onClick={
            pageId !== null
              ? (e) => {
                  // A page that also holds pages opens rather than folds;
                  // its chevron folds it.
                  e.stopPropagation();
                  onOpenPage(pageId);
                }
              : undefined
          }
          onContextMenu={
            pageId !== null
              ? (e) => onContextMenu(e, pageId, node.label)
              : undefined
          }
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
        />
      ))}
    </TreeItem>
  );
};

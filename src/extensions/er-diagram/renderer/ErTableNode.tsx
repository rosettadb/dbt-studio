import React, { memo, useEffect, useRef } from 'react';
import {
  Handle,
  NodeProps,
  NodeToolbar,
  Position,
  useUpdateNodeInternals,
} from 'reactflow';
import {
  Box,
  Button,
  Paper,
  Tooltip,
  Typography,
  useTheme,
} from '@mui/material';
import {
  Key,
  Link as LinkIcon,
  TableChart,
  VisibilityOff,
} from '@mui/icons-material';
import type { ErTable } from './buildErGraph';

export const ER_NODE_WIDTH = 260;
export const ER_HEADER_HEIGHT = 36;
export const ER_ROW_HEIGHT = 24;

/** The schema tree's colors: blue for tables, green for views. */
export const ER_TABLE_COLOR = '#5f89f4';
export const ER_VIEW_COLOR = '#4db6ac';

/** Handle ids for a column row: lines leave on the right, arrive on the left. */
export const erSourceHandleId = (column: string) => `${column}::source`;
export const erTargetHandleId = (column: string) => `${column}::target`;
/**
 * A second way in on the right, for a line from the same table: with both
 * ends on one side the line is a short loop instead of wrapping the box.
 */
export const erSelfTargetHandleId = (column: string) =>
  `${column}::self-target`;
/**
 * Handles on the table's header, for lines whose column row is not shown
 * (names only). They can't clash with a column's, which end in `::…`.
 */
export const ER_TABLE_SOURCE_HANDLE_ID = 'table-source';
export const ER_TABLE_TARGET_HANDLE_ID = 'table-target';
export const ER_TABLE_SELF_TARGET_HANDLE_ID = 'table-self-target';

const hiddenHandleStyle: React.CSSProperties = {
  opacity: 0,
  width: 6,
  height: 6,
  minWidth: 0,
  minHeight: 0,
  border: 'none',
};

/**
 * `isFocus` marks the table whose page the diagram is on.
 * `selfLoopColumns` are the columns that point at this same table.
 * `isSelected` is the clicked table; `isDimmed` a table not linked to it.
 * `isLinkEnd` is a table at either end of the clicked line.
 * `onHide` hides the table; the clicked table shows a button for it.
 */
export type ErTableNodeData = ErTable & {
  isFocus?: boolean;
  selfLoopColumns?: Set<string>;
  isSelected?: boolean;
  isLinkEnd?: boolean;
  isDimmed?: boolean;
  onHide?: (tableId: string) => void;
};

export const ErTableNode = memo(({ id, data }: NodeProps<ErTableNodeData>) => {
  const theme = useTheme();
  // Lines attach to each row's position. When a refresh reorders the
  // columns, or adds a self loop, without changing the box size, React Flow
  // has to measure again. React Flow measures each box when it first
  // appears, so this only runs when the rows or their handles later change.
  const updateNodeInternals = useUpdateNodeInternals();
  const handleLayout = JSON.stringify([
    data.columns.map((column) => column.name),
    Array.from(data.selfLoopColumns ?? []),
  ]);
  const measuredHandleLayout = useRef(handleLayout);
  useEffect(() => {
    if (measuredHandleLayout.current === handleLayout) return;
    measuredHandleLayout.current = handleLayout;
    updateNodeInternals(id);
  }, [id, handleLayout, updateNodeInternals]);
  // Room for two icons only in tables where a column is both a key and a
  // link, so other tables keep their column names where they were.
  const iconSpaceWidth = data.columns.some(
    (column) => column.isPrimaryKey && column.isForeignKey,
  )
    ? 30
    : 14;

  return (
    <>
      {data.onHide && (
        <NodeToolbar isVisible={!!data.isSelected} position={Position.Top}>
          <Button
            size="small"
            variant="contained"
            color="inherit"
            startIcon={<VisibilityOff fontSize="small" />}
            onClick={(event) => {
              // Or the click also reaches the table and clicks it again.
              event.stopPropagation();
              data.onHide?.(id);
            }}
            sx={{ textTransform: 'none', py: 0.25 }}
          >
            {data.isView ? 'Hide view' : 'Hide table'}
          </Button>
        </NodeToolbar>
      )}
      <Paper
        variant="outlined"
        sx={{
          width: ER_NODE_WIDTH,
          borderRadius: 1.5,
          borderColor:
            data.isFocus || data.isSelected || data.isLinkEnd
              ? 'primary.main'
              : undefined,
          borderWidth:
            data.isFocus || data.isSelected || data.isLinkEnd ? 2 : undefined,
          opacity: data.isDimmed ? 0.25 : 1,
          transition: 'opacity 150ms',
          overflow: 'hidden',
          backgroundColor: theme.palette.background.paper,
        }}
      >
        <Box
          sx={{
            position: 'relative',
            height: ER_HEADER_HEIGHT,
            px: 1.5,
            display: 'flex',
            alignItems: 'center',
            gap: 1,
            backgroundColor: theme.palette.action.hover,
            borderBottom: `1px solid ${theme.palette.divider}`,
          }}
        >
          <TableChart
            sx={{
              fontSize: 16,
              color: data.isView ? ER_VIEW_COLOR : ER_TABLE_COLOR,
            }}
          />
          <Typography
            variant="subtitle2"
            noWrap
            title={data.name}
            sx={{ fontWeight: 600, flex: 1 }}
          >
            {data.name}
          </Typography>
          <Handle
            type="target"
            id={ER_TABLE_TARGET_HANDLE_ID}
            position={Position.Left}
            isConnectable={false}
            style={hiddenHandleStyle}
          />
          {/* Out high and back in low, so a loop to itself has some height. */}
          <Handle
            type="source"
            id={ER_TABLE_SOURCE_HANDLE_ID}
            position={Position.Right}
            isConnectable={false}
            style={{ ...hiddenHandleStyle, top: '30%' }}
          />
          {data.selfLoopColumns && (
            <Handle
              type="target"
              id={ER_TABLE_SELF_TARGET_HANDLE_ID}
              position={Position.Right}
              isConnectable={false}
              style={{ ...hiddenHandleStyle, top: '70%' }}
            />
          )}
        </Box>

        {data.columns.map((column) => (
          <Box
            key={column.name}
            sx={{
              position: 'relative',
              height: ER_ROW_HEIGHT,
              px: 1.5,
              display: 'flex',
              alignItems: 'center',
              gap: 0.75,
              fontSize: 12,
            }}
          >
            <Handle
              type="target"
              id={erTargetHandleId(column.name)}
              position={Position.Left}
              isConnectable={false}
              style={hiddenHandleStyle}
            />
            <Box
              sx={{
                width: iconSpaceWidth,
                display: 'flex',
                gap: '2px',
                flexShrink: 0,
              }}
            >
              {column.isPrimaryKey && (
                <Tooltip title="Primary key">
                  <Key sx={{ fontSize: 14, color: 'warning.main' }} />
                </Tooltip>
              )}
              {column.isForeignKey && (
                <Tooltip title="Points at another table">
                  <LinkIcon sx={{ fontSize: 14, color: 'info.main' }} />
                </Tooltip>
              )}
            </Box>
            <Box
              component="span"
              title={column.name}
              sx={{
                flex: 1,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontWeight: column.isPrimaryKey ? 600 : 400,
              }}
            >
              {column.name}
            </Box>
            <Box
              component="span"
              title={column.typeName}
              sx={{
                maxWidth: 100,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                color: 'text.secondary',
                fontSize: 11,
              }}
            >
              {column.typeName}
            </Box>
            <Handle
              type="source"
              id={erSourceHandleId(column.name)}
              position={Position.Right}
              isConnectable={false}
              style={hiddenHandleStyle}
            />
            {data.selfLoopColumns?.has(column.name) && (
              <Handle
                type="target"
                id={erSelfTargetHandleId(column.name)}
                position={Position.Right}
                isConnectable={false}
                style={hiddenHandleStyle}
              />
            )}
          </Box>
        ))}
      </Paper>
    </>
  );
});

ErTableNode.displayName = 'ErTableNode';

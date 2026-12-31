import React, { memo } from 'react';
import { Handle, NodeProps, Position } from 'reactflow';
import { Box, Tooltip, Typography, alpha, useTheme } from '@mui/material';
import { keyframes } from '@mui/system';
import TableChart from '@mui/icons-material/TableChart';
import { EndpointLabel } from '../components/EndpointLabel';
import { formatRows, tableProgressText } from '../components/statusText';
import { TableStatusIcon } from '../components/TableProgressList';
import {
  fractionOf,
  HEADER_HEIGHT,
  NODE_HEIGHT,
  NODE_WIDTH,
  type TransferTableView,
} from './transferDiagramModel';

const hiddenHandle: React.CSSProperties = {
  opacity: 0,
  width: 6,
  height: 6,
  minWidth: 0,
  minHeight: 0,
  border: 'none',
};

const shimmer = keyframes`
  from { transform: translateX(-100%); }
  to { transform: translateX(100%); }
`;

export type TransferTableNodeData = {
  side: 'source' | 'target';
  table: TransferTableView;
  /** The table the user asked to see: marked until another one is asked for. */
  isFocused?: boolean;
};

/** What a target table says under its name. */
const targetCaption = (table: TransferTableView): string => {
  if (table.status === 'skipped' || table.status === 'failed') {
    return table.message ?? tableProgressText(table);
  }
  if (table.status === 'counting') return 'Waiting';
  return tableProgressText(table);
};

/** What a source table says under its name: how many rows it has, once known. */
const sourceCaption = (table: TransferTableView): string => {
  if (table.status === 'counting') return 'Counting rows…';
  return table.total === null ? '' : `${formatRows(table.total)} rows`;
};

const TableNode: React.FC<NodeProps<TransferTableNodeData>> = ({ data }) => {
  const theme = useTheme();
  const { side, table, isFocused } = data;
  const isTarget = side === 'target';
  const { paper } = theme.palette.background;
  const grey = theme.palette.divider;
  const green = theme.palette.success.main;

  // The target table fills up: its outline and its inside turn green from
  // the left, as far as the rows have come.
  const fraction = isTarget ? fractionOf(table) : 0;
  const percent = Math.round((fraction ?? 0) * 100);
  let border = `2px solid ${grey}`;
  let background: string = paper;
  if (isTarget && table.status === 'failed') {
    border = `2px solid ${theme.palette.error.main}`;
    background = `linear-gradient(${alpha(theme.palette.error.main, 0.08)}, ${alpha(theme.palette.error.main, 0.08)}), ${paper}`;
  } else if (isTarget && table.status === 'skipped') {
    border = `2px dashed ${theme.palette.warning.main}`;
  } else if (isTarget && percent > 0) {
    border = '2px solid transparent';
    background = [
      `linear-gradient(90deg, ${alpha(green, 0.16)} ${percent}%, transparent ${percent}%) padding-box`,
      `linear-gradient(${paper}, ${paper}) padding-box`,
      `linear-gradient(90deg, ${green} ${percent}%, ${grey} ${percent}%) border-box`,
    ].join(', ');
  }
  // Nothing to measure yet: the box only shows that something is going on.
  const isWorking =
    isTarget &&
    (table.status === 'counting' ||
      (table.status === 'copying' && fraction === null));
  const caption = isTarget ? targetCaption(table) : sourceCaption(table);

  return (
    <Box
      sx={{
        position: 'relative',
        width: NODE_WIDTH,
        height: NODE_HEIGHT,
        boxSizing: 'border-box',
        borderRadius: 1.5,
        border,
        background,
        overflow: 'hidden',
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        px: 1.25,
        boxShadow: isFocused
          ? `0 0 0 3px ${alpha(theme.palette.primary.main, 0.45)}`
          : 'none',
        transition: 'box-shadow 200ms',
      }}
      data-testid={`transfer-node-${side}-${table.name}`}
      data-status={table.status}
      data-fill={isTarget ? percent : undefined}
    >
      {isWorking && (
        <Box
          className="transfer-motion"
          sx={{
            position: 'absolute',
            inset: 0,
            background: `linear-gradient(90deg, transparent, ${alpha(theme.palette.text.primary, 0.08)}, transparent)`,
            animation: `${shimmer} 1.6s linear infinite`,
            pointerEvents: 'none',
          }}
        />
      )}
      <TableChart
        sx={{
          fontSize: 18,
          flexShrink: 0,
          color:
            isTarget && table.status === 'copied'
              ? 'success.main'
              : 'text.secondary',
        }}
      />
      <Box sx={{ minWidth: 0, flex: 1 }}>
        <Tooltip title={isTarget ? table.targetName : table.name}>
          <Typography variant="body2" noWrap sx={{ fontWeight: 500 }}>
            {isTarget ? table.targetName : table.name}
          </Typography>
        </Tooltip>
        <Tooltip title={isTarget && table.message ? table.message : ''}>
          <Typography
            variant="caption"
            noWrap
            sx={{ display: 'block', minHeight: 18 }}
            color={
              isTarget && table.status === 'failed' ? 'error' : 'text.secondary'
            }
          >
            {caption}
          </Typography>
        </Tooltip>
      </Box>
      {isTarget && <TableStatusIcon table={table} />}
      <Handle
        type={isTarget ? 'target' : 'source'}
        position={isTarget ? Position.Left : Position.Right}
        style={hiddenHandle}
        isConnectable={false}
      />
    </Box>
  );
};

const sameTable = (a: TransferTableView, b: TransferTableView): boolean =>
  a.name === b.name &&
  a.targetName === b.targetName &&
  a.status === b.status &&
  a.rows === b.rows &&
  a.total === b.total &&
  a.message === b.message;

/** A table of the source or of the target. Drawn again only when it changed. */
export const TransferTableNode = memo(
  TableNode,
  (before, after) =>
    before.data.side === after.data.side &&
    before.data.isFocused === after.data.isFocused &&
    sameTable(before.data.table, after.data.table),
);

export type TransferEndpointNodeData = {
  side: 'source' | 'target';
  name: string;
  type: string;
};

/** The connection a column of tables belongs to. */
export const TransferEndpointNode = memo(
  ({ data }: NodeProps<TransferEndpointNodeData>) => (
    <Box
      sx={{
        width: NODE_WIDTH,
        height: HEADER_HEIGHT,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'center',
      }}
      data-testid={`transfer-node-${data.side}-header`}
    >
      <Typography
        variant="overline"
        color="text.secondary"
        sx={{ lineHeight: 1.4 }}
      >
        {data.side === 'source' ? 'Source' : 'Target'}
      </Typography>
      <EndpointLabel name={data.name} type={data.type} />
    </Box>
  ),
);

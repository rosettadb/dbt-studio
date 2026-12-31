import React, { memo } from 'react';
import {
  BaseEdge,
  EdgeLabelRenderer,
  EdgeProps,
  getStraightPath,
} from 'reactflow';
import { Box, useTheme } from '@mui/material';
import type { TransferTableStatus } from '../../shared/transferTypes';
import { lineLabelOf, type TransferTableView } from './transferDiagramModel';

export type TransferEdgeData = { table: TransferTableView };

/**
 * The line from a source table to its target table. It says what is
 * happening to the table; while the rows are copied a dot runs along it
 * from the source to the target.
 */
export const TransferEdge = memo(
  ({
    id,
    sourceX,
    sourceY,
    targetX,
    targetY,
    data,
  }: EdgeProps<TransferEdgeData>) => {
    const theme = useTheme();
    const [path, labelX, labelY] = getStraightPath({
      sourceX,
      sourceY,
      targetX,
      targetY,
    });
    const status: TransferTableStatus = data?.table.status ?? 'pending';
    const colors: Record<TransferTableStatus, string> = {
      pending: theme.palette.text.disabled,
      counting: theme.palette.text.secondary,
      copying: theme.palette.info.main,
      copied: theme.palette.success.main,
      skipped: theme.palette.warning.main,
      failed: theme.palette.error.main,
    };
    const color = colors[status];
    const label = data ? lineLabelOf(data.table) : '';

    return (
      <>
        <BaseEdge
          id={id}
          path={path}
          style={{
            stroke: color,
            strokeWidth: status === 'copying' ? 2 : 1.5,
            strokeDasharray:
              status === 'skipped' || status === 'pending' ? '5 4' : undefined,
          }}
        />
        {status === 'copying' && (
          // The pulse: a dot with a halo that runs from the source to the target.
          <g
            className="transfer-motion"
            data-testid={`transfer-pulse-${data?.table.name}`}
          >
            <circle r={9} fill={color} opacity={0.25} />
            <circle r={4.5} fill={color} />
            <animateMotion dur="1.2s" repeatCount="indefinite" path={path} />
          </g>
        )}
        {label && (
          <EdgeLabelRenderer>
            <Box
              className="nodrag nopan"
              sx={{
                position: 'absolute',
                // Above the line, so that the line and the pulse stay in view.
                transform: `translate(-50%, -100%) translate(${labelX}px, ${labelY - 7}px)`,
                px: 0.75,
                py: 0.125,
                borderRadius: 1,
                border: 1,
                borderColor: color,
                bgcolor: 'background.paper',
                color,
                fontSize: 11,
                lineHeight: 1.5,
                whiteSpace: 'nowrap',
              }}
              data-testid={`transfer-line-${data?.table.name}`}
            >
              {label}
            </Box>
          </EdgeLabelRenderer>
        )}
      </>
    );
  },
);

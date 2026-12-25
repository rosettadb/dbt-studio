import React from 'react';
import {
  Box,
  IconButton,
  LinearProgress,
  Tooltip,
  Typography,
} from '@mui/material';
import AccountTree from '@mui/icons-material/AccountTree';
import CheckCircle from '@mui/icons-material/CheckCircle';
import ErrorOutline from '@mui/icons-material/ErrorOutline';
import HourglassEmpty from '@mui/icons-material/HourglassEmpty';
import RemoveCircleOutline from '@mui/icons-material/RemoveCircleOutline';
import Sync from '@mui/icons-material/Sync';
import type { TransferTableProgress } from '../../shared/transferTypes';
import type { TransferTableView } from '../diagram/transferDiagramModel';
import { tableProgressText } from './statusText';

/** The sign of what is happening to a table, in the list and in the diagram. */
export const TableStatusIcon: React.FC<{ table: TransferTableProgress }> = ({
  table,
}) => {
  const sx = { fontSize: 16 };
  switch (table.status) {
    case 'copied':
      return <CheckCircle color="success" sx={sx} />;
    case 'failed':
      return <ErrorOutline color="error" sx={sx} />;
    case 'skipped':
      return <RemoveCircleOutline color="warning" sx={sx} />;
    case 'copying':
    case 'counting':
      return <Sync color="info" sx={sx} />;
    default:
      return <HourglassEmpty color="disabled" sx={sx} />;
  }
};

const TableRow: React.FC<{
  table: TransferTableView;
  onShowInDiagram?: (table: TransferTableView) => void;
}> = ({ table, onShowInDiagram }) => {
  const isCounting = table.status === 'counting';
  const isCopying = table.status === 'copying';
  // Without a total there is nothing to measure against: the bar only moves.
  const fraction =
    isCopying && table.total !== null && table.total > 0
      ? Math.min(100, (table.rows / table.total) * 100)
      : null;
  return (
    <Box
      sx={{ px: 1.5, py: 0.75, borderBottom: 1, borderColor: 'divider' }}
      data-testid={`transfer-table-${table.name}`}
      data-status={table.status}
    >
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <TableStatusIcon table={table} />
        <Typography variant="body2" noWrap sx={{ flex: 1 }}>
          {table.name}
          {table.targetName !== table.name && (
            <Typography
              component="span"
              variant="caption"
              color="text.secondary"
              sx={{ ml: 1 }}
            >
              → {table.targetName}
            </Typography>
          )}
        </Typography>
        <Tooltip
          title={
            isCounting
              ? 'The rows of the source table are being counted before the copy starts, so that progress can be shown. On a large table this takes a while.'
              : ''
          }
        >
          <Typography
            variant="caption"
            color={table.status === 'failed' ? 'error' : 'text.secondary'}
            noWrap
          >
            {tableProgressText(table)}
          </Typography>
        </Tooltip>
        {onShowInDiagram && (
          <Tooltip title="Show in the diagram">
            <IconButton
              size="small"
              onClick={() => onShowInDiagram(table)}
              aria-label={`Show ${table.name} in the diagram`}
              data-testid={`transfer-table-show-${table.name}`}
            >
              <AccountTree sx={{ fontSize: 14 }} />
            </IconButton>
          </Tooltip>
        )}
      </Box>
      {(isCounting || isCopying) && (
        <LinearProgress
          sx={{ mt: 0.5, height: 3, borderRadius: 1 }}
          variant={fraction === null ? 'indeterminate' : 'determinate'}
          value={fraction ?? undefined}
        />
      )}
      {table.message && (
        <Typography
          variant="caption"
          color={table.status === 'failed' ? 'error' : 'text.secondary'}
          sx={{ display: 'block', mt: 0.5, wordBreak: 'break-word' }}
        >
          {table.message}
        </Typography>
      )}
    </Box>
  );
};

/** The tables of a run, each with what is happening to it. */
export const TableProgressList: React.FC<{
  tables: TransferTableView[];
  /** Puts a button on every row that shows the table in the diagram. */
  onShowInDiagram?: (table: TransferTableView) => void;
}> = ({ tables, onShowInDiagram }) => (
  <Box
    sx={{
      border: 1,
      borderColor: 'divider',
      borderRadius: 1,
      flex: 1,
      minHeight: 0,
      overflow: 'auto',
      '& > :last-child': { borderBottom: 0 },
    }}
    data-testid="transfer-progress-list"
  >
    {tables.map((table) => (
      <TableRow
        key={table.targetName}
        table={table}
        onShowInDiagram={onShowInDiagram}
      />
    ))}
  </Box>
);

import React from 'react';
import {
  Box,
  InputAdornment,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
} from '@mui/material';
import Search from '@mui/icons-material/Search';
import type { TransferTableStatus } from '../../shared/transferTypes';
import type { TransferTableView } from '../diagram/transferDiagramModel';
import { TableProgressList } from './TableProgressList';

type Filter = 'all' | 'waiting' | 'running' | 'copied' | 'skipped' | 'failed';

const FILTER_OF: Record<TransferTableStatus, Exclude<Filter, 'all'>> = {
  pending: 'waiting',
  counting: 'running',
  copying: 'running',
  copied: 'copied',
  skipped: 'skipped',
  failed: 'failed',
};

const FILTERS: Array<{ id: Exclude<Filter, 'all'>; label: string }> = [
  { id: 'waiting', label: 'Waiting' },
  { id: 'running', label: 'In progress' },
  { id: 'copied', label: 'Copied' },
  { id: 'skipped', label: 'Skipped' },
  { id: 'failed', label: 'Failed' },
];

/**
 * The tables of a run as a list, for those who would rather read than
 * look at the diagram: found by name, narrowed down by what happened to
 * them.
 */
export const TablesPanel: React.FC<{
  tables: TransferTableView[];
  onShowInDiagram: (table: TransferTableView) => void;
}> = ({ tables, onShowInDiagram }) => {
  const [search, setSearch] = React.useState('');
  const [picked, setPicked] = React.useState<Filter>('all');

  const counts = tables.reduce<Record<string, number>>(
    (sum, table) => ({
      ...sum,
      [FILTER_OF[table.status]]: (sum[FILTER_OF[table.status]] ?? 0) + 1,
    }),
    {},
  );
  // A filter that no table is in any more shows all of them again.
  const filter = picked !== 'all' && !counts[picked] ? 'all' : picked;
  const wanted = search.trim().toLowerCase();
  const shown = tables.filter(
    (table) =>
      (filter === 'all' || FILTER_OF[table.status] === filter) &&
      (wanted === '' ||
        table.name.toLowerCase().includes(wanted) ||
        table.targetName.toLowerCase().includes(wanted)),
  );

  return (
    <Box
      sx={{
        height: '100%',
        display: 'flex',
        flexDirection: 'column',
        gap: 1,
        minHeight: 0,
      }}
    >
      <Box
        sx={{ display: 'flex', alignItems: 'center', gap: 1, flexWrap: 'wrap' }}
      >
        <TextField
          size="small"
          placeholder="Find a table"
          value={search}
          onChange={(event) => setSearch(event.target.value)}
          sx={{ width: 240 }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <Search fontSize="small" />
              </InputAdornment>
            ),
          }}
          // eslint-disable-next-line react/jsx-no-duplicate-props
          inputProps={{ 'data-testid': 'transfer-tables-search' }}
        />
        <ToggleButtonGroup
          size="small"
          exclusive
          value={filter}
          onChange={(_, value: Filter | null) => value && setPicked(value)}
          aria-label="Which tables to show"
          sx={{
            '& .MuiToggleButton-root': {
              px: 1.25,
              py: 0.25,
              textTransform: 'none',
            },
          }}
        >
          <ToggleButton value="all" data-testid="transfer-tables-filter-all">
            All ({tables.length})
          </ToggleButton>
          {FILTERS.filter(({ id }) => counts[id]).map(({ id, label }) => (
            <ToggleButton
              key={id}
              value={id}
              data-testid={`transfer-tables-filter-${id}`}
            >
              {label} ({counts[id]})
            </ToggleButton>
          ))}
        </ToggleButtonGroup>
        <Box sx={{ flex: 1 }} />
        {shown.length !== tables.length && (
          <Typography variant="caption" color="text.secondary">
            {shown.length} of {tables.length} shown
          </Typography>
        )}
      </Box>
      {shown.length === 0 ? (
        <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
          No table matches.
        </Typography>
      ) : (
        <TableProgressList tables={shown} onShowInDiagram={onShowInDiagram} />
      )}
    </Box>
  );
};

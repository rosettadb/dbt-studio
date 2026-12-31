import React from 'react';
import {
  Box,
  Button,
  Checkbox,
  CircularProgress,
  InputAdornment,
  TextField,
  Typography,
} from '@mui/material';
import Search from '@mui/icons-material/Search';
import type { TransferTable } from '../../shared/transferTypes';

/**
 * The tables of the source connection, to pick which ones are copied.
 * `value` null means every table: also the ones that are added to the
 * source before the transfer runs.
 */
export const TablePicker: React.FC<{
  tables: TransferTable[] | undefined;
  isLoading: boolean;
  error: string | null;
  value: string[] | null;
  onChange: (tables: string[] | null) => void;
}> = ({ tables, isLoading, error, value, onChange }) => {
  const [filter, setFilter] = React.useState('');

  if (isLoading) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, py: 2 }}>
        <CircularProgress size={16} />
        <Typography variant="body2" color="text.secondary">
          Reading the tables of the source…
        </Typography>
      </Box>
    );
  }
  if (error) {
    return (
      <Typography variant="body2" color="error" sx={{ py: 1 }}>
        The tables of the source could not be read: {error}
      </Typography>
    );
  }
  if (!tables || tables.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 1 }}>
        The source connection has no tables.
      </Typography>
    );
  }

  const names = tables.map((table) => table.name);
  const picked = new Set(value ?? names);
  const shown = tables.filter((table) =>
    table.name.toLowerCase().includes(filter.trim().toLowerCase()),
  );
  const toggle = (name: string) => {
    const next = new Set(picked);
    if (next.has(name)) next.delete(name);
    else next.add(name);
    // Every table picked is "all tables", not a list of today's tables.
    onChange(
      next.size === names.length ? null : names.filter((n) => next.has(n)),
    );
  };

  return (
    <Box>
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1 }}>
        <TextField
          size="small"
          placeholder="Filter tables"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          sx={{ flex: 1, maxWidth: 320 }}
          InputProps={{
            startAdornment: (
              <InputAdornment position="start">
                <Search sx={{ fontSize: 16, color: 'text.secondary' }} />
              </InputAdornment>
            ),
            // The input itself, for tests.
            inputProps: { 'data-testid': 'transfer-table-filter' } as any,
          }}
        />
        <Typography variant="caption" color="text.secondary" sx={{ flex: 1 }}>
          {value === null
            ? `All ${names.length} tables`
            : `${picked.size} of ${names.length} tables`}
        </Typography>
        <Button
          size="small"
          onClick={() => onChange(null)}
          disabled={value === null}
        >
          All
        </Button>
        <Button
          size="small"
          onClick={() => onChange([])}
          disabled={picked.size === 0}
        >
          None
        </Button>
      </Box>
      <Box
        sx={{
          border: 1,
          borderColor: 'divider',
          borderRadius: 1,
          maxHeight: 300,
          overflow: 'auto',
        }}
        data-testid="transfer-table-list"
      >
        {shown.length === 0 && (
          <Typography variant="body2" color="text.secondary" sx={{ p: 1.5 }}>
            No table matches the filter.
          </Typography>
        )}
        {shown.map((table) => (
          <Box
            key={`${table.schema ?? ''}.${table.name}`}
            onClick={() => toggle(table.name)}
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.5,
              px: 0.5,
              cursor: 'pointer',
              '&:hover': { bgcolor: 'action.hover' },
            }}
          >
            <Checkbox
              size="small"
              checked={picked.has(table.name)}
              tabIndex={-1}
              inputProps={{ 'aria-label': `Copy table ${table.name}` }}
            />
            <Typography variant="body2" noWrap sx={{ flex: 1 }}>
              {table.name}
            </Typography>
            {table.schema && (
              <Typography variant="caption" color="text.secondary" noWrap>
                {table.schema}
              </Typography>
            )}
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ width: 90, textAlign: 'right', pr: 1 }}
            >
              {table.columns} columns
            </Typography>
          </Box>
        ))}
      </Box>
    </Box>
  );
};

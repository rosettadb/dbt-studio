import React, { useState } from 'react';
import {
  Autocomplete,
  Button,
  Checkbox,
  IconButton,
  ListItemIcon,
  Menu,
  MenuItem,
  Paper,
  ToggleButton,
  TextField,
  ToggleButtonGroup,
  Tooltip,
} from '@mui/material';
import { Image as ImageIcon, Tune, Visibility } from '@mui/icons-material';
import type { ErDetailLevel, ErViewOptions } from './erDiagramView';

type Props = {
  options: ErViewOptions;
  onOptionsChange: (options: ErViewOptions) => void;
  /** Every table of the diagram, hidden ones too, for Find table. */
  tables: Array<{ id: string; name: string }>;
  onFindTable: (tableId: string) => void;
  /** Tables the user hid one by one. */
  hiddenCount: number;
  onShowAll: () => void;
  onExport: () => Promise<void>;
};

const DETAIL_LEVELS: Array<{ value: ErDetailLevel; label: string }> = [
  { value: 'all', label: 'All columns' },
  { value: 'keys', label: 'Keys only' },
  { value: 'names', label: 'Names only' },
];

const SWITCHES: Array<{
  key: 'showGuessedLines' | 'showViews';
  label: string;
}> = [
  { key: 'showGuessedLines', label: 'Lines matched by column name' },
  { key: 'showViews', label: 'Views' },
];

// Every control in the toolbar is this tall, so they line up.
const CONTROL_HEIGHT = 32;

/** The controls over the diagram's top right corner. */
export const ErDiagramToolbar: React.FC<Props> = ({
  options,
  onOptionsChange,
  tables,
  onFindTable,
  hiddenCount,
  onShowAll,
  onExport,
}) => {
  const [isExporting, setIsExporting] = useState(false);
  const [viewMenuAnchor, setViewMenuAnchor] = useState<HTMLElement | null>(
    null,
  );

  return (
    <Paper
      variant="outlined"
      sx={{ display: 'flex', alignItems: 'center', gap: 0.5, p: 0.5 }}
      data-testid="er-diagram-toolbar"
    >
      <Autocomplete
        size="small"
        options={tables}
        getOptionLabel={(table) => table.name}
        isOptionEqualToValue={(a, b) => a.id === b.id}
        // Nothing stays picked: each pick jumps to a table, then clears.
        value={null}
        onChange={(_, table) => {
          if (table) onFindTable(table.id);
        }}
        blurOnSelect
        // Keyed by id: Postgres allows `customers` next to "Customers".
        renderOption={(props, table) => (
          // eslint-disable-next-line react/jsx-props-no-spreading
          <li {...props} key={table.id}>
            {table.name}
          </li>
        )}
        renderInput={(params) => (
          // eslint-disable-next-line react/jsx-props-no-spreading
          <TextField {...params} placeholder="Find table" />
        )}
        sx={{
          width: 200,
          '& .MuiInputBase-root': { height: CONTROL_HEIGHT, py: 0 },
        }}
        data-testid="er-diagram-find-table"
      />
      {hiddenCount > 0 && (
        // describeChild: the button's own text stays its name.
        <Tooltip title="Show all hidden tables" describeChild>
          <Button
            size="small"
            variant="outlined"
            startIcon={<Visibility fontSize="small" />}
            onClick={onShowAll}
            sx={{
              height: CONTROL_HEIGHT,
              textTransform: 'none',
              whiteSpace: 'nowrap',
            }}
          >
            Show {hiddenCount} hidden {hiddenCount === 1 ? 'table' : 'tables'}
          </Button>
        </Tooltip>
      )}
      <ToggleButtonGroup
        size="small"
        exclusive
        value={options.detailLevel}
        // Clicking the chosen level again gives null; keep it chosen.
        onChange={(_, detailLevel: ErDetailLevel | null) => {
          if (detailLevel) onOptionsChange({ ...options, detailLevel });
        }}
        aria-label="Detail level"
      >
        {DETAIL_LEVELS.map(({ value, label }) => (
          <ToggleButton
            key={value}
            value={value}
            sx={{ height: CONTROL_HEIGHT, textTransform: 'none', py: 0, px: 1 }}
          >
            {label}
          </ToggleButton>
        ))}
      </ToggleButtonGroup>
      <Tooltip title="View options">
        <IconButton
          size="small"
          aria-label="View options"
          sx={{ width: CONTROL_HEIGHT, height: CONTROL_HEIGHT }}
          onClick={(e) => setViewMenuAnchor(e.currentTarget)}
        >
          <Tune fontSize="small" />
        </IconButton>
      </Tooltip>
      <Tooltip title="Export as PNG">
        <span>
          <IconButton
            size="small"
            aria-label="Export as PNG"
            sx={{ width: CONTROL_HEIGHT, height: CONTROL_HEIGHT }}
            disabled={isExporting}
            onClick={async () => {
              setIsExporting(true);
              try {
                await onExport();
              } finally {
                setIsExporting(false);
              }
            }}
          >
            <ImageIcon fontSize="small" />
          </IconButton>
        </span>
      </Tooltip>
      <Menu
        anchorEl={viewMenuAnchor}
        open={viewMenuAnchor !== null}
        onClose={() => setViewMenuAnchor(null)}
      >
        {SWITCHES.map(({ key, label }) => (
          <MenuItem
            key={key}
            dense
            onClick={() =>
              onOptionsChange({ ...options, [key]: !options[key] })
            }
          >
            <ListItemIcon>
              <Checkbox
                size="small"
                edge="start"
                checked={options[key]}
                tabIndex={-1}
                disableRipple
              />
            </ListItemIcon>
            {label}
          </MenuItem>
        ))}
      </Menu>
    </Paper>
  );
};

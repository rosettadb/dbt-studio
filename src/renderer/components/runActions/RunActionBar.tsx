import React from 'react';
import {
  Button,
  ButtonGroup,
  CircularProgress,
  Divider,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Tooltip,
} from '@mui/material';
import {
  ArrowDropDown,
  Check,
  PlayArrow,
  Stop as StopIcon,
} from '@mui/icons-material';
import { useActiveRunAction } from './store';

const HEIGHT = 24;

const buttonSx = {
  padding: '2px 8px',
  fontSize: '0.8rem',
  minWidth: 'auto',
  fontWeight: 500,
  textTransform: 'none',
  gap: '4px',
  whiteSpace: 'nowrap',
} as const;

// One box for the play icon, the stop icon and the smaller spinner, so the
// label keeps its place when the button changes state.
const iconBoxStyle = {
  display: 'flex',
  alignItems: 'center',
  justifyContent: 'center',
  width: 16,
  height: 16,
  flexShrink: 0,
} as const;

const iconSx = { fontSize: 16 } as const;

/**
 * The Run button of the top bar. It shows whatever the screen in front
 * registered with `useRunAction` (the project's selected command, the open
 * SQL tab, the open notebook, the open pipeline) and renders nothing when
 * there is nothing to run.
 */
export const RunActionBar: React.FC = () => {
  const action = useActiveRunAction();
  const anchorRef = React.useRef<HTMLDivElement>(null);
  const [menuOpen, setMenuOpen] = React.useState(false);

  // The dropdown belongs to one action; a different one starts closed.
  const actionId = action?.id;
  React.useEffect(() => {
    setMenuOpen(false);
  }, [actionId]);

  if (!action) return null;

  const { label, isRunning, disabled, stop, options, selectedOptionId } =
    action;
  const canStop = Boolean(isRunning && stop);
  const isBusy = Boolean(isRunning && !stop);

  let icon = <PlayArrow sx={{ ...iconSx, color: 'success.main' }} />;
  if (canStop) icon = <StopIcon sx={{ ...iconSx, color: 'error.main' }} />;
  if (isBusy) icon = <CircularProgress size={12} />;
  // A disabled play icon is grey like its label, not green.
  if (!isRunning && disabled) icon = <PlayArrow sx={iconSx} />;

  let tooltip = action.tooltip ?? '';
  if (canStop) tooltip = `Stop ${label}`;

  return (
    <>
      <Tooltip title={tooltip}>
        <ButtonGroup
          ref={anchorRef}
          variant="outlined"
          size="small"
          aria-label="Run"
          data-testid="run-action-bar"
          sx={{ height: HEIGHT, minHeight: HEIGHT }}
        >
          <Button
            size="small"
            data-testid="run-action-button"
            data-running={isRunning ? 'true' : 'false'}
            onClick={canStop ? stop : action.run}
            disabled={isBusy || (!canStop && Boolean(disabled))}
            sx={buttonSx}
          >
            <span style={iconBoxStyle}>{icon}</span>
            {label}
          </Button>
          {options && options.length > 0 && (
            <Button
              size="small"
              data-testid="run-action-menu-button"
              aria-label="Select what to run"
              aria-haspopup="menu"
              aria-expanded={menuOpen ? 'true' : undefined}
              onClick={() => setMenuOpen((open) => !open)}
              disabled={Boolean(isRunning)}
              sx={{ padding: '2px 4px', minWidth: 'auto' }}
            >
              <ArrowDropDown sx={{ fontSize: '1rem' }} />
            </Button>
          )}
        </ButtonGroup>
      </Tooltip>
      {options && options.length > 0 && (
        <Menu
          anchorEl={anchorRef.current}
          open={menuOpen}
          onClose={() => setMenuOpen(false)}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
          transformOrigin={{ vertical: 'top', horizontal: 'left' }}
          slotProps={{ paper: { sx: { maxHeight: '70vh' } } }}
          MenuListProps={{ dense: true, sx: { py: 0.5 } }}
        >
          {options.flatMap((option) => {
            const selected =
              option.selectable !== false && option.id === selectedOptionId;
            const item = (
              <MenuItem
                key={option.id}
                data-testid={`run-action-option-${option.id}`}
                selected={selected}
                title={option.subTitle}
                onClick={() => {
                  setMenuOpen(false);
                  action.onSelectOption?.(option.id);
                }}
                sx={{ fontSize: '0.8rem', minHeight: 26, py: '3px' }}
              >
                <ListItemIcon
                  sx={{
                    minWidth: '24px !important',
                    '& svg': { fontSize: 16 },
                  }}
                >
                  {option.icon}
                </ListItemIcon>
                <ListItemText
                  primaryTypographyProps={{ fontSize: '0.8rem', noWrap: true }}
                >
                  {option.label}
                </ListItemText>
                {selected && (
                  <Check
                    sx={{ fontSize: 14, ml: 2, color: 'text.secondary' }}
                  />
                )}
              </MenuItem>
            );
            return option.dividerBefore
              ? [
                  <Divider key={`${option.id}-divider`} sx={{ my: 0.5 }} />,
                  item,
                ]
              : [item];
          })}
        </Menu>
      )}
    </>
  );
};

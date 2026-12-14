import React from 'react';
import { alpha, Box, IconButton, Tooltip, Typography } from '@mui/material';
import { CloseRounded } from '@mui/icons-material';
import type { ChatContext, ChatSidePanel } from './contributions';

const buttonSx = { width: 24, height: 24, padding: 0.25 } as const;

/** One button per side panel, in the header of the full-window chat. */
export const ChatSidePanelButtons: React.FC<{
  panels: ReadonlyArray<ChatSidePanel>;
  openId: string | null;
  onToggle: (id: string) => void;
}> = ({ panels, openId, onToggle }) => (
  <>
    {panels.map((panel) => (
      <Tooltip key={panel.id} title={panel.title}>
        <IconButton
          size="small"
          aria-label={panel.title}
          aria-pressed={panel.id === openId}
          color={panel.id === openId ? 'primary' : 'default'}
          onClick={() => onToggle(panel.id)}
          sx={{ ...buttonSx, '& svg': { width: 16, height: 16 } }}
        >
          <panel.icon />
        </IconButton>
      </Tooltip>
    ))}
  </>
);

const PANEL_WIDTH = 420;
const PANEL_MIN_WIDTH = 320;
const PANEL_MAX_WIDTH = 760;
const PANEL_WIDTH_KEY = 'aiWorkspace:sidePanelWidth';
const RESIZING_CLASS = 'react-split--disabled';

const clampWidth = (width: number) =>
  Math.min(PANEL_MAX_WIDTH, Math.max(PANEL_MIN_WIDTH, Math.round(width)));

const readStoredWidth = (): number => {
  try {
    const value = Number(localStorage.getItem(PANEL_WIDTH_KEY));
    return Number.isFinite(value) && value > 0
      ? clampWidth(value)
      : PANEL_WIDTH;
  } catch {
    return PANEL_WIDTH;
  }
};

/**
 * The width of the side panel, dragged on its left edge and remembered.
 * Double-clicking the edge puts it back to the default width.
 */
const usePanelWidth = () => {
  const [width, setWidth] = React.useState(readStoredWidth);
  const [isResizing, setIsResizing] = React.useState(false);
  const save = (next: number) => {
    try {
      localStorage.setItem(PANEL_WIDTH_KEY, String(next));
    } catch {
      // Still holds until the window is closed.
    }
  };
  const startResize = (event: React.PointerEvent) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    let latest = startWidth;
    setIsResizing(true);
    const { cursor, userSelect } = document.body.style;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    // A <webview> in the panel (a chart board) gets its own mouse events,
    // so the drag would stall once the cursor is over it. It lets them
    // through while <body> has the class split-pane-react puts there for
    // its own drags.
    document.body.classList.add(RESIZING_CLASS);
    const onMove = (move: PointerEvent) => {
      // The edge is on the left: dragging it left makes the panel wider.
      latest = clampWidth(startWidth - (move.clientX - startX));
      setWidth(latest);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.style.cursor = cursor;
      document.body.style.userSelect = userSelect;
      document.body.classList.remove(RESIZING_CLASS);
      setIsResizing(false);
      save(latest);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  const resetWidth = () => {
    setWidth(PANEL_WIDTH);
    save(PANEL_WIDTH);
  };
  return { width, isResizing, startResize, resetWidth };
};

const hairline = (theme: any) =>
  theme.palette.mode === 'dark'
    ? 'rgba(255, 255, 255, 0.06)'
    : 'rgba(16, 24, 40, 0.07)';

/** The open side panel, to the right of the conversation. */
export const ChatSidePanelPane: React.FC<{
  panel: ChatSidePanel;
  context: ChatContext;
  onClose: () => void;
}> = ({ panel, context, onClose }) => {
  const { width, isResizing, startResize, resetWidth } = usePanelWidth();
  return (
    <Box
      component="aside"
      aria-label={panel.title}
      sx={{
        width,
        maxWidth: '60%',
        flexShrink: 0,
        minHeight: 0,
        position: 'relative',
        display: 'flex',
        flexDirection: 'column',
        bgcolor: 'background.paper',
        borderLeft: '1px solid',
        borderColor: hairline,
      }}
    >
      <Box
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the panel"
        aria-valuemin={PANEL_MIN_WIDTH}
        aria-valuemax={PANEL_MAX_WIDTH}
        aria-valuenow={width}
        onPointerDown={startResize}
        onDoubleClick={resetWidth}
        sx={(theme) => ({
          position: 'absolute',
          top: 0,
          bottom: 0,
          left: -4,
          width: 8,
          zIndex: 3,
          cursor: 'col-resize',
          '&::after': {
            content: '""',
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 3,
            width: 2,
            borderRadius: 1,
            bgcolor: isResizing
              ? alpha(theme.palette.primary.main, 0.5)
              : 'transparent',
            transition: 'background-color 0.15s ease',
          },
          '&:hover::after': {
            bgcolor: alpha(theme.palette.primary.main, 0.35),
          },
        })}
      />
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 2,
          minHeight: 44,
          flexShrink: 0,
          borderBottom: '1px solid',
          borderColor: hairline,
        }}
      >
        <Box
          sx={(theme) => ({
            width: 24,
            height: 24,
            borderRadius: '7px',
            display: 'grid',
            placeItems: 'center',
            color: 'primary.main',
            bgcolor: alpha(theme.palette.primary.main, 0.08),
            '& svg': { width: 15, height: 15 },
          })}
        >
          <panel.icon />
        </Box>
        <Typography
          noWrap
          sx={{
            flex: 1,
            fontSize: '13.5px',
            fontWeight: 600,
            letterSpacing: '-0.01em',
          }}
        >
          {panel.title}
        </Typography>
        <Tooltip title="Close panel">
          <IconButton
            size="small"
            aria-label="Close panel"
            onClick={onClose}
            sx={{
              width: 28,
              height: 28,
              borderRadius: '8px',
              color: 'text.secondary',
            }}
          >
            <CloseRounded sx={{ fontSize: 17 }} />
          </IconButton>
        </Tooltip>
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        {/* eslint-disable-next-line react/jsx-props-no-spreading */}
        <panel.Component {...context} />
      </Box>
    </Box>
  );
};

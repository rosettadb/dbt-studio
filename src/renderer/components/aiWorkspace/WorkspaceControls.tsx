import React from 'react';
import { Box, IconButton, Tooltip } from '@mui/material';
import { CloseFullscreen, OpenInFull } from '@mui/icons-material';

interface WorkspaceControlsProps {
  /**
   * Receives the element the chat puts its header controls in (what
   * extensions add, the side panels).
   */
  onHeaderSlot: (element: HTMLElement | null) => void;
  /** False while a page other than the conversation is shown. */
  isChatShown: boolean;
  /** The workspace fills the window: the Studio sidebar is hidden. */
  isMaximized: boolean;
  onToggleMaximized: () => void;
}

/**
 * The top right corner of the AI workspace: the button that maximizes and
 * minimizes the workspace, then the controls of the chat, so the button of its
 * side panel is the last one, next to that panel. It is in the top bar, or
 * at the top of the side panel while that is open. The way back to the
 * screens is the Studio sidebar, which is next to the minimized workspace.
 */
export const WorkspaceControls: React.FC<WorkspaceControlsProps> = ({
  onHeaderSlot,
  isChatShown,
  isMaximized,
  onToggleMaximized,
}) => {
  const title = isMaximized
    ? 'Minimize the AI workbench'
    : 'Maximize the AI workbench';
  return (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        ml: 'auto',
        flexShrink: 0,
      }}
    >
      <Tooltip title={title}>
        <IconButton
          size="small"
          aria-label={title}
          onClick={onToggleMaximized}
          sx={{ width: 24, height: 24, padding: 0.25 }}
        >
          {isMaximized ? (
            <CloseFullscreen sx={{ fontSize: '0.875rem' }} />
          ) : (
            <OpenInFull sx={{ fontSize: '0.875rem' }} />
          )}
        </IconButton>
      </Tooltip>
      <Box
        ref={onHeaderSlot}
        sx={{
          display: isChatShown ? 'flex' : 'none',
          alignItems: 'center',
          gap: 0.5,
        }}
      />
    </Box>
  );
};

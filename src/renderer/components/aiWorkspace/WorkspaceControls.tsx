import React from 'react';
import { Box } from '@mui/material';

interface WorkspaceControlsProps {
  /**
   * Receives the element the chat puts its header controls in (what
   * extensions add, the side panels, more options).
   */
  onHeaderSlot: (element: HTMLElement | null) => void;
  /** False while a page other than the conversation is shown. */
  isChatShown: boolean;
}

/**
 * The top right corner of the AI workspace: the controls of the chat. It is
 * in the top bar, or at the top of the side panel while that is open. The
 * way back to the screens is the sidebar next to the workspace.
 */
export const WorkspaceControls: React.FC<WorkspaceControlsProps> = ({
  onHeaderSlot,
  isChatShown,
}) => (
  <Box
    sx={{
      display: 'flex',
      alignItems: 'center',
      gap: 1,
      ml: 'auto',
      flexShrink: 0,
    }}
  >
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

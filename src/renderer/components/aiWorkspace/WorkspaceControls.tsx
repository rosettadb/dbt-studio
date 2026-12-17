import React from 'react';
import { Box, Button } from '@mui/material';
import { rosettaIcon } from '../../../../assets';

interface WorkspaceControlsProps {
  /**
   * Receives the element the chat puts its header controls in (what
   * extensions add, the side panels, more options).
   */
  onHeaderSlot: (element: HTMLElement | null) => void;
  /** False while a page other than the conversation is shown. */
  isChatShown: boolean;
  onOpenIde: () => void;
}

/**
 * The top right corner of the AI workspace: the controls of the chat and the
 * way back to the IDE. It is in the top bar, or at the top of the side panel
 * while that is open.
 */
export const WorkspaceControls: React.FC<WorkspaceControlsProps> = ({
  onHeaderSlot,
  isChatShown,
  onOpenIde,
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
    <Button
      size="small"
      onClick={onOpenIde}
      startIcon={
        <img src={rosettaIcon} alt="" style={{ width: 16, height: 16 }} />
      }
      sx={(theme) => {
        const isDark = theme.palette.mode === 'dark';
        return {
          height: 26,
          fontSize: '0.75rem',
          fontWeight: 600,
          textTransform: 'none',
          padding: '2px 11px',
          borderRadius: 999,
          whiteSpace: 'nowrap',
          // The opposite of the theme, so that the way back is easy to find.
          color: isDark ? '#1e1e1e' : '#ffffff',
          bgcolor: isDark ? '#e8e8e8' : '#2b2b2b',
          '& .MuiButton-startIcon': { ml: 0, mr: 0.75 },
          '&:hover': { bgcolor: isDark ? '#ffffff' : '#444444' },
        };
      }}
    >
      Open IDE
    </Button>
  </Box>
);

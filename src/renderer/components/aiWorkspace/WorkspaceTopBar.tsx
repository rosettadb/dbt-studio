import React from 'react';
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import { ViewSidebarOutlined } from '@mui/icons-material';
import { rosettaIcon } from '../../../../assets';
import { StyledToolbar } from '../menu/styles';

interface WorkspaceTopBarProps {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  /**
   * What the main area shows, after the name of the workspace: the project
   * and the name of the conversation, or the name of a page.
   */
  trail: ReadonlyArray<string>;
  /**
   * Receives the element the chat puts its header controls in (voice mode,
   * the side panels, more options).
   */
  onHeaderSlot: (element: HTMLElement | null) => void;
  /** False while a page other than the conversation is shown. */
  isChatShown: boolean;
  onOpenIde: () => void;
}

/**
 * The one bar of the AI workspace, as tall as the top menu of the IDE: the
 * workspace's name, what is shown, the controls of the chat, and the way
 * back to the IDE.
 */
export const WorkspaceTopBar: React.FC<WorkspaceTopBarProps> = ({
  isSidebarOpen,
  onToggleSidebar,
  trail,
  onHeaderSlot,
  isChatShown,
  onOpenIde,
}) => (
  <StyledToolbar variant="dense" sx={{ gap: 1.5 }}>
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        minWidth: 0,
        flex: 1,
      }}
    >
      <Tooltip title={isSidebarOpen ? 'Hide the sidebar' : 'Show the sidebar'}>
        <IconButton
          size="small"
          aria-label={isSidebarOpen ? 'Hide the sidebar' : 'Show the sidebar'}
          aria-pressed={isSidebarOpen}
          onClick={onToggleSidebar}
          sx={{ width: 26, height: 26, p: 0, borderRadius: 1.5 }}
        >
          {/* The icon has its panel on the right; ours is on the left. */}
          <ViewSidebarOutlined sx={{ fontSize: 17, transform: 'scaleX(-1)' }} />
        </IconButton>
      </Tooltip>
      <img
        src={rosettaIcon}
        alt=""
        style={{ width: 20, height: 20, flexShrink: 0 }}
      />
      <Typography
        component="h1"
        variant="body2"
        fontWeight={600}
        noWrap
        sx={{ flexShrink: 0 }}
      >
        Rosetta AI Workspace
      </Typography>
      {trail.length > 0 && (
        <Typography
          variant="body2"
          color="text.secondary"
          noWrap
          title={trail.join(' / ')}
          sx={{ minWidth: 0, fontSize: 12.5, ml: 0.5 }}
        >
          {trail.map((part, index) => (
            // eslint-disable-next-line react/no-array-index-key
            <React.Fragment key={index}>
              {index > 0 && (
                <Box component="span" sx={{ mx: 0.75, opacity: 0.6 }}>
                  /
                </Box>
              )}
              <Box
                component="span"
                sx={
                  index === trail.length - 1
                    ? { color: 'text.primary' }
                    : undefined
                }
              >
                {part}
              </Box>
            </React.Fragment>
          ))}
        </Typography>
      )}
    </Box>

    <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, flexShrink: 0 }}>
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
        variant="outlined"
        onClick={onOpenIde}
        sx={{
          height: 24,
          fontSize: '0.7rem',
          textTransform: 'none',
          padding: '2px 10px',
          borderRadius: 3,
          whiteSpace: 'nowrap',
        }}
      >
        Open IDE
      </Button>
    </Box>
  </StyledToolbar>
);

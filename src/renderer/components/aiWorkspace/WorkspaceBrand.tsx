import React from 'react';
import { IconButton, Tooltip, Typography } from '@mui/material';
import { CollapseLeftIcon, ExpandRightIcon } from '../sidebar/collapse-icons';

interface WorkspaceBrandProps {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
}

/**
 * The name of the AI workspace with the button that hides and shows its
 * sidebar: at the top of the sidebar, or in the top bar while the sidebar is
 * hidden. The logo is the one of the Studio sidebar next to it.
 */
export const WorkspaceBrand: React.FC<WorkspaceBrandProps> = ({
  isSidebarOpen,
  onToggleSidebar,
}) => {
  const title = isSidebarOpen ? 'Hide the sidebar' : 'Show the sidebar';
  return (
    <>
      <Typography
        component="h1"
        variant="body2"
        fontWeight={600}
        noWrap
        sx={{ flexShrink: 0 }}
      >
        Rosetta AI Workspace
      </Typography>
      <Tooltip title={title}>
        <IconButton
          size="small"
          aria-label={title}
          aria-pressed={isSidebarOpen}
          onClick={onToggleSidebar}
          sx={{
            // At the right edge of the sidebar.
            ml: isSidebarOpen ? 'auto' : 0,
            flexShrink: 0,
            // The default gray of an icon looks disabled here.
            color: 'text.primary',
            opacity: 0.75,
            '&:hover': { opacity: 1 },
          }}
        >
          {/* The icons of the panel next to the other screens. */}
          {isSidebarOpen ? <CollapseLeftIcon /> : <ExpandRightIcon />}
        </IconButton>
      </Tooltip>
    </>
  );
};

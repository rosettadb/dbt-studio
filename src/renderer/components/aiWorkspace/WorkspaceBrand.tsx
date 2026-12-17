import React from 'react';
import { IconButton, Tooltip, Typography } from '@mui/material';
import { ViewSidebarOutlined } from '@mui/icons-material';
import { rosettaIcon } from '../../../../assets';

interface WorkspaceBrandProps {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
}

/**
 * The logo and the name of the AI workspace with the button that hides and
 * shows its sidebar: at the top of the sidebar, or in the top bar while the
 * sidebar is hidden.
 */
export const WorkspaceBrand: React.FC<WorkspaceBrandProps> = ({
  isSidebarOpen,
  onToggleSidebar,
}) => {
  const title = isSidebarOpen ? 'Hide the sidebar' : 'Show the sidebar';
  return (
    <>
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
      <Tooltip title={title}>
        <IconButton
          size="small"
          aria-label={title}
          aria-pressed={isSidebarOpen}
          onClick={onToggleSidebar}
          sx={{
            width: 26,
            height: 26,
            p: 0,
            borderRadius: 1.5,
            // At the right edge of the sidebar.
            ml: isSidebarOpen ? 'auto' : 0,
          }}
        >
          {/* The icon has its panel on the right; ours is on the left. */}
          <ViewSidebarOutlined sx={{ fontSize: 17, transform: 'scaleX(-1)' }} />
        </IconButton>
      </Tooltip>
    </>
  );
};

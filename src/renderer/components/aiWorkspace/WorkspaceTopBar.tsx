import React from 'react';
import { Divider, Typography } from '@mui/material';
import { StyledToolbar } from '../menu/styles';
import { WorkspaceBrand } from './WorkspaceBrand';

interface WorkspaceTopBarProps {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  /** The name of the conversation, or of the page that is shown. */
  title?: string;
  /** The project of the conversation, shown on hover. */
  projectName?: string;
  /** What is at its right end. */
  children?: React.ReactNode;
}

/**
 * The bar above the main area of the AI workspace, as tall as the top menu
 * of the IDE: what is shown, next to the sidebar, and the controls. The
 * workspace's name is in it while the sidebar, which has it otherwise, is
 * hidden.
 */
export const WorkspaceTopBar: React.FC<WorkspaceTopBarProps> = ({
  isSidebarOpen,
  onToggleSidebar,
  title,
  projectName,
  children,
}) => (
  <StyledToolbar
    variant="dense"
    sx={{
      // Part of the main area under it.
      background: 'transparent',
      justifyContent: 'flex-start',
      gap: 1,
    }}
  >
    {!isSidebarOpen && (
      <>
        <WorkspaceBrand
          isSidebarOpen={isSidebarOpen}
          onToggleSidebar={onToggleSidebar}
        />
        <Divider orientation="vertical" flexItem sx={{ my: 1.25, mx: 0.5 }} />
      </>
    )}
    <Typography
      variant="body2"
      noWrap
      title={[projectName, title].filter(Boolean).join(' / ')}
      sx={{ minWidth: 0, fontSize: 13, fontWeight: 500 }}
    >
      {title}
    </Typography>
    {children}
  </StyledToolbar>
);

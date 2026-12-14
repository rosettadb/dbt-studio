import React from 'react';
import { Box, Button, IconButton, Tooltip, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { CodeRounded, ViewSidebarOutlined } from '@mui/icons-material';
import { rosettaIcon } from '../../../../assets';
import { StyledToolbar } from '../menu/styles';

interface WorkspaceTopBarProps {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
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
  onHeaderSlot,
  isChatShown,
  onOpenIde,
}) => (
  <StyledToolbar
    variant="dense"
    sx={(theme) => ({
      gap: 1.5,
      height: 48,
      minHeight: '48px !important',
      paddingLeft: '10px !important',
      paddingRight: '12px !important',
      // No hard line under the bar: a soft shadow sets it apart.
      borderBottom: 'none',
      position: 'relative',
      zIndex: 2,
      boxShadow:
        theme.palette.mode === 'dark'
          ? '0 1px 0 rgba(255, 255, 255, 0.04), 0 4px 14px rgba(0, 0, 0, 0.35)'
          : '0 1px 2px rgba(16, 24, 40, 0.04), 0 4px 14px rgba(16, 24, 40, 0.05)',
    })}
  >
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1.25,
        minWidth: 0,
        flex: 1,
      }}
    >
      {/* While the sidebar is open its own button hides it; this one
          brings it back once it is hidden. */}
      {!isSidebarOpen && (
        <Tooltip title="Show the sidebar">
          <IconButton
            size="small"
            aria-label="Show the sidebar"
            aria-pressed={isSidebarOpen}
            onClick={onToggleSidebar}
            sx={{
              width: 30,
              height: 30,
              p: 0,
              borderRadius: '10px',
              color: 'text.secondary',
              '&:hover': { color: 'text.primary', bgcolor: 'action.hover' },
            }}
          >
            {/* The icon has its panel on the right; ours is on the left. */}
            <ViewSidebarOutlined
              sx={{ fontSize: 18, transform: 'scaleX(-1)' }}
            />
          </IconButton>
        </Tooltip>
      )}

      {/* The name of the workspace: the Studio mark on a soft tile. */}
      <Box
        sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexShrink: 0 }}
      >
        <Box
          sx={(theme) => ({
            width: 32,
            height: 32,
            borderRadius: '10px',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            bgcolor: alpha(
              theme.palette.primary.main,
              theme.palette.mode === 'dark' ? 0.14 : 0.07,
            ),
            border: '1px solid',
            borderColor: alpha(theme.palette.primary.main, 0.12),
          })}
        >
          <img
            src={rosettaIcon}
            alt=""
            style={{ width: 19, height: 19, display: 'block' }}
          />
        </Box>
        <Typography
          component="h1"
          noWrap
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            fontSize: 16,
            fontWeight: 600,
            letterSpacing: '-0.02em',
            lineHeight: 1,
            // A soft slate, not pure black (a soft white in dark mode).
            color: (theme) =>
              theme.palette.mode === 'dark'
                ? alpha(theme.palette.common.white, 0.86)
                : '#3b4656',
          }}
        >
          <span>Rosetta Studio</span>{' '}
          {/* What part of Studio this is, as a small soft badge. */}
          <Box
            component="span"
            sx={(theme) => ({
              fontSize: 11.5,
              fontWeight: 600,
              letterSpacing: '0.01em',
              lineHeight: 1,
              px: 1,
              py: 0.5,
              borderRadius: 999,
              color: 'primary.main',
              bgcolor: alpha(
                theme.palette.primary.main,
                theme.palette.mode === 'dark' ? 0.18 : 0.08,
              ),
            })}
          >
            AI Workspace
          </Box>
        </Typography>
      </Box>
    </Box>

    <Box
      sx={{ display: 'flex', alignItems: 'center', gap: 1.25, flexShrink: 0 }}
    >
      <Box
        ref={onHeaderSlot}
        sx={{
          display: isChatShown ? 'flex' : 'none',
          alignItems: 'center',
          gap: 0.5,
          color: 'text.secondary',
          '& .MuiIconButton-root': { borderRadius: '9px' },
        }}
      />
      <Button
        size="small"
        disableElevation
        onClick={onOpenIde}
        startIcon={<CodeRounded sx={{ fontSize: '16px !important' }} />}
        sx={(theme) => ({
          height: 30,
          px: 1.5,
          fontSize: 12.5,
          fontWeight: 600,
          textTransform: 'none',
          borderRadius: 999,
          whiteSpace: 'nowrap',
          color: 'primary.main',
          bgcolor: alpha(
            theme.palette.primary.main,
            theme.palette.mode === 'dark' ? 0.16 : 0.08,
          ),
          '& .MuiButton-startIcon': { mr: 0.5 },
          '&:hover': {
            bgcolor: alpha(
              theme.palette.primary.main,
              theme.palette.mode === 'dark' ? 0.24 : 0.14,
            ),
          },
        })}
      >
        Open IDE
      </Button>
    </Box>
  </StyledToolbar>
);

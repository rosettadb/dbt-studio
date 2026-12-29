import React from 'react';
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import { Close } from '@mui/icons-material';
import { CollapseLeftIcon, CollapseRightIcon } from '../sidebar/collapse-icons';
import { CHAT_PREVIEW_PANEL_ID } from './chatPreviewPanel';
import type { ChatContext, ChatSidePanel } from './contributions';

const buttonSx = { width: 24, height: 24, padding: 0.25 } as const;

/**
 * One button per side panel, in the header of the full-window chat. The one of
 * the preview mirrors the button of the sidebar on the left; the panels of
 * extensions have their own icons.
 */
export const ChatSidePanelButtons: React.FC<{
  panels: ReadonlyArray<ChatSidePanel>;
  openId: string | null;
  onToggle: (id: string) => void;
}> = ({ panels, openId, onToggle }) => (
  <>
    {panels.map((panel) => {
      const isOpen = panel.id === openId;
      const PreviewIcon = isOpen ? CollapseRightIcon : CollapseLeftIcon;
      return (
        <Tooltip key={panel.id} title={panel.title}>
          {panel.id === CHAT_PREVIEW_PANEL_ID ? (
            <IconButton
              size="small"
              aria-label={panel.title}
              aria-pressed={isOpen}
              onClick={() => onToggle(panel.id)}
              sx={{
                color: 'text.primary',
                opacity: 0.75,
                '&:hover': { opacity: 1 },
              }}
            >
              <PreviewIcon />
            </IconButton>
          ) : (
            <IconButton
              size="small"
              aria-label={panel.title}
              aria-pressed={isOpen}
              color={isOpen ? 'primary' : 'default'}
              onClick={() => onToggle(panel.id)}
              sx={{ ...buttonSx, '& svg': { width: 16, height: 16 } }}
            >
              <panel.icon />
            </IconButton>
          )}
        </Tooltip>
      );
    })}
  </>
);

/**
 * The open side panel. The workspace has the column for it, to the right of
 * the conversation.
 */
export const ChatSidePanelPane: React.FC<{
  panel: ChatSidePanel;
  context: ChatContext;
  onClose: () => void;
}> = ({ panel, context, onClose }) => (
  <Box
    component="aside"
    aria-label={panel.title}
    sx={{
      flex: 1,
      minHeight: 0,
      display: 'flex',
      flexDirection: 'column',
      bgcolor: 'background.paper',
    }}
  >
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'space-between',
        gap: 1,
        px: 1.5,
        minHeight: 32,
        borderBottom: '1px solid',
        borderColor: 'divider',
      }}
    >
      <Typography variant="caption" fontWeight={600} noWrap>
        {panel.title}
      </Typography>
      <Tooltip title="Close panel">
        <IconButton
          size="small"
          aria-label="Close panel"
          onClick={onClose}
          sx={buttonSx}
        >
          <Close sx={{ fontSize: '0.875rem' }} />
        </IconButton>
      </Tooltip>
    </Box>
    <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
      {/* eslint-disable-next-line react/jsx-props-no-spreading */}
      <panel.Component {...context} />
    </Box>
  </Box>
);

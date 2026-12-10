import React from 'react';
import { Box, IconButton, Tooltip, Typography } from '@mui/material';
import { Close } from '@mui/icons-material';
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

/** The open side panel, to the right of the conversation. */
export const ChatSidePanelPane: React.FC<{
  panel: ChatSidePanel;
  context: ChatContext;
  onClose: () => void;
}> = ({ panel, context, onClose }) => (
  <Box
    component="aside"
    aria-label={panel.title}
    sx={{
      width: { xs: 320, lg: 420 },
      flexShrink: 0,
      minHeight: 0,
      display: 'flex',
      flexDirection: 'column',
      borderLeft: '1px solid',
      borderColor: 'divider',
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

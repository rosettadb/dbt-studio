import React from 'react';
import { Box, Button, Typography, Paper } from '@mui/material';
import TerminalIcon from '@mui/icons-material/Terminal';
import CloseIcon from '@mui/icons-material/Close';
import CheckIcon from '@mui/icons-material/Check';
import DoneAllIcon from '@mui/icons-material/DoneAll';
import type { TerminalConfirmRequest } from '../../hooks/useAgentStream';
import { useChatLook } from './chatLook';

interface TerminalConfirmBannerProps {
  request: TerminalConfirmRequest;
  onAllow: () => void;
  onDeny: () => void;
  /** Shown when the request has an allowScope: allow it for the rest of the chat. */
  onAllowForChat?: () => void;
}

const buttonSx = {
  minWidth: 'unset',
  px: 1,
  py: 0.125,
  fontSize: '11px',
  '& .MuiButton-startIcon': { mr: 0.5 },
} as const;

// The AI workspace shows the same prompt larger and rounded.
const workspaceButtonSx = {
  minWidth: 'unset',
  px: 1.5,
  py: 0.375,
  fontSize: '12.5px',
  borderRadius: 999,
  '& .MuiButton-startIcon': { mr: 0.5 },
} as const;

const iconSx = { fontSize: '14px !important' } as const;

export const TerminalConfirmBanner: React.FC<TerminalConfirmBannerProps> = ({
  request,
  onAllow,
  onDeny,
  onAllowForChat,
}) => {
  const isWorkspaceLook = useChatLook() === 'workspace';
  const actionSx = isWorkspaceLook ? workspaceButtonSx : buttonSx;
  const offersAllowForChat = Boolean(request.allowScope && onAllowForChat);

  return (
    <Paper
      elevation={0}
      sx={{
        display: 'flex',
        flexDirection: 'column',
        bgcolor: 'action.hover',
        border: '1px solid',
        borderColor: 'warning.dark',
        minWidth: 0,
        ...(isWorkspaceLook
          ? { px: 1.75, py: 1.25, my: 1, gap: 1, borderRadius: 3 }
          : { px: 1, py: 0.5, mb: 0.25, gap: 0.25, borderRadius: 0.5 }),
      }}
    >
      {/* Header row */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
        <TerminalIcon
          sx={{
            fontSize: isWorkspaceLook ? 15 : 12,
            color: 'warning.main',
            flexShrink: 0,
          }}
        />
        <Typography
          variant="caption"
          sx={{
            color: 'warning.main',
            fontWeight: 600,
            fontSize: isWorkspaceLook ? '13px' : '11px',
          }}
        >
          Agent wants to run a command:
        </Typography>
      </Box>

      {/* Command box */}
      <Box
        sx={{
          bgcolor: 'background.default',
          fontFamily: 'monospace',
          border: '1px solid',
          borderColor: 'divider',
          overflowX: 'auto',
          whiteSpace: 'pre-wrap',
          color: 'text.primary',
          ...(isWorkspaceLook
            ? { px: 1.25, py: 0.75, borderRadius: 2, fontSize: '12.5px' }
            : { px: 0.5, py: 0.25, borderRadius: 0.5, fontSize: '11px' }),
        }}
      >
        {request.command}
      </Box>

      {/* cwd + buttons row */}
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: isWorkspaceLook ? 1 : 0.5,
          minWidth: 0,
        }}
      >
        <Typography
          variant="caption"
          sx={{
            fontFamily: 'monospace',
            fontSize: isWorkspaceLook ? '11px' : '10px',
            color: 'text.disabled',
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          cwd: {request.cwd}
        </Typography>
        <Box
          sx={{
            display: 'flex',
            gap: isWorkspaceLook ? 0.75 : 0.25,
            flexShrink: 0,
          }}
        >
          <Button
            size="small"
            color="inherit"
            onClick={onDeny}
            startIcon={<CloseIcon sx={iconSx} />}
            sx={actionSx}
          >
            Deny
          </Button>
          <Button
            size="small"
            variant="contained"
            color="warning"
            onClick={onAllow}
            startIcon={<CheckIcon sx={iconSx} />}
            sx={actionSx}
          >
            {/* Next to "Allow for this chat" it says what it is: this once. */}
            {offersAllowForChat ? 'Allow once' : 'Allow'}
          </Button>
          {offersAllowForChat && (
            <Button
              size="small"
              variant="outlined"
              color="warning"
              onClick={onAllowForChat}
              startIcon={<DoneAllIcon sx={iconSx} />}
              sx={actionSx}
            >
              Allow for this chat
            </Button>
          )}
        </Box>
      </Box>
    </Paper>
  );
};

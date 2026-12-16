import React from 'react';
import { Box, Tooltip, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import BoltIcon from '@mui/icons-material/Bolt';
import { toast } from 'react-toastify';
import { useAutopilot } from '../../controllers/agent.controller';
import { useChatLook } from './chatLook';

interface AutopilotToggleProps {
  /** The conversation Autopilot is switched for. */
  conversationId?: number;
  /** The chat cannot be used at all (no connection, no notebook). */
  disabled?: boolean;
}

const ON_TITLE =
  'Autopilot is on: the assistant runs commands, changes data and installs packages in this chat without asking. Click to switch it off.';
const OFF_TITLE =
  'Autopilot is off: the assistant asks before it runs a command, changes data or installs a package (Deny, Allow once, Allow for this chat). Click to let everything run without asking in this chat.';

/**
 * Autopilot of the conversation, next to the mode of the chat. It can be
 * switched while the assistant works: switching it on also allows what is
 * waiting for an answer.
 */
export const AutopilotToggle: React.FC<AutopilotToggleProps> = ({
  conversationId,
  disabled = false,
}) => {
  const isWorkspaceLook = useChatLook() === 'workspace';
  const { enabled, setEnabled, isSaving } = useAutopilot(conversationId, {
    onError: (error) =>
      toast.error(`Autopilot could not be switched: ${error.message}`),
  });
  const unusable = disabled || conversationId == null || isSaving;

  const onColorOf = (mode: 'light' | 'dark') =>
    mode === 'dark' ? 'warning.light' : 'warning.dark';
  const hoverBgOf = (warning: string) => {
    if (unusable) return undefined;
    return enabled ? alpha(warning, 0.18) : 'action.hover';
  };

  const toggle = () => {
    if (!unusable) setEnabled(!enabled);
  };

  return (
    <Tooltip
      title={enabled ? ON_TITLE : OFF_TITLE}
      placement="top"
      arrow
      enterDelay={500}
    >
      <Box
        role="switch"
        aria-checked={enabled}
        aria-label="Autopilot"
        aria-disabled={unusable}
        tabIndex={unusable ? -1 : 0}
        onClick={toggle}
        onKeyDown={(event) => {
          if (event.key === ' ' || event.key === 'Enter') {
            event.preventDefault();
            toggle();
          }
        }}
        sx={(theme) => ({
          display: 'flex',
          alignItems: 'center',
          position: 'relative',
          border: '1px solid',
          // Amber while on: everything runs without asking, and that should
          // be seen at a glance.
          borderColor: enabled
            ? alpha(theme.palette.warning.main, 0.6)
            : 'divider',
          bgcolor: enabled
            ? alpha(
                theme.palette.warning.main,
                theme.palette.mode === 'dark' ? 0.16 : 0.1,
              )
            : 'transparent',
          color: enabled ? onColorOf(theme.palette.mode) : 'text.primary',
          transition: 'background-color 0.15s ease, border-color 0.15s ease',
          opacity: disabled || conversationId == null ? 0.6 : 1,
          cursor: unusable ? 'default' : 'pointer',
          userSelect: 'none',
          flexShrink: 0,
          '&:hover': {
            bgcolor: hoverBgOf(theme.palette.warning.main),
          },
          '&:focus-visible': {
            outline: '2px solid',
            outlineColor: 'primary.main',
            outlineOffset: 1,
          },
          ...(isWorkspaceLook
            ? { gap: 0.5, height: 28, px: 1.25, borderRadius: 999 }
            : { gap: 0.25, borderRadius: 0.5, px: 0.5, py: 0.125 }),
        })}
      >
        <BoltIcon
          sx={{
            fontSize: isWorkspaceLook ? 16 : 14,
            color: enabled ? 'inherit' : 'text.secondary',
          }}
        />
        <Typography
          variant="caption"
          sx={{
            fontSize: isWorkspaceLook ? 12.5 : 11,
            color: 'inherit',
            fontWeight: enabled ? 600 : 400,
          }}
        >
          Autopilot
        </Typography>
        <Typography
          variant="caption"
          sx={{
            fontSize: isWorkspaceLook ? 12.5 : 11,
            color: enabled ? 'inherit' : 'text.secondary',
          }}
        >
          {enabled ? 'on' : 'off'}
        </Typography>
      </Box>
    </Tooltip>
  );
};

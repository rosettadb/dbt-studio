import React from 'react';
import { Box, Menu, MenuItem, Tooltip, Typography } from '@mui/material';
import BoltIcon from '@mui/icons-material/Bolt';
import CodeOutlinedIcon from '@mui/icons-material/CodeOutlined';
import QuestionAnswerOutlinedIcon from '@mui/icons-material/QuestionAnswerOutlined';
import { toast } from 'react-toastify';
import { useAutopilot } from '../../controllers/agent.controller';
import { getRunningConversationIds } from '../../services/agentRuns.store';
import { useChatLook } from './chatLook';

type ChatMode = 'ask' | 'code' | 'autopilot';

const CHAT_MODES: ReadonlyArray<{
  value: ChatMode;
  label: string;
  description: string;
  Icon: typeof BoltIcon;
}> = [
  {
    value: 'ask',
    label: 'Ask',
    description: 'Answers questions without changing anything',
    Icon: QuestionAnswerOutlinedIcon,
  },
  {
    value: 'code',
    label: 'Code',
    description:
      'Makes changes, and asks before it runs commands or changes data',
    Icon: CodeOutlinedIcon,
  },
  {
    value: 'autopilot',
    label: 'Autopilot',
    description: 'Makes changes and runs everything without asking',
    Icon: BoltIcon,
  },
];

interface ChatModePickerProps {
  /** The conversation the mode is picked for. */
  conversationId?: number;
  toolMode: 'chat' | 'agent';
  onToolModeChange: (toolMode: 'chat' | 'agent') => void;
  /** The chat cannot be used at all (no connection, no notebook). */
  disabled?: boolean;
  /** The assistant is working. */
  isRunning?: boolean;
}

/**
 * The mode of the chat: Ask (read-only tools), Code (all tools, asks first)
 * or Autopilot (all tools, asks nothing). The tools of a run are set when it
 * starts, so while the assistant works only Code and Autopilot can be
 * switched; switching to Autopilot also allows what is waiting for an answer.
 */
export const ChatModePicker: React.FC<ChatModePickerProps> = ({
  conversationId,
  toolMode,
  onToolModeChange,
  disabled = false,
  isRunning = false,
}) => {
  const isWorkspaceLook = useChatLook() === 'workspace';
  const [menuAnchor, setMenuAnchor] = React.useState<HTMLElement | null>(null);
  const {
    enabled: isAutopilot,
    setEnabled: setAutopilot,
    isSaving,
  } = useAutopilot(conversationId, {
    onError: (error) =>
      toast.error(`Autopilot could not be switched: ${error.message}`),
  });

  let mode: ChatMode = 'ask';
  if (toolMode === 'agent') mode = isAutopilot ? 'autopilot' : 'code';
  const current = CHAT_MODES.find((option) => option.value === mode)!;
  // The button is at the right end, under the input, in the AI workspace.
  const menuSide = isWorkspaceLook ? 'right' : 'left';
  const isLocked = disabled || isSaving || (isRunning && mode === 'ask');
  // In the workspace the pill has no frame of its own.
  let frameColor = mode === 'autopilot' ? 'primary.main' : 'divider';
  if (isWorkspaceLook) frameColor = 'transparent';

  const pick = (next: ChatMode) => {
    setMenuAnchor(null);
    if (next === mode) return;
    const previousToolMode = toolMode;
    onToolModeChange(next === 'ask' ? 'chat' : 'agent');
    if (conversationId != null) {
      const savedFor = conversationId;
      // Not saved: the mode it was in stays (Ask does not become Code).
      // A run started meanwhile in this conversation (not the one shown by
      // then) has all the tools: it stays Code then, as Ask cannot be picked
      // while the assistant works.
      setAutopilot(next === 'autopilot', {
        onError: () => {
          const isRunningThere = getRunningConversationIds().includes(savedFor);
          if (previousToolMode === 'chat' && isRunningThere) return;
          onToolModeChange(previousToolMode);
        },
      });
    }
  };

  return (
    <>
      <Tooltip
        title={`${current.label}: ${current.description}`}
        placement="top"
        arrow
        enterDelay={500}
      >
        {/* The span keeps the tooltip working on a disabled button. */}
        <Box component="span" sx={{ display: 'inline-flex', flexShrink: 0 }}>
          <Box
            component="button"
            type="button"
            aria-label={`Mode: ${current.label}`}
            aria-haspopup="menu"
            aria-expanded={Boolean(menuAnchor)}
            disabled={isLocked}
            onClick={(event: React.MouseEvent<HTMLElement>) =>
              setMenuAnchor(event.currentTarget)
            }
            sx={{
              display: 'flex',
              alignItems: 'center',
              m: 0,
              font: 'inherit',
              bgcolor: 'transparent',
              border: '1px solid',
              borderColor: frameColor,
              color: mode === 'autopilot' ? 'primary.main' : 'text.primary',
              opacity: disabled ? 0.6 : 1,
              cursor: isLocked ? 'default' : 'pointer',
              userSelect: 'none',
              '&:hover': {
                bgcolor: isLocked ? 'transparent' : 'action.hover',
              },
              '&:focus-visible': {
                outline: '2px solid',
                outlineColor: 'primary.main',
                outlineOffset: 1,
              },
              ...(isWorkspaceLook
                ? {
                    gap: 0.5,
                    height: 28,
                    px: 1,
                    borderRadius: 999,
                  }
                : { gap: 0.25, borderRadius: 0.5, px: 0.5, py: 0.125 }),
            }}
          >
            <current.Icon
              sx={{
                fontSize: isWorkspaceLook ? 16 : 14,
                color: mode === 'autopilot' ? 'inherit' : 'text.secondary',
              }}
            />
            <Typography
              variant="caption"
              sx={{ fontSize: isWorkspaceLook ? 12.5 : 11, color: 'inherit' }}
            >
              {current.label}
            </Typography>
          </Box>
        </Box>
      </Tooltip>

      <Menu
        anchorEl={menuAnchor}
        open={Boolean(menuAnchor) && !isLocked}
        onClose={() => setMenuAnchor(null)}
        anchorOrigin={{ vertical: 'top', horizontal: menuSide }}
        transformOrigin={{ vertical: 'bottom', horizontal: menuSide }}
        PaperProps={{ sx: { mt: -0.5, minWidth: 200 } }}
        MenuListProps={{ sx: { py: 0.5 } }}
      >
        {CHAT_MODES.map(({ value, label, description, Icon }) => (
          <MenuItem
            key={value}
            selected={value === mode}
            disabled={
              (value === 'ask' && isRunning) ||
              (value === 'autopilot' && conversationId == null)
            }
            onClick={() => pick(value)}
            sx={{ py: 0.5, px: 1.5, minHeight: 'auto' }}
          >
            <Icon sx={{ fontSize: 16, mr: 1, color: 'text.secondary' }} />
            <Box>
              <Typography
                variant="body2"
                sx={{ fontWeight: value === mode ? 600 : 400 }}
              >
                {label}
              </Typography>
              <Typography variant="caption" color="text.disabled">
                {description}
              </Typography>
            </Box>
          </MenuItem>
        ))}
      </Menu>
    </>
  );
};

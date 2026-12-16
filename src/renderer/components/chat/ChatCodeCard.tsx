import React from 'react';
import {
  Box,
  CircularProgress,
  Collapse,
  IconButton,
  Tooltip,
  Typography,
} from '@mui/material';
import { ContentCopy, ExpandMore } from '@mui/icons-material';
import { ChatToolCode } from './toolCallDisplay';
import { useChatLook } from './chatLook';

/** A button in the header of a card. */
export interface ChatCodeCardAction {
  id: string;
  /** The tooltip, and what a screen reader says. */
  label: string;
  icon: React.ReactNode;
  onClick: () => void;
  disabled?: boolean;
  /** Shows a spinner in place of the icon. */
  busy?: boolean;
  /** Drawn in the primary color: the action is switched on. */
  active?: boolean;
}

export interface ChatCodeCardProps {
  /** Before the title: what the card holds (`<ChatToolIcon kind="sql" />`). */
  icon?: React.ReactNode;
  title: string;
  /** Dimmed, after the title: where the code belongs (a connection). */
  subtitle?: string;
  /** Without it the card is its header and what is under it. */
  code?: string;
  /** For the colors of the code: `sql`, `python`. */
  language?: string;
  /** After Copy, in this order. */
  actions?: ReadonlyArray<ChatCodeCardAction>;
  /** Under the code: a result, a message. */
  children?: React.ReactNode;
}

const buttonSx = {
  width: 22,
  height: 22,
  minWidth: 'unset',
  '& svg': { fontSize: 14 },
} as const;

/**
 * A card of the conversation that holds code and what came of it: a header
 * with what it is and what can be done with it (copy it, run it, open it
 * where it lives), the code, and the result under it. The widgets of tool
 * calls and the renderers of code blocks are built from it, so a query
 * looks the same whoever shows it.
 */
export const ChatCodeCard: React.FC<ChatCodeCardProps> = ({
  icon,
  title,
  subtitle,
  code,
  language = 'text',
  actions = [],
  children,
}) => {
  const isWorkspaceLook = useChatLook() === 'workspace';
  const [expanded, setExpanded] = React.useState(true);
  const [copied, setCopied] = React.useState(false);

  const copy = React.useCallback(async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1000);
    } catch {
      // Nothing was copied; the button says so by not changing.
    }
  }, [code]);

  return (
    <Box
      sx={{
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: isWorkspaceLook ? 2 : 0.5,
        overflow: 'hidden',
        minWidth: 0,
      }}
    >
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
          px: 1,
          py: 0.25,
          minHeight: 28,
          bgcolor: 'background.paper',
          borderBottom: code || children ? '1px solid' : 'none',
          borderColor: 'divider',
        }}
      >
        {code !== undefined && (
          <ExpandMore
            role="button"
            aria-label={expanded ? 'Hide code' : 'Show code'}
            onClick={() => setExpanded((open) => !open)}
            sx={{
              fontSize: 14,
              cursor: 'pointer',
              color: 'text.secondary',
              transform: expanded ? 'rotate(0deg)' : 'rotate(-90deg)',
              transition: 'transform 0.15s ease',
            }}
          />
        )}
        {icon}
        <Typography
          variant="caption"
          noWrap
          sx={{ fontWeight: 600, minWidth: 0, flexShrink: 1 }}
        >
          {title}
        </Typography>
        {subtitle && (
          <Typography
            variant="caption"
            color="text.secondary"
            noWrap
            sx={{ minWidth: 0, flexShrink: 2 }}
          >
            {subtitle}
          </Typography>
        )}
        <Box sx={{ flex: 1 }} />
        {code !== undefined && (
          <Tooltip title={copied ? 'Copied!' : 'Copy'}>
            <IconButton
              size="small"
              aria-label="Copy"
              onClick={copy}
              sx={buttonSx}
            >
              <ContentCopy />
            </IconButton>
          </Tooltip>
        )}
        {actions.map((action) => (
          <Tooltip key={action.id} title={action.label}>
            {/* The span keeps the tooltip on a disabled button. */}
            <span>
              <IconButton
                size="small"
                aria-label={action.label}
                aria-pressed={action.active}
                color={action.active ? 'primary' : 'default'}
                disabled={action.disabled || action.busy}
                onClick={action.onClick}
                sx={buttonSx}
              >
                {action.busy ? (
                  <CircularProgress size={12} color="inherit" />
                ) : (
                  action.icon
                )}
              </IconButton>
            </span>
          </Tooltip>
        ))}
      </Box>
      {code !== undefined && (
        <Collapse in={expanded} timeout={150}>
          <ChatToolCode
            code={code}
            language={language}
            highlight
            preSx={{
              borderRadius: 0,
              overflowX: 'auto',
              maxHeight: 320,
              fontSize: '0.75rem',
            }}
          />
        </Collapse>
      )}
      {children}
    </Box>
  );
};

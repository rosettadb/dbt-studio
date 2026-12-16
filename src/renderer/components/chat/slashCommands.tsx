import React from 'react';
import {
  Box,
  MenuItem,
  MenuList,
  Paper,
  Popper,
  Typography,
} from '@mui/material';

/**
 * The slash commands of the chat input: finding out that one is being
 * typed, matching what is typed against the commands the chat has, and the
 * menu that lists the matches above the input.
 */

/** A command as the menu lists it. */
export interface SlashCommandItem {
  name: string;
  description: string;
  argumentHint?: string;
}

/**
 * The command name being typed, lowercase: the input is one line that
 * starts with `/` and has no space yet. Null otherwise (also once the name
 * is followed by a space: then its arguments are being typed).
 */
export const slashQueryOfHtml = (html: string): string | null => {
  if (!html || !html.includes('/')) return null;
  const div = document.createElement('div');
  div.innerHTML = html;
  if (div.children.length > 1 || div.querySelector('br')) return null;
  const match = /^\/(\S*)$/.exec(
    (div.textContent || '').replace(/\u00A0/g, ' '),
  );
  return match ? match[1].toLowerCase() : null;
};

/** `/name the rest` as a command name (lowercase) and its arguments. */
export const parseSlashCommand = (
  text: string,
): { name: string; args: string } | null => {
  const match = /^\/(\S+)(?:\s+([\s\S]*))?$/.exec(text.trim());
  return match
    ? { name: match[1].toLowerCase(), args: (match[2] ?? '').trim() }
    : null;
};

/**
 * The commands that match what is typed: those whose name starts with it,
 * then those that contain it. Of two commands with one name the first is
 * kept.
 */
export const matchSlashCommands = <T extends SlashCommandItem>(
  commands: ReadonlyArray<T>,
  query: string,
): T[] => {
  const seen = new Set<string>();
  const unique = commands.filter((command) => {
    if (seen.has(command.name)) return false;
    seen.add(command.name);
    return true;
  });
  return [
    ...unique.filter((command) => command.name.startsWith(query)),
    ...unique.filter(
      (command) =>
        !command.name.startsWith(query) && command.name.includes(query),
    ),
  ];
};

interface ChatCommandMenuProps {
  /** The menu opens above this element, as wide as it is. */
  anchorEl: HTMLElement | null;
  commands: ReadonlyArray<SlashCommandItem>;
  /** The command Enter and Tab act on. */
  activeIndex: number;
  onActivate: (index: number) => void;
  /** A command was clicked. */
  onPick: (command: SlashCommandItem) => void;
}

/**
 * The list of commands above the message input. The keyboard stays in the
 * input: the input moves `activeIndex` and picks.
 */
export const ChatCommandMenu: React.FC<ChatCommandMenuProps> = ({
  anchorEl,
  commands,
  activeIndex,
  onActivate,
  onPick,
}) => {
  const activeRef = React.useRef<HTMLLIElement | null>(null);

  React.useEffect(() => {
    activeRef.current?.scrollIntoView?.({ block: 'nearest' });
  }, [activeIndex, commands]);

  if (!anchorEl || commands.length === 0) return null;

  return (
    <Popper
      open
      anchorEl={anchorEl}
      placement="top-start"
      sx={(theme) => ({ zIndex: theme.zIndex.modal })}
    >
      <Paper
        elevation={6}
        sx={{
          mb: 0.5,
          width: anchorEl.clientWidth || undefined,
          minWidth: 240,
          maxHeight: 260,
          overflowY: 'auto',
        }}
      >
        <MenuList dense aria-label="Commands" sx={{ py: 0.5 }}>
          {commands.map((command, index) => (
            <MenuItem
              key={command.name}
              ref={index === activeIndex ? activeRef : undefined}
              selected={index === activeIndex}
              // The input keeps the focus (and the caret) on a click.
              onMouseDown={(event) => event.preventDefault()}
              onMouseEnter={() => onActivate(index)}
              onClick={() => onPick(command)}
              sx={{ py: 0.5, px: 1.5, minHeight: 'auto', gap: 1 }}
            >
              <Typography
                variant="body2"
                sx={{ fontSize: 12, fontWeight: 600, flexShrink: 0 }}
              >
                /{command.name}
              </Typography>
              {command.argumentHint && (
                <Typography
                  variant="body2"
                  sx={{ fontSize: 12, color: 'text.disabled', flexShrink: 0 }}
                >
                  {command.argumentHint}
                </Typography>
              )}
              <Box
                component="span"
                sx={{
                  fontSize: 12,
                  color: 'text.secondary',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                  whiteSpace: 'nowrap',
                  minWidth: 0,
                }}
              >
                {command.description}
              </Box>
            </MenuItem>
          ))}
        </MenuList>
      </Paper>
    </Popper>
  );
};

import React from 'react';
import { Box, ButtonBase, Typography } from '@mui/material';
import { ChevronRight, ExpandMore } from '@mui/icons-material';

export const SIDEBAR_SECTION_HEADER_HEIGHT = 28;

type Props = {
  title: string;
  open: boolean;
  onToggle: () => void;
  // Buttons on the right end of the header (e.g. refresh)
  actions?: React.ReactNode;
  children: React.ReactNode;
  'data-testid'?: string;
};

// A VS Code-style sidebar section: a bold header with a chevron that folds
// the body away, and the body filling the rest of the section's height.
export const SidebarSection: React.FC<Props> = ({
  title,
  open,
  onToggle,
  actions,
  children,
  'data-testid': testId,
}) => (
  <Box
    data-testid={testId}
    sx={{
      height: '100%',
      display: 'flex',
      flexDirection: 'column',
      overflow: 'hidden',
    }}
  >
    <Box
      sx={{
        height: SIDEBAR_SECTION_HEADER_HEIGHT,
        flexShrink: 0,
        display: 'flex',
        alignItems: 'center',
        pr: 0.5,
      }}
    >
      <ButtonBase
        onClick={onToggle}
        aria-expanded={open}
        sx={{
          flex: 1,
          minWidth: 0,
          height: '100%',
          justifyContent: 'flex-start',
          gap: 0.5,
          pl: 0.5,
        }}
      >
        {open ? (
          <ExpandMore sx={{ fontSize: 18 }} />
        ) : (
          <ChevronRight sx={{ fontSize: 18 }} />
        )}
        <Typography sx={{ fontSize: '0.8rem', fontWeight: 700 }}>
          {title}
        </Typography>
      </ButtonBase>
      {open && actions}
    </Box>
    {/* Hidden, not removed, while folded: the file tree keeps its opened
        folders for when the section unfolds */}
    <Box
      sx={{
        flex: 1,
        minHeight: 0,
        display: open ? 'flex' : 'none',
        flexDirection: 'column',
        overflow: 'hidden',
      }}
    >
      {children}
    </Box>
  </Box>
);

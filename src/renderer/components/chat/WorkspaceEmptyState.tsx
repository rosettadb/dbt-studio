import React from 'react';
import { Box, Typography } from '@mui/material';
import { alpha } from '@mui/material/styles';
import { rosettaIcon } from '../../../../assets';
import type { ChatEmptyState } from './contributions';

/**
 * The empty chat of the AI workspace: the Studio mark on a soft tile, the
 * greeting of the scope, and what can be done here as small quiet cards.
 * Only the look differs from the chat next to a screen: the cards are not
 * buttons.
 */
export const WorkspaceEmptyState: React.FC<{ emptyState: ChatEmptyState }> = ({
  emptyState,
}) => (
  <Box
    sx={{
      flex: 1,
      display: 'flex',
      alignItems: 'center',
      justifyContent: 'center',
      px: 3,
      py: 4,
    }}
  >
    <Box
      sx={{
        width: '100%',
        maxWidth: 560,
        display: 'flex',
        flexDirection: 'column',
        alignItems: 'center',
        textAlign: 'center',
      }}
    >
      <Box
        sx={(theme) => ({
          width: 56,
          height: 56,
          mb: 2.5,
          borderRadius: '18px',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          bgcolor: alpha(
            theme.palette.primary.main,
            theme.palette.mode === 'dark' ? 0.14 : 0.08,
          ),
          border: '1px solid',
          borderColor: alpha(theme.palette.primary.main, 0.16),
        })}
      >
        <Box
          component="img"
          src={rosettaIcon}
          alt=""
          sx={{ width: 28, height: 28, display: 'block' }}
        />
      </Box>
      <Typography
        component="h2"
        sx={{
          fontSize: 24,
          fontWeight: 600,
          letterSpacing: '-0.01em',
          color: 'text.primary',
          lineHeight: 1.3,
        }}
      >
        {emptyState.title}
      </Typography>
      <Typography
        sx={{
          mt: 0.75,
          fontSize: 14,
          lineHeight: 1.55,
          color: 'text.secondary',
          maxWidth: 420,
        }}
      >
        {emptyState.subtitle}
      </Typography>
      <Box
        sx={{
          mt: 3.5,
          width: '100%',
          display: 'grid',
          gridTemplateColumns: 'repeat(auto-fit, minmax(150px, 1fr))',
          gap: 1.25,
        }}
      >
        {emptyState.bullets.map((item) => (
          <Box
            key={item.text}
            sx={(theme) => ({
              display: 'flex',
              flexDirection: 'column',
              alignItems: 'flex-start',
              gap: 1.25,
              p: 1.75,
              textAlign: 'left',
              borderRadius: '14px',
              border: '1px solid',
              borderColor: 'divider',
              bgcolor: 'background.default',
              boxShadow:
                theme.palette.mode === 'dark'
                  ? 'none'
                  : '0 1px 2px rgba(16, 24, 40, 0.04)',
            })}
          >
            <Box
              sx={(theme) => ({
                width: 30,
                height: 30,
                borderRadius: '10px',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                color: 'primary.main',
                bgcolor: alpha(
                  theme.palette.primary.main,
                  theme.palette.mode === 'dark' ? 0.16 : 0.08,
                ),
              })}
            >
              <item.icon sx={{ fontSize: 17 }} />
            </Box>
            <Typography
              sx={{
                fontSize: 13,
                lineHeight: 1.45,
                color: 'text.secondary',
              }}
            >
              {item.text}
            </Typography>
          </Box>
        ))}
      </Box>
    </Box>
  </Box>
);

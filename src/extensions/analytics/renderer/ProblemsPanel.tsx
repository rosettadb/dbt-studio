/**
 * Problems panel at the bottom of the Analytics Markdown editor (Plan 101a,
 * issue #708 item 4): the error and warning counts, and one readable message
 * per problem. Clicking a message moves the editor's cursor there.
 */
import React from 'react';
import {
  Box,
  ButtonBase,
  IconButton,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  ErrorOutline,
  ExpandLess,
  ExpandMore,
  WarningAmber,
  CheckCircleOutline,
} from '@mui/icons-material';
import type { PageDiagnostic } from '../shared/analyticsBi';

export const ProblemCounts: React.FC<{
  errors: number;
  warnings: number;
  size?: number;
}> = ({ errors, warnings, size = 15 }) => (
  <Box sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.75 }}>
    <Box
      component="span"
      sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}
    >
      <ErrorOutline
        sx={{ fontSize: size, color: errors ? 'error.main' : 'text.disabled' }}
      />
      <span>{errors}</span>
    </Box>
    <Box
      component="span"
      sx={{ display: 'inline-flex', alignItems: 'center', gap: 0.25 }}
    >
      <WarningAmber
        sx={{
          fontSize: size,
          color: warnings ? 'warning.main' : 'text.disabled',
        }}
      />
      <span>{warnings}</span>
    </Box>
  </Box>
);

interface ProblemsPanelProps {
  diagnostics: PageDiagnostic[];
  open: boolean;
  onToggle: () => void;
  onSelect: (diagnostic: PageDiagnostic) => void;
}

export const ProblemsPanel: React.FC<ProblemsPanelProps> = ({
  diagnostics,
  open,
  onToggle,
  onSelect,
}) => {
  const errors = diagnostics.filter((d) => d.severity === 'error').length;
  const warnings = diagnostics.length - errors;
  return (
    <Box
      data-testid="analytics-problems-panel"
      sx={{
        flexShrink: 0,
        borderTop: 1,
        borderColor: 'divider',
        bgcolor: 'background.paper',
        display: 'flex',
        flexDirection: 'column',
        maxHeight: open ? 200 : 28,
      }}
    >
      <ButtonBase
        onClick={onToggle}
        aria-expanded={open}
        aria-label={`Problems: ${errors} errors, ${warnings} warnings`}
        sx={{
          height: 28,
          flexShrink: 0,
          px: 1,
          gap: 1,
          justifyContent: 'flex-start',
          fontSize: '0.72rem',
          color: 'text.secondary',
        }}
      >
        <Typography
          component="span"
          sx={{
            fontSize: '0.68rem',
            fontWeight: 600,
            letterSpacing: '0.06em',
            textTransform: 'uppercase',
          }}
        >
          Problems
        </Typography>
        <ProblemCounts errors={errors} warnings={warnings} size={14} />
        <Box sx={{ flex: 1 }} />
        <Tooltip title={open ? 'Hide problems' : 'Show problems'}>
          <IconButton component="span" size="small" sx={{ p: 0.25 }}>
            {open ? (
              <ExpandMore sx={{ fontSize: 16 }} />
            ) : (
              <ExpandLess sx={{ fontSize: 16 }} />
            )}
          </IconButton>
        </Tooltip>
      </ButtonBase>
      {open && (
        <Box
          component="ul"
          sx={{ listStyle: 'none', m: 0, p: 0, overflowY: 'auto', flex: 1 }}
        >
          {diagnostics.length === 0 && (
            <Box
              component="li"
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 1,
                px: 1.5,
                py: 0.75,
                fontSize: '0.75rem',
                color: 'text.secondary',
              }}
            >
              <CheckCircleOutline
                sx={{ fontSize: 15, color: 'success.main' }}
              />
              No problems found on this page.
            </Box>
          )}
          {diagnostics.map((d) => (
            <Box
              component="li"
              key={`${d.line}:${d.column}:${d.code}:${d.message}`}
            >
              <ButtonBase
                onClick={() => onSelect(d)}
                sx={{
                  width: '100%',
                  display: 'flex',
                  alignItems: 'flex-start',
                  justifyContent: 'flex-start',
                  textAlign: 'left',
                  gap: 1,
                  px: 1.5,
                  py: 0.5,
                  fontSize: '0.75rem',
                  '&:hover': { bgcolor: 'action.hover' },
                }}
              >
                {d.severity === 'error' ? (
                  <ErrorOutline
                    sx={{ fontSize: 15, color: 'error.main', mt: '1px' }}
                  />
                ) : (
                  <WarningAmber
                    sx={{ fontSize: 15, color: 'warning.main', mt: '1px' }}
                  />
                )}
                <Box
                  component="span"
                  sx={{ flex: 1, minWidth: 0, wordBreak: 'break-word' }}
                >
                  {d.message}
                </Box>
                <Box
                  component="span"
                  sx={{
                    color: 'text.secondary',
                    whiteSpace: 'nowrap',
                    fontFamily: 'monospace',
                    fontSize: '0.7rem',
                  }}
                >
                  Ln {d.line}, Col {d.column}
                </Box>
              </ButtonBase>
            </Box>
          ))}
        </Box>
      )}
    </Box>
  );
};

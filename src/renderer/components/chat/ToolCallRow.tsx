import React from 'react';
import { Box, Typography, Collapse, CircularProgress } from '@mui/material';
import ErrorOutlineIcon from '@mui/icons-material/ErrorOutline';
import KeyboardArrowDownIcon from '@mui/icons-material/KeyboardArrowDown';
import KeyboardArrowRightIcon from '@mui/icons-material/KeyboardArrowRight';
import KeyboardArrowUpIcon from '@mui/icons-material/KeyboardArrowUp';
import CheckCircleOutlineIcon from '@mui/icons-material/CheckCircleOutline';
import HandymanIcon from '@mui/icons-material/Handyman';
import { useTheme } from '@mui/material/styles';

import {
  getToolResultError,
  isToolResultFailure,
  toolsetSwitchedOnBy,
} from '../../../shared/toolResult';
import type { ToolCallState } from '../../hooks/useAgentStream';
import { renderArguments, renderResult } from './ToolCallFormatters';
import { ChatToolWidgetSlot } from './ChatToolWidgetSlot';
import { useChatLook } from './chatLook';
import {
  findToolCallRenderer,
  useChatToolCallRenderers,
  type ChatToolCallRenderer,
  type ChatToolCallSummary,
} from './contributions';

/**
 * The line of a call: from the renderer registered for the tool, or the
 * general one.
 */
export const toolCallSummaryOf = (
  renderers: ReadonlyArray<ChatToolCallRenderer>,
  toolCall: ToolCallState,
): ChatToolCallSummary =>
  findToolCallRenderer(renderers, toolCall.toolName)?.summary?.(toolCall) ?? {
    icon: undefined,
    label: `Used ${toolCall.toolName}`,
    suffix: undefined,
  };

export const isFailedToolCall = (toolCall: ToolCallState): boolean =>
  toolCall.status === 'error' || isToolResultFailure(toolCall.result);

interface ToolCallRowProps {
  toolCall: ToolCallState;
  isExpanded?: boolean;
}

export const ToolCallRow: React.FC<ToolCallRowProps> = ({
  toolCall,
  isExpanded = false,
}) => {
  const theme = useTheme();
  const isWorkspaceLook = useChatLook() === 'workspace';
  const [expanded, setExpanded] = React.useState(isExpanded);
  const [showDetails, setShowDetails] = React.useState(false);

  const renderers = useChatToolCallRenderers();
  const renderer = findToolCallRenderer(renderers, toolCall.toolName);
  // A call that only switched its tool set on, without running: a grey
  // step of its own, not the tool's line.
  const switchedOnToolset = toolsetSwitchedOnBy(toolCall.result);
  const { icon, label, suffix } = switchedOnToolset
    ? {
        icon: undefined,
        label: `Loaded the ${switchedOnToolset} tools`,
        suffix: undefined,
      }
    : toolCallSummaryOf(renderers, toolCall);
  const hasError = isFailedToolCall(toolCall);
  const ranAndWorked =
    toolCall.status === 'done' && !hasError && !switchedOnToolset;
  // Red for a failure, grey for a call that only switched its tool set on.
  let lineColor = 'text.primary';
  if (switchedOnToolset) lineColor = 'text.secondary';
  if (hasError) lineColor = 'error.main';
  const resultError = toolCall.error ?? getToolResultError(toolCall.result);
  const safeStringify = (obj: any) => {
    try {
      const seen = new WeakSet();
      return JSON.stringify(
        obj,
        (key, value) => {
          if (typeof value === 'bigint') return value.toString();
          if (typeof value === 'object' && value !== null) {
            if (seen.has(value)) return '[Circular]';
            seen.add(value);
          }
          return value;
        },
        2,
      );
    } catch (e) {
      return `[Unserializable]: ${String(e)}`;
    }
  };

  const rawDetails = React.useMemo(
    () =>
      safeStringify(
        toolCall.result ?? {
          tool: toolCall.toolName,
          arguments: toolCall.args ?? {},
          error: toolCall.error ?? null,
          status: toolCall.status,
        },
      ),
    [toolCall, safeStringify],
  );

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', my: 0 }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.75,
          fontSize: '0.8rem',
          cursor: 'pointer',
          background: hasError ? 'rgba(211, 47, 47, 0.05)' : 'transparent',
          borderRadius: isWorkspaceLook ? 2 : 0.5,
          px: isWorkspaceLook ? 1 : 0.5,
          py: isWorkspaceLook ? 0.5 : 0.25,
          '&:hover': {
            background: hasError ? 'rgba(211, 47, 47, 0.1)' : 'action.hover',
          },
        }}
        onClick={() => setExpanded(!expanded)}
      >
        {expanded ? (
          <KeyboardArrowDownIcon
            fontSize="small"
            sx={{ opacity: 0.5, ml: -0.5, mr: -0.5 }}
          />
        ) : (
          <KeyboardArrowRightIcon
            fontSize="small"
            sx={{ opacity: 0.5, ml: -0.5, mr: -0.5 }}
          />
        )}
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            width: 24,
          }}
        >
          {hasError ? (
            <ErrorOutlineIcon
              fontSize="small"
              sx={{ color: theme.palette.error.main }}
            />
          ) : (
            (icon ?? (
              <HandymanIcon
                fontSize="small"
                sx={{ color: theme.palette.text.secondary }}
              />
            ))
          )}
        </Box>
        <Typography
          variant="body2"
          sx={{
            flexGrow: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            color: lineColor,
            display: 'flex',
            alignItems: 'center',
            gap: 0.5,
          }}
        >
          {label}
          {suffix}
        </Typography>
        {toolCall.status === 'running' && (
          <CircularProgress
            size={12}
            color="inherit"
            sx={{ ml: 1, opacity: 0.7 }}
          />
        )}
        {ranAndWorked && (
          <CheckCircleOutlineIcon
            sx={{
              width: 14,
              height: 14,
              ml: 1,
              color: theme.palette.success.main,
            }}
          />
        )}
      </Box>
      {/* What the call produced, as a component, when someone registered
          one for this tool and this chat. */}
      {ranAndWorked && <ChatToolWidgetSlot call={toolCall} />}
      <Collapse in={expanded}>
        <Box
          sx={{
            p: 1.5,
            pl: 4,
            pt: 0.5,
            fontSize: '0.75rem',
            fontFamily: 'monospace',
            bgcolor: 'background.paper',
            borderRadius: isWorkspaceLook ? 2 : 1,
            mt: 0.5,
            mb: 1,
            borderLeft: `2px solid ${theme.palette.divider}`,
            ml: 2.5,
            overflowX: 'auto',
          }}
        >
          {hasError && resultError && (
            <Box sx={{ color: 'error.main', mb: 1 }}>{resultError}</Box>
          )}

          <Box sx={{ color: 'text.secondary', mb: 0.5, fontWeight: 'bold' }}>
            Arguments:
          </Box>
          <Box
            sx={{
              color: 'text.primary',
              mb: toolCall.result ? 1.5 : 0,
            }}
          >
            {renderArguments(toolCall, renderer)}
          </Box>

          {toolCall.result != null && (
            <>
              <Box
                sx={{ color: 'text.secondary', mb: 0.5, fontWeight: 'bold' }}
              >
                Result:
              </Box>
              <Box
                sx={{
                  color: 'text.primary',
                  display: 'flex',
                  alignItems: 'flex-start',
                  gap: 0.25,
                  cursor: 'pointer',
                }}
                onClick={(e) => {
                  e.stopPropagation();
                  setShowDetails((prev) => !prev);
                }}
              >
                {showDetails ? (
                  <KeyboardArrowUpIcon
                    sx={{
                      fontSize: 16,
                      color: 'text.secondary',
                      flexShrink: 0,
                      mt: 0.05,
                    }}
                  />
                ) : (
                  <KeyboardArrowRightIcon
                    sx={{
                      fontSize: 16,
                      color: 'text.secondary',
                      flexShrink: 0,
                      mt: 0.05,
                    }}
                  />
                )}
                <Box sx={{ minWidth: 0 }}>
                  {renderResult(toolCall, renderer)}
                </Box>
              </Box>
            </>
          )}

          {!renderer?.hideRawResult && (
            <Collapse in={showDetails}>
              <Box
                component="pre"
                sx={{
                  mt: 0.75,
                  mb: 0,
                  p: 1,
                  borderRadius: 1,
                  bgcolor: 'background.default',
                  color: 'text.primary',
                  whiteSpace: 'pre-wrap',
                  wordBreak: 'break-word',
                  maxHeight: 260,
                  overflow: 'auto',
                  fontSize: '0.72rem',
                }}
              >
                {rawDetails}
              </Box>
            </Collapse>
          )}
        </Box>
      </Collapse>
    </Box>
  );
};

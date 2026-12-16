import React from 'react';
import { Box } from '@mui/material';
import type { ChatToolCall, ChatToolCallRenderer } from './contributions/types';

const stringifyToolValue = (value: unknown): string => {
  try {
    const seen = new WeakSet<object>();
    return JSON.stringify(
      value,
      (_key, item) => {
        if (typeof item === 'bigint') return item.toString();
        if (typeof item === 'object' && item !== null) {
          if (seen.has(item)) return '[Circular]';
          seen.add(item);
        }
        return item;
      },
      2,
    );
  } catch (error) {
    return `[Unable to display arguments: ${String(error)}]`;
  }
};

const ToolJson: React.FC<{ value: unknown }> = ({ value }) => (
  <Box
    component="pre"
    sx={{
      m: 0,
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
    {stringifyToolValue(value)}
  </Box>
);

/**
 * What the opened row of a tool call shows under "Arguments": what the
 * tool's renderer gives, or the arguments as JSON.
 */
export const renderArguments = (
  call: ChatToolCall,
  renderer?: ChatToolCallRenderer,
) => {
  const { args } = call;
  if (!args || Object.keys(args).length === 0) {
    return (
      <Box sx={{ fontStyle: 'italic', opacity: 0.7 }}>
        No arguments provided
      </Box>
    );
  }

  const custom = renderer?.renderArguments?.(call);
  if (custom !== undefined) return custom;

  // Tools without a renderer still expose their persisted arguments.
  return <ToolJson value={args} />;
};

/**
 * What the opened row of a tool call shows under "Result": what the tool's
 * renderer gives, or the general display.
 */
export const renderResult = (
  call: ChatToolCall,
  renderer?: ChatToolCallRenderer,
) => {
  const result = call.result as any;
  if (!result) return null;

  try {
    const custom = renderer?.renderResult?.(call);
    if (custom !== undefined) return custom;
  } catch (e) {
    // If the tool's own display fails, fall back safely
    // eslint-disable-next-line no-console
    console.error('Failed to parse tool result for UI rendering', e);
  }

  // Fallback for unknown tools or unhandled structures
  if (typeof result === 'string') {
    const preview = result.length > 180 ? `${result.slice(0, 180)}...` : result;
    return <Box sx={{ whiteSpace: 'pre-wrap' }}>{preview}</Box>;
  }

  if (result && typeof result === 'object') {
    const structuredError = (result as any).error;
    const errorMessage =
      typeof structuredError === 'string'
        ? structuredError
        : structuredError?.message;
    const errorCode =
      structuredError && typeof structuredError === 'object'
        ? structuredError.code
        : undefined;
    const message =
      (result as any).message ||
      (result as any).summary ||
      (errorMessage && errorCode
        ? `${errorCode}: ${errorMessage}`
        : errorMessage) ||
      ((result as any).ok === true || (result as any).success === true
        ? 'Completed successfully'
        : null);

    if (message) {
      return <Box sx={{ whiteSpace: 'pre-wrap' }}>{String(message)}</Box>;
    }

    const keys = Object.keys(result);
    return (
      <Box sx={{ fontStyle: 'italic', opacity: 0.75 }}>
        Result available{keys.length > 0 ? ` (${keys.length} fields)` : ''}
      </Box>
    );
  }

  return (
    <Box sx={{ fontStyle: 'italic', opacity: 0.75 }}>Result available</Box>
  );
};

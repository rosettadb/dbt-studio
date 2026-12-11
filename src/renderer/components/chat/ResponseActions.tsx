import React from 'react';
import { Box, Tooltip, IconButton, Typography } from '@mui/material';
import { ContentCopy, DeleteOutline, Check } from '@mui/icons-material';
import { FeedbackButtons } from './FeedbackButtons';
import { formatRunDuration } from './RunDuration';
import {
  useChatContext,
  useChatMessageActions,
  visibleIn,
} from './contributions';

interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

interface ResponseActionsProps {
  content: string;
  role?: string;
  messageId: number;
  isStreaming: boolean;
  onDelete?: () => void;
  tokenUsage?: TokenUsage | null;
  showTokenCount?: boolean;
  /** How long the run behind the answer took; shown as "Worked for ...". */
  runDurationMs?: number;
}

export const ResponseActions: React.FC<ResponseActionsProps> = ({
  content,
  role,
  messageId,
  isStreaming,
  onDelete,
  tokenUsage,
  showTokenCount,
  runDurationMs,
}) => {
  const [copied, setCopied] = React.useState(false);
  const chatContext = useChatContext();
  const messageActions = useChatMessageActions();

  const handleCopy = () => {
    navigator.clipboard.writeText(content);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  if (isStreaming) return null;

  const workedFor =
    typeof runDurationMs === 'number'
      ? `Worked for ${formatRunDuration(runDurationMs)}`
      : '';
  const tokenText =
    showTokenCount && tokenUsage
      ? `${tokenUsage.totalTokens} tokens (${tokenUsage.promptTokens} in / ${tokenUsage.completionTokens} out)`
      : '';

  return (
    <Box
      sx={{
        display: 'flex',
        justifyContent: 'space-between',
        alignItems: 'center',
        mt: 0.25,
        minHeight: 20,
        opacity: 0.6,
        transition: 'opacity 0.2s',
        '&:hover': { opacity: 1 },
      }}
    >
      {/* Left side, on assistant messages: how long the run took, and the
          token usage when it is switched on and known */}
      {role === 'assistant' && (workedFor || tokenText) ? (
        <Typography
          variant="caption"
          sx={{ fontSize: '11px', color: 'text.disabled' }}
        >
          {workedFor}
          {workedFor && tokenText ? ' · ' : ''}
          {tokenText}
        </Typography>
      ) : (
        <Box />
      )}

      {/* Actions — right side */}
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
        <Tooltip title={copied ? 'Copied' : 'Copy'}>
          <IconButton
            size="small"
            onClick={handleCopy}
            sx={{ width: 20, height: 20 }}
          >
            {copied ? (
              <Check sx={{ fontSize: 12, color: 'success.main' }} />
            ) : (
              <ContentCopy sx={{ fontSize: 12 }} />
            )}
          </IconButton>
        </Tooltip>
        <FeedbackButtons messageId={messageId} />
        {/* What Studio and extensions add under an assistant message */}
        {role === 'assistant' &&
          visibleIn(messageActions, chatContext).map((action) => (
            <action.Component
              key={action.id}
              // eslint-disable-next-line react/jsx-props-no-spreading
              {...chatContext}
              messageId={messageId}
              content={content}
            />
          ))}
        {onDelete && (
          <Tooltip title="Delete">
            <IconButton
              size="small"
              onClick={onDelete}
              sx={{ width: 20, height: 20 }}
            >
              <DeleteOutline sx={{ fontSize: 12 }} />
            </IconButton>
          </Tooltip>
        )}
      </Box>
    </Box>
  );
};

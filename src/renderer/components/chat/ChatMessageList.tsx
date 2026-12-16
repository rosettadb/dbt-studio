import React from 'react';
import {
  Box,
  Typography,
  Stack,
  Divider,
  CircularProgress,
  Button,
} from '@mui/material';
import ChatIcon from '@mui/icons-material/Chat';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import TipsAndUpdatesIcon from '@mui/icons-material/TipsAndUpdates';
import ExploreIcon from '@mui/icons-material/Explore';
import { useGetChatMessagesWithContext } from '../../controllers/chat.controller';
import { useGetAISettings } from '../../controllers/aiSettings.controller';
import { MessageRenderer } from './MessageRenderer';
import { ToolCallRow } from './ToolCallRow';
import { TerminalConfirmBanner } from './TerminalConfirmBanner';
import { AgentErrorAlert } from './AgentErrorAlert';
import { RunElapsed } from './RunDuration';
import { useChatLook } from './chatLook';
import { subscribeToContextCompacted } from '../../services/agentEvents.service';
import { useChatScope, type ChatEmptyState } from './contributions';
import { WorkspaceEmptyState } from './WorkspaceEmptyState';
import type {
  AgentStreamState,
  ToolCallContentPart,
} from '../../hooks/useAgentStream';

interface TokenUsage {
  promptTokens: number;
  completionTokens: number;
  totalTokens: number;
}

interface ChatMessageListProps {
  sessionId?: number;
  lastUsage?: TokenUsage | null;
  streamState?: AgentStreamState;
  isAgentRunning?: boolean;
  scope?: string;
  onConfirmTerminal?: (allow: boolean, remember?: boolean) => void;
  onClearError?: () => void;
  onOpenFile?: (path: string) => void;
  projectMemoryPrompt?: {
    fileName: string;
    disabled: boolean;
    onAccept: () => void;
    onDecline: () => void;
  };
}

/** The width of the conversation column in the AI workspace. */
const WORKSPACE_MESSAGE_COLUMN = 1040;

/** The empty chat of the project screen, and of a scope without its own. */
const DEFAULT_EMPTY_STATE: ChatEmptyState = {
  title: 'dbt Agent Ready',
  subtitle:
    'Use the dbt agent to plan, write, and improve models with project context.',
  bullets: [
    {
      text: 'Create or refactor dbt models and tests',
      icon: AccountTreeIcon,
    },
    {
      text: 'Explain lineage and transformation intent',
      icon: ExploreIcon,
    },
    {
      text: 'Suggest best-practice project improvements',
      icon: TipsAndUpdatesIcon,
    },
  ],
};

export const ChatMessageList: React.FC<ChatMessageListProps> = ({
  sessionId,
  lastUsage,
  streamState,
  isAgentRunning,
  scope = 'project',
  onConfirmTerminal,
  onClearError,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  onOpenFile,
  projectMemoryPrompt,
}) => {
  const { data: messages = [], isLoading } =
    useGetChatMessagesWithContext(sessionId);
  const { data: aiSettings } = useGetAISettings();
  // The AI workspace shows the same list with larger type.
  const isWorkspaceLook = useChatLook() === 'workspace';
  const containerRef = React.useRef<HTMLDivElement | null>(null);
  const bottomRef = React.useRef<HTMLDivElement | null>(null);
  const projectMemoryAssistantRole = 'assistant' as const;

  // Track whether auto-compaction fired during this session
  const [compactionInfo, setCompactionInfo] = React.useState<{
    messagesSummarized: number;
    coversUpToMessageId: number;
  } | null>(null);

  // Reset compaction divider when session changes
  React.useEffect(() => {
    setCompactionInfo(null);
  }, [sessionId]);

  // Subscribe to compaction events (FE-03 compliant — service layer, not raw ipcRenderer)
  React.useEffect(() => {
    if (!sessionId) return undefined;
    const unsub = subscribeToContextCompacted((data) => {
      if (data.conversationId !== sessionId) return;
      setCompactionInfo({
        messagesSummarized: data.messagesSummarized,
        coversUpToMessageId: data.coversUpToMessageId,
      });
    });
    return unsub;
  }, [sessionId]);

  const autoScroll = aiSettings?.chat?.autoScrollToLatest ?? true;
  const hasPersistedCompaction = React.useMemo(
    () =>
      messages.some(
        (m) => m.role === 'system' && (m.metadata as any)?.compacted,
      ),
    [messages],
  );
  const inlineCompactionDividerIndex = React.useMemo(() => {
    if (!compactionInfo || hasPersistedCompaction || messages.length === 0) {
      return -1;
    }

    const firstActiveMessageIndex = messages.findIndex(
      (m) => m.id > compactionInfo.coversUpToMessageId,
    );

    return firstActiveMessageIndex === -1 ? 0 : firstActiveMessageIndex;
  }, [compactionInfo, hasPersistedCompaction, messages]);

  // Helper to scroll to bottom
  type ScrollBehaviorType = 'auto' | 'smooth';
  const scrollToBottom = React.useCallback(
    (behavior: ScrollBehaviorType = 'smooth') => {
      if (!autoScroll) return;
      if (bottomRef.current) {
        bottomRef.current.scrollIntoView({ behavior, block: 'end' });
      } else if (containerRef.current) {
        containerRef.current.scrollTop = containerRef.current.scrollHeight;
      }
    },
    [autoScroll],
  );

  // Derive a key that changes when the last message content grows during streaming
  const lastMessageContentKey = React.useMemo(() => {
    if (isAgentRunning && streamState?.contentParts.length) {
      return `streaming:${streamState.contentParts.length}:${streamState.currentText.length}`;
    }
    if (!messages || messages.length === 0) return '';
    const last = messages[messages.length - 1];
    return `${last.id}:${last.content?.length ?? 0}`;
  }, [
    messages,
    isAgentRunning,
    streamState?.contentParts.length,
    streamState?.currentText.length,
  ]);

  // Auto-scroll to bottom on new messages, session changes, and when the last
  // message content updates during streaming
  React.useEffect(() => {
    scrollToBottom('smooth');
  }, [
    messages.length,
    sessionId,
    lastMessageContentKey,
    scrollToBottom,
    streamState?.pendingConfirm,
    Boolean(projectMemoryPrompt),
  ]);

  // Keep scrolled to bottom on container resize (layout changes)
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => {
      // Use instant jump to avoid jitter on continuous resizing
      scrollToBottom('auto');
    });
    ro.observe(el);
    return () => {
      ro.disconnect();
    };
  }, [scrollToBottom]);

  // What an empty chat says comes from whoever owns the scope.
  const emptyState = useChatScope(scope)?.emptyState ?? DEFAULT_EMPTY_STATE;

  if (!sessionId) {
    return (
      <Box
        sx={{
          flex: 1,
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          p: 2,
          backgroundColor: 'background.paper',
        }}
      >
        <Stack alignItems="center" spacing={1.25}>
          <ChatIcon sx={{ fontSize: 36, color: 'text.disabled' }} />
          <Typography variant="body1" color="text.secondary" align="center">
            Start a conversation
          </Typography>
          <Typography
            variant="caption"
            color="text.disabled"
            align="center"
            sx={{ maxWidth: 280 }}
          >
            Ask questions about your dbt project, get help with SQL, or discuss
            your data models.
          </Typography>
        </Stack>
      </Box>
    );
  }

  return (
    <Box
      ref={containerRef}
      sx={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        py: 0.5,
        pb: 0.5,
        overflowY: 'auto',
        gap: 1,
        backgroundColor: 'background.paper',
        // In the AI workspace the list scrolls over the whole pane (its
        // scrollbar at the pane's edge) and the conversation keeps a
        // readable column in the middle of it.
        ...(isWorkspaceLook
          ? {
              '& > *': {
                width: '100%',
                maxWidth: WORKSPACE_MESSAGE_COLUMN,
                alignSelf: 'center',
                boxSizing: 'border-box',
              },
              scrollbarWidth: 'thin',
              '&::-webkit-scrollbar': { width: 10 },
              '&::-webkit-scrollbar-track': { background: 'transparent' },
              '&::-webkit-scrollbar-thumb': {
                backgroundColor: 'action.disabled',
                borderRadius: 999,
                border: '3px solid transparent',
                backgroundClip: 'content-box',
              },
            }
          : null),
      }}
    >
      {isLoading && (
        <Typography variant="caption" color="text.disabled">
          Loading messages...
        </Typography>
      )}
      {!isLoading &&
      messages.length === 0 &&
      !isAgentRunning &&
      !projectMemoryPrompt ? (
        <>
          {isWorkspaceLook && <WorkspaceEmptyState emptyState={emptyState} />}
          {!isWorkspaceLook && (
            <Box
              sx={{
                flex: 1,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                px: 3,
                textAlign: 'center',
              }}
            >
              <Stack
                spacing={isWorkspaceLook ? 1.5 : 1}
                sx={{
                  maxWidth: isWorkspaceLook ? 520 : 420,
                  alignItems: 'center',
                }}
              >
                <Typography
                  variant="body2"
                  sx={{
                    fontWeight: 600,
                    color: 'text.primary',
                    ...(isWorkspaceLook ? { fontSize: 22 } : null),
                  }}
                >
                  {emptyState.title}
                </Typography>
                <Typography
                  variant="caption"
                  sx={{
                    color: 'text.secondary',
                    lineHeight: 1.5,
                    ...(isWorkspaceLook ? { fontSize: 13.5 } : null),
                  }}
                >
                  {emptyState.subtitle}
                </Typography>
                <Stack
                  spacing={0.75}
                  sx={{
                    alignItems: 'flex-start',
                    ...(isWorkspaceLook
                      ? { '& .MuiTypography-caption': { fontSize: 13 } }
                      : null),
                  }}
                >
                  {emptyState.bullets.map((item) => (
                    <Box
                      key={item.text}
                      sx={{
                        display: 'flex',
                        alignItems: 'center',
                        gap: 1,
                        color: 'text.secondary',
                        textAlign: 'left',
                      }}
                    >
                      <Box
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          color: 'primary.main',
                          opacity: 0.8,
                        }}
                      >
                        <item.icon sx={{ fontSize: '0.9rem' }} />
                      </Box>
                      <Typography variant="caption" sx={{ lineHeight: 1.45 }}>
                        {item.text}
                      </Typography>
                    </Box>
                  ))}
                </Stack>
              </Stack>
            </Box>
          )}
        </>
      ) : (
        <Stack
          spacing={0.25}
          sx={{
            minWidth: 0,
            overflowX: 'hidden',
            // In the AI workspace the list keeps its full height, so the
            // pane around it scrolls (scrollbar at the pane's edge) and not
            // this column: `overflowX: hidden` would let it scroll itself.
            ...(isWorkspaceLook ? { flexShrink: 0 } : null),
            px: 1.5,
            pb: '50px',
            // Larger type in the AI workspace. The markdown parts set
            // their size inline, hence the `!important`.
            ...(isWorkspaceLook
              ? {
                  pt: 1.5,
                  // New messages ease in.
                  '@keyframes chatMessageIn': {
                    from: { opacity: 0, transform: 'translateY(4px)' },
                    to: { opacity: 1, transform: 'none' },
                  },
                  '& > *': { animation: 'chatMessageIn 0.28s ease-out' },
                  '& .markdown-content': {
                    '& p, & li, & ul, & ol': {
                      fontSize: '14px !important',
                      lineHeight: '1.65 !important',
                    },
                    // A little air between paragraphs and lists.
                    '& p:not(:last-child)': { marginBottom: '10px !important' },
                    '& ul, & ol': {
                      margin: '8px 0 !important',
                      paddingLeft: '22px !important',
                      listStylePosition: 'outside !important',
                    },
                    '& li': { margin: '4px 0 !important', paddingLeft: '2px' },
                    '& li::marker': { color: 'text.disabled' },
                    // Headings: a touch larger, with room above them.
                    '& h1, & h2, & h3, & h4, & h5, & h6': {
                      fontWeight: '650 !important',
                      letterSpacing: '-0.01em',
                      margin: '18px 0 6px !important',
                      lineHeight: 1.35,
                    },
                    '& > :first-child, & > :first-child > :first-child': {
                      marginTop: '0 !important',
                    },
                    '& h1': { fontSize: '1.3rem !important' },
                    '& h2': { fontSize: '1.15rem !important' },
                    '& h3': { fontSize: '1.02rem !important' },
                    '& h4, & h5, & h6': { fontSize: '0.92rem !important' },
                    // Inline code: a soft grey pill, not red text.
                    '& code.inline-code': {
                      fontFamily:
                        'ui-monospace, SFMono-Regular, Menlo, monospace !important',
                      fontSize: '12.5px !important',
                      fontWeight: '500 !important',
                      color: (theme: any) =>
                        `${theme.palette.text.primary} !important`,
                      padding: '1px 6px !important',
                      borderRadius: '6px !important',
                      border: '1px solid',
                      borderColor: (theme: any) =>
                        theme.palette.mode === 'dark'
                          ? 'rgba(255, 255, 255, 0.08)'
                          : 'rgba(16, 24, 40, 0.08)',
                    },
                    '& a': {
                      color: 'primary.main',
                      textUnderlineOffset: '3px',
                      textDecorationThickness: '1px',
                    },
                    '& blockquote': {
                      margin: '10px 0',
                      padding: '2px 0 2px 14px',
                      borderLeft: '3px solid',
                      borderColor: 'divider',
                      color: 'text.secondary',
                    },
                    '& hr': {
                      border: 0,
                      height: '1px',
                      margin: '18px 0',
                      bgcolor: 'divider',
                    },
                    // Tables: a soft rounded frame, quiet header row.
                    '& table': {
                      borderCollapse: 'separate',
                      borderSpacing: 0,
                      margin: '10px 0',
                      fontSize: '13px',
                      border: '1px solid',
                      borderColor: 'divider',
                      borderRadius: '10px',
                      overflow: 'hidden',
                    },
                    '& th': {
                      fontWeight: 600,
                      textAlign: 'left',
                      color: 'text.secondary',
                      bgcolor: 'action.hover',
                    },
                    '& th, & td': {
                      padding: '7px 12px',
                      borderBottom: '1px solid',
                      borderColor: 'divider',
                    },
                    '& tr:last-child td': { borderBottom: 0 },
                  },
                }
              : null),
          }}
        >
          {messages.map((m, index) => {
            const showInlineCompactionDivider =
              index === inlineCompactionDividerIndex;

            if (m.role === 'system' && (m.metadata as any)?.compacted) {
              const summarizedCount =
                (m.metadata as any)?.summarizedMessageCount ??
                compactionInfo?.messagesSummarized;
              return (
                <Box
                  key={m.id}
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    my: 0.5,
                    opacity: 0.55,
                  }}
                >
                  <Divider sx={{ flex: 1 }} />
                  <Typography
                    variant="caption"
                    sx={{
                      mx: 1.5,
                      color: 'text.disabled',
                      fontSize: '0.65rem',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    Earlier conversation summarized
                    {summarizedCount ? ` (${summarizedCount} messages)` : ''}
                  </Typography>
                  <Divider sx={{ flex: 1 }} />
                </Box>
              );
            }

            const isLastMessage = index === messages.length - 1;
            const persistedUsage =
              m.metadata?.promptTokens ||
              m.metadata?.completionTokens ||
              m.metadata?.totalTokens
                ? {
                    promptTokens: m.metadata?.promptTokens ?? 0,
                    completionTokens: m.metadata?.completionTokens ?? 0,
                    totalTokens: m.metadata?.totalTokens ?? 0,
                  }
                : null;
            return (
              <React.Fragment key={m.id}>
                {showInlineCompactionDivider && (
                  <Box
                    sx={{
                      display: 'flex',
                      alignItems: 'center',
                      my: 0.5,
                      opacity: 0.55,
                    }}
                  >
                    <Divider sx={{ flex: 1 }} />
                    <Typography
                      variant="caption"
                      sx={{
                        mx: 1.5,
                        color: 'text.disabled',
                        fontSize: '0.65rem',
                        whiteSpace: 'nowrap',
                      }}
                    >
                      Earlier conversation summarized (
                      {compactionInfo?.messagesSummarized} messages)
                    </Typography>
                    <Divider sx={{ flex: 1 }} />
                  </Box>
                )}
                <MessageRenderer
                  messageId={m.id}
                  content={m.content || ''}
                  role={m.role}
                  contextItems={m.contextItems}
                  imageAttachments={(m as any).imageAttachments}
                  toolCalls={m.toolCalls?.length > 0 ? m.toolCalls : undefined}
                  reasoning={
                    (m as any).reasoning ||
                    (m.thinkingContent
                      ? { text: m.thinkingContent }
                      : undefined)
                  }
                  isStreaming={false}
                  tokenUsage={
                    persistedUsage ||
                    (isLastMessage && m.role === 'assistant' ? lastUsage : null)
                  }
                  showTokenCount={aiSettings?.chat?.showTokenCount}
                  orderedParts={m.metadata?.orderedParts}
                  runDurationMs={
                    m.role === 'assistant' &&
                    typeof m.metadata?.durationMs === 'number'
                      ? m.metadata.durationMs
                      : undefined
                  }
                />
              </React.Fragment>
            );
          })}

          {projectMemoryPrompt && (
            <Box sx={{ mt: 0.5 }}>
              <MessageRenderer
                messageId={-2}
                role={projectMemoryAssistantRole}
                content={`I don't see an \`${projectMemoryPrompt.fileName}\` file in this project. Would you like me to create Project Memory with starter project conventions and AI instructions?`}
                isStreaming={false}
              />
              <Stack
                direction="row"
                spacing={1}
                sx={{ pl: 0.5, pt: 0.25, pb: 0.75 }}
              >
                <Button
                  variant="text"
                  size="small"
                  color="inherit"
                  onClick={projectMemoryPrompt.onDecline}
                  disabled={projectMemoryPrompt.disabled}
                >
                  No thanks
                </Button>
                <Button
                  variant="outlined"
                  size="small"
                  onClick={projectMemoryPrompt.onAccept}
                  disabled={projectMemoryPrompt.disabled}
                >
                  Create {projectMemoryPrompt.fileName}
                </Button>
              </Stack>
            </Box>
          )}

          {/* Live interleaved stream — text parts + tool-call parts in arrival order */}
          {(streamState?.contentParts.length ?? 0) > 0 &&
            (() => {
              // Hide once the run is fully persisted (DB message with tool calls loaded)
              const lastMsg = messages[messages.length - 1];
              const alreadyPersisted =
                !isAgentRunning &&
                lastMsg?.role === 'assistant' &&
                lastMsg?.toolCalls?.length > 0;
              if (alreadyPersisted) return null;

              return (
                <Box sx={{ mt: 0.25 }}>
                  {streamState!.contentParts.map((part, idx) => {
                    if (part.type === 'text') {
                      // Only render non-empty text parts
                      if (!part.text) return null;
                      const assistantRole = 'assistant' as const;
                      return (
                        <MessageRenderer
                          // eslint-disable-next-line react/no-array-index-key
                          key={`live-text-${idx}`}
                          messageId={-1}
                          role={assistantRole}
                          content={part.text}
                          isStreaming={!!isAgentRunning}
                        />
                      );
                    }
                    // tool-call part
                    const tc = part as ToolCallContentPart;
                    return (
                      <ToolCallRow
                        key={tc.toolCallId}
                        toolCall={{
                          id: tc.toolCallId,
                          toolName: tc.toolName,
                          args: tc.args,
                          result: tc.result,
                          error: tc.error,
                          status: tc.status,
                          durationMs: tc.durationMs,
                        }}
                      />
                    );
                  })}
                </Box>
              );
            })()}

          {/* Terminal confirmation banner — below the streaming text */}
          {streamState?.pendingConfirm && onConfirmTerminal && (
            <TerminalConfirmBanner
              request={streamState.pendingConfirm}
              onAllow={() => onConfirmTerminal(true)}
              onDeny={() => onConfirmTerminal(false)}
              onAllowForChat={() => onConfirmTerminal(true, true)}
            />
          )}

          {/* Agent error alert */}
          {streamState?.error && onClearError && (
            <AgentErrorAlert
              error={streamState.error}
              onDismiss={onClearError}
            />
          )}

          {/* Global persistent Working... — visible throughout the entire generation cycle.
            Appears below all tool calls, TerminalGate, and error banners.
            Disappears only when generation fully stops. */}
          {isAgentRunning && !streamState?.error && (
            <Box
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.75,
                px: 0.5,
                py: 0.75,
                color: 'text.disabled',
              }}
            >
              <CircularProgress
                size={10}
                color="inherit"
                sx={{ opacity: 0.6 }}
              />
              <Typography
                variant="caption"
                sx={{
                  color: 'text.secondary',
                  fontSize: isWorkspaceLook ? '0.82rem' : '0.72rem',
                  fontStyle: 'italic',
                  '@keyframes workingPulse': {
                    '0%, 100%': { opacity: 0.45 },
                    '50%': { opacity: 1 },
                  },
                  animation: 'workingPulse 1.6s ease-in-out infinite',
                }}
              >
                {streamState?.pendingConfirm
                  ? 'Waiting for user input'
                  : 'Working'}
              </Typography>
              {/* Since the message was sent; it keeps counting while the
                  chat is off screen and while a prompt waits. */}
              {streamState?.startedAt ? (
                <Typography
                  variant="caption"
                  aria-label="Time since the message was sent"
                  sx={{
                    color: 'text.secondary',
                    fontSize: isWorkspaceLook ? '0.82rem' : '0.72rem',
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  <RunElapsed startedAt={streamState.startedAt} />
                </Typography>
              ) : null}
              {!streamState?.pendingConfirm &&
                [0, 1, 2].map((i) => (
                  <Box
                    key={i}
                    sx={{
                      width: 3,
                      height: 3,
                      borderRadius: '50%',
                      bgcolor: 'text.disabled',
                      '@keyframes workingDot': {
                        '0%, 80%, 100%': {
                          transform: 'scale(0.6)',
                          opacity: 0.35,
                        },
                        '40%': { transform: 'scale(1)', opacity: 0.85 },
                      },
                      animation: `workingDot 1.2s ease-in-out ${i * 0.2}s infinite`,
                    }}
                  />
                ))}
            </Box>
          )}

          <div ref={bottomRef} />
        </Stack>
      )}
    </Box>
  );
};

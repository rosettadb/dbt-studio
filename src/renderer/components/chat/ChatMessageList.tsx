import React from 'react';
import {
  Box,
  Typography,
  Stack,
  Divider,
  Button,
  Fade,
  IconButton,
} from '@mui/material';
import ArrowDownwardIcon from '@mui/icons-material/ArrowDownward';
import ChatIcon from '@mui/icons-material/Chat';
import AccountTreeIcon from '@mui/icons-material/AccountTree';
import TipsAndUpdatesIcon from '@mui/icons-material/TipsAndUpdates';
import ExploreIcon from '@mui/icons-material/Explore';
import { useGetChatMessagesWithContext } from '../../controllers/chat.controller';
import { useGetAISettings } from '../../controllers/aiSettings.controller';
import { MessageRenderer } from './MessageRenderer';
import { ChatToolCallGroup, segmentsOfAnswer } from './ChatToolCallGroup';
import { TerminalConfirmBanner } from './TerminalConfirmBanner';
import { AgentErrorAlert } from './AgentErrorAlert';
import { RunElapsed } from './RunDuration';
import { WorkingLogo } from './WorkingLogo';
import { useChatLook, WORKSPACE_COLUMN_WIDTH } from './chatLook';
import { subscribeToContextCompacted } from '../../services/agentEvents.service';
import { useChatScope, type ChatEmptyState } from './contributions';
import type { AgentStreamState } from '../../hooks/useAgentStream';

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
  projectMemoryPrompt?: {
    fileName: string;
    disabled: boolean;
    onAccept: () => void;
    onDecline: () => void;
  };
}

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

/** How close to the end still counts as being at the bottom. */
const FOLLOW_DISTANCE_PX = 48;

/** How long after the user's own scroll input a move up counts as theirs. */
const USER_SCROLL_WINDOW_MS = 1000;
const SCROLL_UP_KEYS = ['ArrowUp', 'PageUp', 'Home'];

const MessageList: React.FC<ChatMessageListProps> = ({
  sessionId,
  lastUsage,
  streamState,
  isAgentRunning,
  scope = 'project',
  onConfirmTerminal,
  onClearError,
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

  // The chat follows new words only while the user is at the bottom: once
  // they scroll up to read, it stays put and the jump button shows.
  const [isFollowing, setIsFollowing] = React.useState(true);
  const isFollowingRef = React.useRef(true);
  const lastScrollTopRef = React.useRef(0);
  // Only the user stops the following. The browser also moves the chat up
  // a little, to keep what is in view in place when something above it
  // folds up, and that must not count.
  const userScrolledAtRef = React.useRef(0);
  const isDraggingScrollbarRef = React.useRef(false);
  const setFollowing = React.useCallback((next: boolean) => {
    isFollowingRef.current = next;
    setIsFollowing(next);
  }, []);

  // A new conversation starts at its end.
  React.useEffect(() => {
    lastScrollTopRef.current = 0;
    setFollowing(true);
  }, [sessionId, setFollowing]);

  const handleScroll = (event: React.UIEvent<HTMLDivElement>) => {
    const el = event.currentTarget;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    const isUserScroll =
      isDraggingScrollbarRef.current ||
      Date.now() - userScrolledAtRef.current < USER_SCROLL_WINDOW_MS;
    if (distanceFromBottom <= FOLLOW_DISTANCE_PX) {
      setFollowing(true);
    } else if (isUserScroll && el.scrollTop < lastScrollTopRef.current) {
      setFollowing(false);
    }
    lastScrollTopRef.current = el.scrollTop;
  };

  const markUserScroll = () => {
    userScrolledAtRef.current = Date.now();
  };

  const handleWheel = (event: React.WheelEvent<HTMLDivElement>) => {
    if (event.deltaY < 0) markUserScroll();
  };

  const handleKeyDown = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (SCROLL_UP_KEYS.includes(event.key)) markUserScroll();
  };

  // A finger moving over the messages scrolls them; whether up or down is
  // told by the scroll itself.
  const handleTouchMove = () => markUserScroll();

  const handlePointerDown = (event: React.PointerEvent<HTMLDivElement>) => {
    // On the scrollbar: the list itself, not a message in it.
    if (event.target !== event.currentTarget) return;
    isDraggingScrollbarRef.current = true;
    window.addEventListener(
      'pointerup',
      () => {
        isDraggingScrollbarRef.current = false;
      },
      { once: true },
    );
  };

  const jumpToBottom = () => {
    setFollowing(true);
    bottomRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  };

  // Helper to scroll to bottom
  type ScrollBehaviorType = 'auto' | 'smooth';
  const scrollToBottom = React.useCallback(
    (behavior: ScrollBehaviorType = 'smooth') => {
      if (!autoScroll || !isFollowingRef.current) return;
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

  // Keep scrolled to bottom when the chat area changes size, and when the
  // conversation grows without new words: a tool card that fills in, a
  // result that shows.
  const [contentEl, setContentEl] = React.useState<HTMLDivElement | null>(null);
  React.useEffect(() => {
    const el = containerRef.current;
    if (!el) return undefined;
    const ro = new ResizeObserver(() => {
      // Use instant jump to avoid jitter on continuous resizing
      scrollToBottom('auto');
    });
    ro.observe(el);
    if (contentEl) ro.observe(contentEl);
    return () => {
      ro.disconnect();
    };
  }, [scrollToBottom, contentEl]);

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
          backgroundColor: isWorkspaceLook ? 'transparent' : 'background.paper',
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
      onScroll={handleScroll}
      onWheel={handleWheel}
      onTouchMove={handleTouchMove}
      onKeyDown={handleKeyDown}
      onPointerDown={handlePointerDown}
      sx={{
        flex: 1,
        minHeight: 0,
        display: 'flex',
        flexDirection: 'column',
        py: 0.5,
        pb: 0.5,
        overflowY: 'auto',
        ...(isWorkspaceLook
          ? {
              // It goes on behind the input, so the scrollbar reaches the
              // bottom of the window. The end of the chat is above the input.
              pb: 'calc(var(--chat-input-height, 0px) + 4px)',
              // Scrolled to the end, the last line stays this far above it.
              scrollPaddingBottom: 'calc(var(--chat-input-height, 0px) + 24px)',
              // As much room on the left as the scrollbar takes on the
              // right, so the messages stay in line with the input.
              scrollbarGutter: 'stable both-edges',
            }
          : null),
        gap: 1,
        backgroundColor: isWorkspaceLook ? 'transparent' : 'background.paper',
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
            sx={{ maxWidth: isWorkspaceLook ? 520 : 420, alignItems: 'center' }}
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
      ) : (
        <Stack
          ref={setContentEl}
          spacing={0.25}
          sx={{
            minWidth: 0,
            // Never scrolls itself: the whole chat area does, which the
            // jump button and the following listen to.
            overflowX: 'clip',
            flexShrink: 0,
            px: 1.5,
            pb: '50px',
            // Larger type in the AI workspace. The markdown parts set
            // their size inline, hence the `!important`.
            ...(isWorkspaceLook
              ? {
                  width: '100%',
                  maxWidth: WORKSPACE_COLUMN_WIDTH,
                  alignSelf: 'center',
                  boxSizing: 'border-box',
                  pt: 1.5,
                  '& .markdown-content': {
                    '& p, & li, & ul, & ol': {
                      fontSize: '14px !important',
                      lineHeight: '1.6 !important',
                    },
                    '& h1': { fontSize: '1.25rem !important' },
                    '& h2': { fontSize: '1.1rem !important' },
                    '& h3': { fontSize: '1rem !important' },
                    '& h4, & h5, & h6': { fontSize: '0.9rem !important' },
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

              const segments = segmentsOfAnswer(streamState!.contentParts);
              return (
                <Box sx={{ mt: 0.25 }}>
                  {segments.map((segment, index) => {
                    if (segment.type === 'text') {
                      const assistantRole = 'assistant' as const;
                      return (
                        <MessageRenderer
                          key={`live-${segment.key}`}
                          messageId={-1}
                          role={assistantRole}
                          content={segment.text}
                          isStreaming={!!isAgentRunning}
                        />
                      );
                    }
                    return (
                      <ChatToolCallGroup
                        key={segment.key}
                        isActive={
                          !!isAgentRunning && index === segments.length - 1
                        }
                        calls={segment.calls.map((call) => ({
                          id: call.toolCallId,
                          toolName: call.toolName,
                          args: call.args,
                          result: call.result,
                          error: call.error,
                          status: call.status,
                          durationMs: call.durationMs,
                        }))}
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
              <WorkingLogo isPaused={Boolean(streamState?.pendingConfirm)} />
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
      {/* Stays at the bottom of the view, above the input in the workspace. */}
      <Box
        sx={{
          position: 'sticky',
          // Measured from above the list's bottom padding, which in the
          // workspace is already the input's height.
          bottom: 12,
          alignSelf: 'center',
          width: 0,
          height: 0,
          // Takes back the gap above it, so it adds no room to scroll.
          mt: -1,
          zIndex: 3,
        }}
      >
        <Fade in={!isFollowing}>
          <IconButton
            aria-label="Jump to the latest message"
            onClick={jumpToBottom}
            sx={{
              position: 'absolute',
              bottom: 0,
              left: '50%',
              transform: 'translateX(-50%)',
              width: 32,
              height: 32,
              border: '1px solid',
              borderColor: 'divider',
              bgcolor: 'background.paper',
              color: 'text.primary',
              boxShadow: 2,
              '&:hover': {
                bgcolor: 'background.paper',
                borderColor: 'text.secondary',
              },
            }}
          >
            <ArrowDownwardIcon sx={{ fontSize: 18 }} />
            {isAgentRunning && !isFollowing && (
              // Turns while the assistant is still writing below, inside a
              // frame that cuts off its turning corners: they would make
              // the chat taller and shorter, its scrollbar come and go.
              <Box
                component="span"
                aria-hidden
                sx={{
                  position: 'absolute',
                  inset: -3,
                  borderRadius: '50%',
                  overflow: 'hidden',
                  pointerEvents: 'none',
                }}
              >
                <Box
                  component="span"
                  sx={{
                    position: 'absolute',
                    inset: 0,
                    borderRadius: '50%',
                    border: '2px solid transparent',
                    borderTopColor: 'text.secondary',
                    '@keyframes jumpToBottomSpin': {
                      to: { transform: 'rotate(360deg)' },
                    },
                    animation: 'jumpToBottomSpin 1s linear infinite',
                  }}
                />
              </Box>
            )}
          </IconButton>
        </Fade>
      </Box>
    </Box>
  );
};

/**
 * Drawn again only when the conversation changes: the chat around it changes
 * several times when a side panel opens, which a long conversation would make
 * slow.
 */
export const ChatMessageList = React.memo(MessageList);

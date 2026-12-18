import React from 'react';
import styled from '@mui/material/styles/styled';
import { useTheme } from '@mui/material/styles';
import Box from '@mui/material/Box';
import IconButton from '@mui/material/IconButton';
import Tooltip from '@mui/material/Tooltip';
import Typography from '@mui/material/Typography';
import Markdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import rehypeHighlight from 'rehype-highlight';
import 'highlight.js/styles/github-dark.css';
import {
  ContentCopy,
  UploadFile,
  ExpandMore,
  Terminal,
  ImageOutlined,
} from '@mui/icons-material';
import Collapse from '@mui/material/Collapse';
import { useSaveFileContent } from '../../controllers';
import { useTabs } from '../../context/TabsProvider';

import { takeSendOrigin } from './sendOrigin';
import { ToggleSection } from './ToggleSection';
import { ContextItemRow } from './ContextItemRow';
import { ThinkingRow } from './ThinkingRow';
import { ResponseActions } from './ResponseActions';
import { AgentStepBlock } from './AgentStepBlock';
import { ChatToolCallGroup, segmentsOfAnswer } from './ChatToolCallGroup';
import { ImageLightbox } from './ImageLightbox';
import { isVisibleUserContextItem } from './userContextVisibility';
import { detectCodeBlockMeta } from './codeBlockMeta';
import { useChatLook } from './chatLook';
import {
  findCodeBlockRenderer,
  useChatCodeBlockRenderers,
  useChatContext,
} from './contributions';
import { previewChatImage } from '../../services/agent.service';
import type {
  AgentStep,
  ToolCallState,
  StreamContentPart,
} from '../../hooks/useAgentStream';

// ---------------------------------------------------------------------------
// MessageImageRow — thumbnail row inside the collapsed context ToggleSection
// ---------------------------------------------------------------------------

interface MessageImageRowProps {
  id: string;
  conversationId: number;
  name: string;
  width: number;
  height: number;
}

const MessageImageRow: React.FC<MessageImageRowProps> = ({
  id,
  conversationId,
  name,
  width,
  height,
}) => {
  const [dataUrl, setDataUrl] = React.useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await previewChatImage(id, conversationId);
        if (!cancelled) setDataUrl(res.dataUrl);
      } catch {
        // silently ignore — image just won't show
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [id, conversationId]);

  return (
    <>
      <Box
        onClick={() => setLightboxOpen(true)}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 1,
          px: 1,
          py: 0.5,
          borderRadius: 0.5,
          minWidth: 0,
          cursor: 'pointer',
          '&:hover': { bgcolor: 'action.hover' },
        }}
      >
        {/* Thumbnail */}
        <Box
          sx={{
            width: 32,
            height: 32,
            borderRadius: 0.5,
            border: '1px solid',
            borderColor: 'divider',
            overflow: 'hidden',
            flexShrink: 0,
            bgcolor: 'action.hover',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
          }}
        >
          {dataUrl ? (
            <Box
              component="img"
              src={dataUrl}
              alt={name}
              sx={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                display: 'block',
              }}
            />
          ) : (
            <ImageOutlined sx={{ fontSize: 14, color: 'text.disabled' }} />
          )}
        </Box>

        <Typography variant="caption" sx={{ fontWeight: 500, flexShrink: 0 }}>
          {name}
        </Typography>
        {width > 0 && height > 0 && (
          <Typography
            variant="caption"
            color="text.disabled"
            sx={{
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
              minWidth: 0,
            }}
          >
            {width}×{height}
          </Typography>
        )}
      </Box>

      <ImageLightbox
        id={id}
        conversationId={conversationId}
        name={name}
        open={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
      />
    </>
  );
};

interface MessageRendererProps {
  content: string;
  role: 'user' | 'assistant' | string;
  contextItems?: Array<{
    id: number;
    name: string;
    description?: string;
    type: string;
    content: string;
    metadata?: any;
  }>;
  toolCalls?: Array<{
    id: number;
    toolName: string;
    toolInput: any;
    toolOutput: any;
    status: string;
    errorMessage?: string | null;
  }>;
  messageId: number;
  isStreaming?: boolean;
  reasoning?: { text: string; durationMs?: number };
  onDelete?: () => void;
  tokenUsage?: {
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  } | null;
  showTokenCount?: boolean;
  orderedParts?: StreamContentPart[];
  /** How long the run behind an assistant answer took ("Worked for ..."). */
  runDurationMs?: number;
  imageAttachments?: Array<{
    id: string;
    conversationId: number;
    name: string;
    mediaType: string;
    width: number;
    height: number;
  }>;
}

type RenderToolStatus = ToolCallState['status'];

function normalizePersistedToolStatus(
  status: string | undefined,
  output?: unknown,
  error?: unknown,
  isStreaming = false,
): RenderToolStatus {
  const normalizedStatus = String(status ?? '').toLowerCase();

  if (
    ['done', 'completed', 'success', 'succeeded'].includes(normalizedStatus)
  ) {
    return 'done';
  }

  if (
    ['error', 'failed', 'failure', 'cancelled', 'canceled'].includes(
      normalizedStatus,
    )
  ) {
    return 'error';
  }

  if (
    isStreaming &&
    ['running', 'pending', 'queued'].includes(normalizedStatus)
  ) {
    return 'running';
  }

  if (error) return 'error';
  if (output !== undefined && output !== null) return 'done';

  // Persisted history is never actively running. A historical running/pending
  // tool without output most likely failed or was interrupted before result.
  if (['running', 'pending', 'queued'].includes(normalizedStatus)) {
    return 'error';
  }

  return 'done';
}

/**
 * Converts persisted DB tool calls into AgentStep[] for rendering with AgentStepBlock.
 * Tool calls are grouped by _stepNumber stored in toolInput.
 */
function buildStepsFromToolCalls(
  toolCalls: NonNullable<MessageRendererProps['toolCalls']>,
): AgentStep[] {
  const stepMap = new Map<number, AgentStep>();

  toolCalls.forEach((tc) => {
    const stepNumber: number = (tc.toolInput?.stepNum as number) ?? 0;
    const toolCallId: string = (tc.toolInput?.tcId as string) ?? String(tc.id);

    // Build display args by omitting internal metadata keys
    const displayArgs: Record<string, unknown> = {};
    const INTERNAL_KEYS = new Set(['stepNum', 'tcId']);
    if (tc.toolInput) {
      Object.entries(tc.toolInput as Record<string, unknown>).forEach(
        ([k, v]) => {
          if (!INTERNAL_KEYS.has(k)) {
            displayArgs[k] = v;
          }
        },
      );
    }

    const toolCallState: ToolCallState = {
      id: toolCallId,
      toolName: tc.toolName,
      args: displayArgs as Record<string, unknown>,
      result: tc.toolOutput,
      error: tc.errorMessage ?? undefined,
      status: normalizePersistedToolStatus(
        tc.status,
        tc.toolOutput,
        tc.errorMessage,
      ),
    };

    if (!stepMap.has(stepNumber)) {
      stepMap.set(stepNumber, {
        stepNumber,
        toolCalls: [],
        startedAt: 0,
      });
    }
    stepMap.get(stepNumber)!.toolCalls.push(toolCallState);
  });

  return Array.from(stepMap.values()).sort(
    (a, b) => a.stepNumber - b.stepNumber,
  );
}

const MessageContainer = styled(Box)(({ theme }) => ({
  backgroundColor: theme.palette.background.paper,
  borderRadius: 4,
  padding: theme.spacing(0.5),
  marginBottom: theme.spacing(0.125),
  minWidth: 0,
  maxWidth: '100%',
  wordBreak: 'break-word',
  overflowWrap: 'anywhere',
  fontSize: '12px',
  lineHeight: 1.4,
}));

const UserMessage = styled(MessageContainer)(({ theme }) => ({
  backgroundColor:
    theme.palette.mode === 'dark' ? '#3b3b3f' : theme.palette.grey[200],
  color: theme.palette.text.primary,
  width: 'fit-content',
  maxWidth: '85%',
  boxSizing: 'border-box',
  marginBottom: 8,
  padding: theme.spacing(0.75),
}));

const AssistantMessage = styled(MessageContainer)(({ theme }) => ({
  alignSelf: 'flex-start',
  // On the colour of the chat it is in.
  backgroundColor: 'transparent',
  color: theme.palette.text.primary,
  width: '100%',
  maxWidth: '100%',
  boxSizing: 'border-box',
  paddingBottom: theme.spacing(2),
}));

// The text of a code block, also below the spans syntax coloring adds.
const textOfNode = (node: React.ReactNode): string => {
  if (typeof node === 'string' || typeof node === 'number') return String(node);
  if (Array.isArray(node)) return node.map(textOfNode).join('');
  if (React.isValidElement(node)) return textOfNode(node.props.children);
  return '';
};

type MarkdownCodeBlockProps = React.PropsWithChildren<{
  inline?: boolean;
  className?: string;
}>;

const MarkdownCodeBlock = ({
  inline,
  className,
  children,
}: MarkdownCodeBlockProps) => {
  const muiTheme = useTheme();
  const { mutate: updateFileContent } = useSaveFileContent();
  const { activeFilePath: editingFilePath, updateTabContentByPath } = useTabs();
  const [copied, setCopied] = React.useState(false);
  const [applied, setApplied] = React.useState(false);
  const [expanded, setExpanded] = React.useState(true);
  const chatContext = useChatContext();
  const codeBlockRenderers = useChatCodeBlockRenderers();
  const isWorkspaceLook = useChatLook() === 'workspace';

  const codeRef = React.useRef<HTMLElement | null>(null);
  const copy = React.useCallback(async () => {
    const text =
      codeRef.current?.innerText || codeRef.current?.textContent || '';
    try {
      if (navigator?.clipboard?.writeText) {
        await navigator.clipboard.writeText(text);
      } else {
        const ta = document.createElement('textarea');
        ta.value = text;
        document.body.appendChild(ta);
        ta.select();
        document.execCommand('copy');
        document.body.removeChild(ta);
      }
      setCopied(true);
      setTimeout(() => setCopied(false), 1000);
    } catch (_) {
      // ignore
    }
  }, []);

  const apply = React.useCallback(async () => {
    if (!editingFilePath) {
      return;
    }

    const text =
      codeRef.current?.innerText || codeRef.current?.textContent || '';

    updateFileContent({
      path: editingFilePath,
      content: text,
    });
    updateTabContentByPath(editingFilePath, text, {
      markModified: false,
      error: undefined,
    });
    setApplied(true);
    setTimeout(() => setApplied(false), 1000);
  }, [editingFilePath, updateFileContent, updateTabContentByPath]);

  const runInTerminal = React.useCallback(() => {
    const text =
      codeRef.current?.innerText || codeRef.current?.textContent || '';
    window.electron.ipcRenderer.invoke('utils:run-in-terminal', {
      command: text,
    });
  }, []);

  const childText = React.useMemo(() => {
    return React.Children.toArray(children)
      .map((child) => {
        if (typeof child === 'string') {
          return child;
        }
        if (
          React.isValidElement(child) &&
          typeof child.props.children === 'string'
        ) {
          return child.props.children;
        }
        return '';
      })
      .join('');
  }, [children]);

  const shouldRenderInline = React.useMemo(() => {
    if (inline) return true;
    const normalized = childText.replace(/\s+$/g, '');
    return !normalized.includes('\n');
  }, [childText, inline]);

  const { language, filename } = React.useMemo(
    () => detectCodeBlockMeta(className, childText),
    [className, childText],
  );
  const isShellBlock = ['bash', 'sh', 'shell', 'zsh'].includes(language);

  const toolbarBtnSx = {
    width: 20,
    height: 20,
    minWidth: 'unset',
    bgcolor: (theme: any) =>
      theme.palette.mode === 'dark'
        ? 'rgba(255,255,255,0.08)'
        : 'rgba(0,0,0,0.06)',
    backdropFilter: 'blur(4px)',
    color: (theme: any) => (theme.palette.mode === 'dark' ? '#d4d4d4' : '#666'),
    '&:hover': {
      bgcolor: (theme: any) =>
        theme.palette.mode === 'dark'
          ? 'rgba(255,255,255,0.15)'
          : 'rgba(0,0,0,0.12)',
    },
  };

  // A block in a language someone registered a renderer for is theirs.
  const customRenderer = shouldRenderInline
    ? undefined
    : findCodeBlockRenderer(codeBlockRenderers, language, chatContext);
  if (customRenderer) {
    return (
      <customRenderer.Component
        // eslint-disable-next-line react/jsx-props-no-spreading
        {...chatContext}
        language={language}
        filename={filename}
        code={textOfNode(children).replace(/\n$/, '')}
      />
    );
  }

  return !shouldRenderInline ? (
    <Box
      sx={{
        border: '1px solid',
        borderColor: 'divider',
        borderRadius: isWorkspaceLook ? 2 : 0.5,
        my: isWorkspaceLook ? 1 : 0.5,
        overflow: 'hidden',
      }}
    >
      {/* Sticky toolbar */}
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'space-between',
          alignItems: 'center',
          px: 1,
          py: 0.25,
          borderBottom: '1px solid',
          borderColor: 'divider',
          position: 'sticky',
          top: -8,
          zIndex: 1,
          bgcolor: 'background.paper',
          fontSize: '11px',
        }}
      >
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          <ExpandMore
            onClick={() => setExpanded((p) => !p)}
            sx={{
              fontSize: 14,
              cursor: 'pointer',
              color: 'text.secondary',
              transform: expanded ? 'rotate(0deg)' : 'rotate(-90deg)',
              transition: 'transform 0.15s ease',
            }}
          />
          <Typography
            variant="caption"
            color="text.secondary"
            sx={{ userSelect: 'none' }}
          >
            {filename ?? language ?? 'code'}
          </Typography>
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
          {isShellBlock && (
            <Tooltip title="Run in terminal">
              <IconButton
                size="small"
                onClick={runInTerminal}
                sx={toolbarBtnSx}
              >
                <Terminal sx={{ fontSize: 11 }} />
              </IconButton>
            </Tooltip>
          )}
          <Tooltip title={copied ? 'Copied!' : 'Copy'}>
            <IconButton size="small" onClick={copy} sx={toolbarBtnSx}>
              <ContentCopy sx={{ fontSize: 11 }} />
            </IconButton>
          </Tooltip>
          {editingFilePath &&
            !isWorkspaceLook &&
            !window.location.hash.includes('/sql') &&
            !window.location.hash.includes('/notebooks') && (
              <Tooltip title={applied ? 'Applied!' : 'Apply to current file'}>
                <IconButton size="small" onClick={apply} sx={toolbarBtnSx}>
                  <UploadFile sx={{ fontSize: 11 }} />
                </IconButton>
              </Tooltip>
            )}
        </Box>
      </Box>

      {/* Code content */}
      <Collapse in={expanded} timeout={200}>
        <Box
          component="pre"
          sx={{
            m: 0,
            p: 1,
            overflowX: 'auto',
            fontSize: '12px',
            lineHeight: 1.4,
            background: (theme) =>
              theme.palette.mode === 'dark'
                ? 'linear-gradient(135deg, #1a1a1a 0%, #2d2d2d 100%)'
                : 'linear-gradient(135deg, #f8f9fa 0%, #e9ecef 100%)',
            color: (theme) =>
              theme.palette.mode === 'dark' ? '#d4d4d4' : '#333',
            '& code': {
              background: 'transparent !important',
              color: 'inherit !important',
              padding: '0 !important',
              borderRadius: '0 !important',
            },
          }}
        >
          <code ref={codeRef} className={className}>
            {children}
          </code>
        </Box>
      </Collapse>
    </Box>
  ) : (
    <code
      ref={codeRef}
      className={`${className || ''} inline-code`}
      style={{
        fontFamily: 'monospace',
        fontSize: '12px',
        fontWeight: 500,
        fontStyle: 'normal',
        padding: '2px 4px',
        backgroundColor:
          muiTheme.palette.mode === 'dark'
            ? 'rgba(255,255,255,0.08)'
            : 'rgba(0,0,0,0.06)',
        color: muiTheme.palette.mode === 'dark' ? '#ce9178' : '#d16969',
        borderRadius: '4px',
        wordBreak: 'break-word',
        overflowWrap: 'anywhere',
        whiteSpace: 'pre-wrap',
        lineHeight: 1.4,
      }}
    >
      {children}
    </code>
  );
};

const MarkdownParagraph: React.FC<React.PropsWithChildren> = ({ children }) => (
  <Box
    component="p"
    sx={{
      m: 0,
      fontSize: '13px',
      lineHeight: 1.4,
      '&:not(:last-child)': { mb: 0.5 },
    }}
  >
    {children}
  </Box>
);

// Defined outside MessageRenderer so React sees stable component references
// across renders (avoids "component defined during render" warning).
const MarkdownUl: React.FC<React.PropsWithChildren> = ({ children }) => (
  <ul
    style={{
      margin: '0.4rem 0',
      paddingLeft: '0.5rem',
      fontSize: '13px',
      lineHeight: 1.5,
      listStyleType: 'disc',
      listStylePosition: 'inside',
      display: 'block',
    }}
  >
    {children}
  </ul>
);
const MarkdownOl: React.FC<React.PropsWithChildren> = ({ children }) => (
  <ol
    style={{
      margin: '0.4rem 0',
      paddingLeft: '0.5rem',
      fontSize: '13px',
      lineHeight: 1.5,
      listStyleType: 'decimal',
      listStylePosition: 'inside',
      display: 'block',
    }}
  >
    {children}
  </ol>
);
const MarkdownLi: React.FC<React.PropsWithChildren> = ({ children }) => (
  <li
    style={{
      margin: '0.2rem 0',
      fontSize: '13px',
      lineHeight: 1.5,
      display: 'list-item',
    }}
  >
    {children}
  </li>
);
const MarkdownH1: React.FC<React.PropsWithChildren> = ({ children }) => (
  <h1
    style={{
      fontSize: '0.9rem',
      fontWeight: 600,
      margin: '0.4rem 0 0.2rem',
      color: 'inherit',
    }}
  >
    {children}
  </h1>
);
const MarkdownH2: React.FC<React.PropsWithChildren> = ({ children }) => (
  <h2
    style={{
      fontSize: '0.85rem',
      fontWeight: 600,
      margin: '0.4rem 0 0.2rem',
      color: 'inherit',
    }}
  >
    {children}
  </h2>
);
const MarkdownH3: React.FC<React.PropsWithChildren> = ({ children }) => (
  <h3
    style={{
      fontSize: '0.8rem',
      fontWeight: 600,
      margin: '0.4rem 0 0.2rem',
      color: 'inherit',
    }}
  >
    {children}
  </h3>
);
const MarkdownH4: React.FC<React.PropsWithChildren> = ({ children }) => (
  <h4
    style={{
      fontSize: '0.78rem',
      fontWeight: 600,
      margin: '0.3rem 0 0.15rem',
      color: 'inherit',
    }}
  >
    {children}
  </h4>
);
const MarkdownH5: React.FC<React.PropsWithChildren> = ({ children }) => (
  <h5
    style={{
      fontSize: '0.75rem',
      fontWeight: 600,
      margin: '0.3rem 0 0.15rem',
      color: 'inherit',
    }}
  >
    {children}
  </h5>
);
const MarkdownH6: React.FC<React.PropsWithChildren> = ({ children }) => (
  <h6
    style={{
      fontSize: '0.75rem',
      fontWeight: 600,
      margin: '0.3rem 0 0.15rem',
      color: 'inherit',
    }}
  >
    {children}
  </h6>
);
const MarkdownStrong: React.FC<React.PropsWithChildren> = ({ children }) => (
  <strong style={{ fontWeight: 600 }}>{children}</strong>
);
const MarkdownEm: React.FC<React.PropsWithChildren> = ({ children }) => (
  <em style={{ fontStyle: 'italic' }}>{children}</em>
);
const MarkdownA: React.FC<React.PropsWithChildren & { href?: string }> = ({
  children,
  href,
}) => (
  <a href={href} style={{ color: 'inherit', textDecoration: 'underline' }}>
    {children}
  </a>
);

const markdownComponents = {
  code: MarkdownCodeBlock,
  p: MarkdownParagraph,
  ul: MarkdownUl,
  ol: MarkdownOl,
  li: MarkdownLi,
  h1: MarkdownH1,
  h2: MarkdownH2,
  h3: MarkdownH3,
  h4: MarkdownH4,
  h5: MarkdownH5,
  h6: MarkdownH6,
  strong: MarkdownStrong,
  em: MarkdownEm,
  a: MarkdownA,
};

export const MessageRenderer: React.FC<MessageRendererProps> = ({
  content,
  role,
  contextItems,
  toolCalls,
  messageId,
  isStreaming = false,
  reasoning,
  onDelete,
  tokenUsage,
  showTokenCount,
  orderedParts,
  runDurationMs,
  imageAttachments,
}) => {
  const Container = role === 'user' ? UserMessage : AssistantMessage;

  // A message the user just sent flies up from the input to its place.
  const bubbleRef = React.useRef<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => {
    const bubble = bubbleRef.current;
    if (role !== 'user' || !bubble) return undefined;
    const from = takeSendOrigin(content || '');
    if (!from) return undefined;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return undefined;
    }
    // Hidden until the chat has scrolled it into place: only then is
    // where it lands known.
    bubble.style.opacity = '0';
    const frame = requestAnimationFrame(() => {
      bubble.style.opacity = '';
      const to = bubble.getBoundingClientRect();
      bubble.animate(
        [
          {
            transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)`,
            opacity: 0.6,
          },
          { transform: 'translate(0, 0)', opacity: 1 },
        ],
        { duration: 450, easing: 'cubic-bezier(0.2, 0.8, 0.2, 1)' },
      );
    });
    return () => {
      cancelAnimationFrame(frame);
      bubble.style.opacity = '';
    };
    // Once, when the bubble first shows.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const isWorkspaceLook = useChatLook() === 'workspace';
  const { openFile } = useTabs();
  const visibleContextItems = React.useMemo(
    () => contextItems?.filter(isVisibleUserContextItem) ?? [],
    [contextItems],
  );

  // Build AgentStep[] from persisted tool calls for history rendering
  const persistedSteps = React.useMemo(() => {
    if (!toolCalls || toolCalls.length === 0) return [];
    return buildStepsFromToolCalls(toolCalls);
  }, [toolCalls]);

  const persistedToolStatusById = React.useMemo(() => {
    const statusById = new Map<string, RenderToolStatus>();
    if (!toolCalls) return statusById;

    toolCalls.forEach((tc) => {
      const toolCallId: string =
        (tc.toolInput?.tcId as string) ?? String(tc.id);
      statusById.set(
        toolCallId,
        normalizePersistedToolStatus(tc.status, tc.toolOutput, tc.errorMessage),
      );
    });

    return statusById;
  }, [toolCalls]);

  // Fallback: if content looks like HTML (legacy TipTap), strip tags for display
  const displayContent = React.useMemo(() => {
    const looksLikeHtml = /<\/?[a-z][\s\S]*>/i.test(content || '');
    if (!looksLikeHtml) return content;
    const div = document.createElement('div');
    div.innerHTML = content || '';
    const text = div.textContent || div.innerText || '';
    // Collapse excessive blank lines
    return text.replace(/\u00A0/g, ' ').replace(/\n{3,}/g, '\n\n');
  }, [content]);

  return role === 'user' ? (
    // Full-width row that right-aligns the bubble with symmetric spacing
    <Box sx={{ display: 'flex', justifyContent: 'flex-end' }}>
      <Container
        ref={bubbleRef}
        sx={
          isWorkspaceLook
            ? {
                borderRadius: '16px',
                px: 1.75,
                py: 1,
                mb: 1.5,
                // The usual light grey is that of the main area.
                bgcolor: (theme) =>
                  theme.palette.mode === 'dark' ? undefined : 'grey.300',
              }
            : undefined
        }
      >
        {/* Show context items (files + images) for user messages */}
        {(visibleContextItems.length > 0 ||
          (imageAttachments && imageAttachments.length > 0)) && (
          <Box sx={{ mb: 1 }}>
            <ToggleSection
              title={`${visibleContextItems.length + (imageAttachments?.length ?? 0)} context ${visibleContextItems.length + (imageAttachments?.length ?? 0) > 1 ? 'items' : 'item'}`}
              defaultOpen={false}
            >
              {visibleContextItems.map((item) => (
                <ContextItemRow
                  key={item.id}
                  name={item.name}
                  description={item.description ?? ''}
                  filePath={item.metadata?.path}
                  onOpen={(filePath) => {
                    if (filePath) openFile(filePath);
                  }}
                />
              ))}
              {imageAttachments?.map((image) => (
                <MessageImageRow
                  key={image.id}
                  id={image.id}
                  conversationId={image.conversationId}
                  name={image.name}
                  width={image.width}
                  height={image.height}
                />
              ))}
            </ToggleSection>
          </Box>
        )}
        {isWorkspaceLook ? (
          // AI workspace: what the user typed or pasted, as written. No
          // markdown, so code blocks get no code cards (Copy, Apply to
          // current file) and SQL gets no widget; those belong to answers.
          <Typography
            component="div"
            className="user-message-text"
            sx={{
              whiteSpace: 'pre-wrap',
              overflowWrap: 'anywhere',
              fontSize: 'inherit',
              lineHeight: 1.55,
            }}
          >
            {displayContent}
          </Typography>
        ) : (
          <div className="markdown-content">
            <Markdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeHighlight]}
              components={markdownComponents}
            >
              {displayContent}
            </Markdown>
          </div>
        )}
      </Container>
    </Box>
  ) : (
    <Container>
      {/* Thinking row for assistant */}
      {reasoning?.text?.trim() && (
        <ThinkingRow
          content={reasoning.text}
          durationMs={reasoning.durationMs}
          inProgress={false}
        />
      )}

      {/* Interleaved Rendering (new style) vs Legacy block rendering */}
      {orderedParts && orderedParts.length > 0 ? (
        <Box sx={{ mt: 0.25 }}>
          {segmentsOfAnswer(orderedParts).map((segment) => {
            if (segment.type === 'text') {
              // Fallback: if content looks like HTML (legacy TipTap), strip tags for display
              const looksLikeHtml = /<\/?[a-z][\s\S]*>/i.test(segment.text);
              let partDisplayContent = segment.text;
              if (looksLikeHtml) {
                const div = document.createElement('div');
                div.innerHTML = segment.text;
                const text = div.textContent || div.innerText || '';
                partDisplayContent = text
                  .replace(/\u00A0/g, ' ')
                  .replace(/\n{3,}/g, '\n\n');
              }
              return (
                <div
                  key={`persisted-${segment.key}`}
                  className="markdown-content"
                >
                  <Markdown
                    remarkPlugins={[remarkGfm]}
                    rehypePlugins={[rehypeHighlight]}
                    components={markdownComponents}
                  >
                    {partDisplayContent}
                  </Markdown>
                </div>
              );
            }
            return (
              <ChatToolCallGroup
                key={segment.key}
                calls={segment.calls.map((call) => ({
                  id: call.toolCallId,
                  toolName: call.toolName,
                  args: call.args,
                  result: call.result,
                  error: call.error,
                  status:
                    persistedToolStatusById.get(call.toolCallId) ??
                    normalizePersistedToolStatus(
                      call.status,
                      call.result,
                      call.error,
                      isStreaming,
                    ),
                  durationMs: call.durationMs,
                }))}
              />
            );
          })}
        </Box>
      ) : (
        <>
          {/* Legacy: Persisted agent steps (tool calls from history) */}
          {persistedSteps.length > 0 && (
            <Box sx={{ mb: 0.5 }}>
              {persistedSteps.map((step) => (
                <AgentStepBlock
                  key={`persisted-${messageId}-step-${step.stepNumber}`}
                  step={step}
                  isActive={false}
                />
              ))}
            </Box>
          )}

          {/* Legacy: Message content block */}
          <div className="markdown-content">
            <Markdown
              remarkPlugins={[remarkGfm]}
              rehypePlugins={[rehypeHighlight]}
              components={markdownComponents}
            >
              {displayContent}
            </Markdown>
          </div>
        </>
      )}

      {/* Response Actions */}
      <ResponseActions
        content={content}
        role={role}
        messageId={messageId}
        isStreaming={isStreaming}
        onDelete={onDelete}
        tokenUsage={tokenUsage}
        showTokenCount={showTokenCount}
        runDurationMs={runDurationMs}
      />
    </Container>
  );
};

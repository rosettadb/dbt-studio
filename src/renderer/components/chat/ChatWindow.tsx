import React from 'react';
import { createPortal } from 'react-dom';
import {
  Box,
  Paper,
  IconButton,
  Tooltip,
  Typography,
  CircularProgress,
  Divider,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
} from '@mui/material';
import { Close, MoreHoriz, Add as AddIcon, Tag } from '@mui/icons-material';
import { useQueryClient } from 'react-query';
import { useNavigate } from 'react-router-dom';
import { toast } from 'react-toastify';
import { rosettaIcon } from '../../../../assets';
import { useAppContext } from '../../hooks';
import { useRefreshProjectFiles } from '../../hooks/useRefreshProjectFiles';
import { useTabs } from '../../context/TabsProvider';
import { useGetSelectedProject } from '../../controllers';
import {
  useCreateChatSession,
  useGetChatSessions,
  useUpdateChatSession,
  useDeleteChatSession,
  useGetChatMessagesWithContext,
  useGetLatestChatCompactionSummary,
} from '../../controllers/chat.controller';
import {
  useGetAIProviders,
  useGetActiveAIProvider,
} from '../../controllers/aiProviders.controller';
import { NewChatButton } from './NewChatButton';
import { SessionHistoryButton } from './SessionHistoryButton';
import { ChatMessageList } from './ChatMessageList';
import { ChatInputBox } from './ChatInputBox';
import { FilesChangedBlock } from './FilesChangedBlock';
import { GradientBorder } from './GradientBorder';
import { MemoryConsentDialog } from './MemoryConsentDialog';
import { AIProviderSetupNotice } from './AIProviderSetupNotice';
import { ChatSidePanelButtons, ChatSidePanelPane } from './ChatSidePanels';
import {
  CHAT_PREVIEW_PANEL_ID,
  ChatPreviewProvider,
  type ChatPreviewHost,
} from './chatPreviewPanel';
import { lastConnectionIdOf } from './conversationConnection';
import { useOpenFileInIde } from './useOpenFileInIde';
import { getAIProviderSetupState } from './aiPanelSetup';
import type { ContextUsageBreakdown } from './ContextUsageRing';

import { useContextManager } from '../../hooks/useContextManager';
import { useAgentStream } from '../../hooks/useAgentStream';
import { useToolMode } from '../../hooks/useToolMode';
import { useSessionModel } from '../../hooks/useSessionModel';
import {
  ChatLookProvider,
  WORKSPACE_COLUMN_WIDTH,
  workspaceMainColor,
} from './chatLook';
import {
  useGetAgentContextOverhead,
  useOnStreamChunk,
  useOnContextUsage,
} from '../../controllers/agent.controller';
import { useGetFileContent } from '../../controllers/projects.controller';
import { projectsServices } from '../../services';
import { path as nodePath } from '../../lib/path';
import {
  releaseFileMutations,
  restoreFileMutation,
} from '../../services/agent.service';
import { PROJECT_AGENT_CONTEXT_FILE } from '../../../shared/agentMemoryConstants';
import {
  CHAT_IMAGE_TOKEN_ESTIMATE,
  attachmentTextForModel,
  isChatTextAttachment,
} from '../../../types/chatAttachments';
import {
  collectChangedFiles,
  partitionDiscardResults,
} from './toolFileChanges';
import {
  ChatContextProvider,
  aiSettingsPath,
  useChatHeaderActions,
  useChatHeaderMenuItems,
  useChatScope,
  useChatSidePanels,
  useChatToolCallRenderers,
  visibleIn,
  type ChatContext,
} from './contributions';

export interface ChatWindowProps {
  /**
   * The kind of chat: `project` (the default), or the scope of the screen
   * that mounts it (`sql`, `notebooks`, `analytics`, one an extension added).
   */
  scope?: string;
  connectionId?: string;
  notebookId?: string;
  pageId?: string;
  projectId?: number | null;
  onClose?: () => void;
  /**
   * `panel` (the default) is the chat docked next to a screen. `workspace`
   * is the chat of the AI workspace: larger and rounded, in a centered
   * column, with the side panels next to it. The workspace says which
   * conversation is shown (`sessionId`); the chat itself neither lists,
   * picks nor creates one.
   */
  variant?: 'panel' | 'workspace';
  /** `workspace` only: the conversation that is shown. */
  sessionId?: number;
  /**
   * `workspace` only: the folder of the project the conversation works on,
   * or null when it has none. Next to a screen it is the selected project.
   */
  projectPath?: string | null;
  /**
   * `workspace` only: where the controls of the chat header go (the top
   * bar of the workspace), so the chat needs no bar of its own.
   */
  headerPortal?: HTMLElement | null;
  /** `workspace` only: the column the open side panel is shown in. */
  sidePanelPortal?: HTMLElement | null;
  /** `workspace` only: told when a side panel is opened and closed. */
  onSidePanelOpenChange?: (isOpen: boolean) => void;
  /**
   * `workspace` only: the section or the project the conversation was
   * started in, if any.
   */
  newChatPlace?: { name: string; kind: 'section' | 'project' };
  /** `workspace` only: makes it a plain conversation, in Recents. */
  onLeaveNewChatPlace?: () => void;
  /**
   * `workspace` only: the chat is kept but not shown (the workspace shows
   * its settings or plugins over it).
   */
  isHidden?: boolean;
}

const estimateTokens = (input: unknown): number => {
  if (input == null) return 0;
  const text = typeof input === 'string' ? input : JSON.stringify(input);
  return Math.ceil(text.length / 3);
};

const estimateMessagesTokens = (
  messages: Array<{
    content: unknown;
    contextItems?: Array<{
      type?: string;
      name?: string;
      content?: string | null;
    }>;
    imageAttachments?: unknown[];
    toolCalls?: Array<{
      toolInput?: unknown;
      toolOutput?: unknown;
      args?: unknown;
      result?: unknown;
    }>;
  }>,
): number =>
  messages.reduce((sum, msg) => {
    let tokens = estimateTokens(msg.content);

    if (msg.contextItems?.length) {
      tokens += msg.contextItems.reduce(
        (ctxSum, ctx) =>
          ctxSum +
          estimateTokens(
            // Of a file attached as text only the start is in the chat.
            isChatTextAttachment(ctx)
              ? attachmentTextForModel({
                  name: ctx.name ?? '',
                  content: ctx.content,
                })
              : (ctx.content ?? ''),
          ),
        0,
      );
    }

    if (msg.toolCalls?.length) {
      tokens += msg.toolCalls.reduce((toolSum, toolCall) => {
        const toolInput = toolCall.toolInput ?? toolCall.args ?? '';
        const toolOutput = toolCall.toolOutput ?? toolCall.result ?? '';
        return toolSum + estimateTokens(toolInput) + estimateTokens(toolOutput);
      }, 0);
    }

    tokens += (msg.imageAttachments?.length ?? 0) * CHAT_IMAGE_TOKEN_ESTIMATE;

    return sum + tokens + 4;
  }, 0);

const projectMemoryEnabledKey = (projectId: number | string) =>
  `project-memory-enabled:${projectId}`;

export const ChatWindow: React.FC<ChatWindowProps> = ({
  scope = 'project',
  connectionId,
  notebookId,
  pageId,
  projectId: propProjectId,
  onClose,
  variant = 'panel',
  sessionId: workspaceSessionId,
  projectPath: workspaceProjectPath,
  headerPortal,
  sidePanelPortal,
  onSidePanelOpenChange,
  newChatPlace,
  onLeaveNewChatPlace,
  isHidden = false,
}) => {
  const isWorkspace = variant === 'workspace';
  const { setIsChatOpen } = useAppContext();
  const { openFile, closeTabByPath: closeFile } = useTabs();
  const refreshFileTree = useRefreshProjectFiles();
  const { data: project } = useGetSelectedProject();
  const projectId =
    propProjectId !== undefined
      ? propProjectId
      : (project?.id as number | undefined);
  // The folder the chat works in: the project of the conversation in the
  // AI workspace, the selected project next to a screen.
  const projectPath =
    isWorkspace && workspaceProjectPath !== undefined
      ? (workspaceProjectPath ?? undefined)
      : project?.path;
  const openFileInIde = useOpenFileInIde(projectPath);
  const navigate = useNavigate();
  const sessionScopeKey = React.useMemo(
    () =>
      `${scope}|${projectId ?? 'none'}|${connectionId ?? 'none'}|${notebookId ?? 'none'}|${pageId ?? 'none'}`,
    [scope, projectId, connectionId, notebookId, pageId],
  );
  const [ownSessionId, setSelectedSessionId] = React.useState<number>();
  // In the AI workspace the conversation is picked in its sidebar.
  const selectedSessionId = isWorkspace ? workspaceSessionId : ownSessionId;
  // The model picked for the conversation (AI workspace only); next to a
  // screen every chat runs on the active provider.
  const sessionModel = useSessionModel(
    isWorkspace ? selectedSessionId : undefined,
  );
  const previousScopeKeyRef = React.useRef<string | null>(null);
  const [lastUsage, setLastUsage] = React.useState<{
    promptTokens: number;
    completionTokens: number;
    totalTokens: number;
  } | null>(null);
  const [contextBreakdown, setContextBreakdown] =
    React.useState<ContextUsageBreakdown | null>(null);
  const hasAuthoritativeContextBreakdownRef = React.useRef(false);

  // New Agent Stream Hook
  const {
    streamState,
    startStream,
    cancelStream,
    confirmTerminal,
    clearError,
  } = useAgentStream(selectedSessionId);

  // Tool mode — drives which tools are available in the backend
  const { currentMode } = useToolMode(selectedSessionId);

  // Load messages for the selected session (used to estimate context usage
  // on session switch, and for the connection the conversation works on)
  const { data: sessionMessages = [], isSuccess: areMessagesLoaded } =
    useGetChatMessagesWithContext(selectedSessionId);

  // The connection the conversation last worked on: what its tool calls
  // named, the stored ones and those of the run in flight.
  const lastConnectionId = React.useMemo(
    () =>
      lastConnectionIdOf([
        ...sessionMessages.flatMap((message) =>
          (message.toolCalls ?? []).map(
            (call: { toolInput?: unknown; toolOutput?: unknown }) => ({
              args: call.toolInput,
              result: call.toolOutput,
            }),
          ),
        ),
        ...streamState.steps.flatMap((step) => step.toolCalls),
      ]),
    [sessionMessages, streamState.steps],
  );

  // What this chat is about, for everything Studio and extensions add to it.
  const chatContext = React.useMemo<ChatContext>(
    () => ({
      scope,
      conversationId: selectedSessionId,
      projectId,
      projectPath,
      connectionId,
      notebookId,
      pageId,
      lastConnectionId,
      toolMode: currentMode,
      isStreaming: streamState.isStreaming,
    }),
    [
      scope,
      selectedSessionId,
      projectId,
      projectPath,
      connectionId,
      notebookId,
      pageId,
      lastConnectionId,
      currentMode,
      streamState.isStreaming,
    ],
  );
  // How the chat of this scope presents itself, from whoever owns the scope.
  const chatScope = useChatScope(scope);
  const headerActions = useChatHeaderActions();
  const headerMenuItems = useChatHeaderMenuItems();
  const toolCallRenderers = useChatToolCallRenderers();
  // The panels next to the conversation; only the full-window chat has
  // the room for them.
  const allSidePanels = useChatSidePanels();
  const sidePanels = React.useMemo(
    () => (isWorkspace ? visibleIn(allSidePanels, chatContext) : []),
    [isWorkspace, allSidePanels, chatContext],
  );
  const [openSidePanelId, setOpenSidePanelId] = React.useState<string | null>(
    null,
  );
  const openSidePanel = sidePanels.find(
    (panel) => panel.id === openSidePanelId,
  );
  const hasOpenSidePanel = Boolean(openSidePanel);
  React.useEffect(() => {
    if (!hasOpenSidePanel) return undefined;
    onSidePanelOpenChange?.(true);
    return () => onSidePanelOpenChange?.(false);
  }, [hasOpenSidePanel, onSidePanelOpenChange]);
  // The preview panel: the side panel a card of the conversation moves its
  // result into. The card renders into `previewTarget`, the element of the
  // open panel; which card that is, is `previewOwner`.
  const [previewOwner, setPreviewOwner] = React.useState<string | null>(null);
  const [previewTarget, setPreviewTarget] = React.useState<HTMLElement | null>(
    null,
  );
  const hasPreviewPanel = sidePanels.some(
    (panel) => panel.id === CHAT_PREVIEW_PANEL_ID,
  );
  const showPreview = React.useCallback((key: string) => {
    setPreviewOwner(key);
    setOpenSidePanelId(CHAT_PREVIEW_PANEL_ID);
  }, []);
  const hidePreview = React.useCallback(
    (key: string) => setPreviewOwner((owner) => (owner === key ? null : owner)),
    [],
  );
  const previewHost = React.useMemo<ChatPreviewHost>(
    () => ({
      available: hasPreviewPanel,
      target: previewTarget,
      ownerKey: previewOwner,
      setTarget: setPreviewTarget,
      show: showPreview,
      hide: hidePreview,
    }),
    [hasPreviewPanel, previewTarget, previewOwner, showPreview, hidePreview],
  );
  // The conversation and the input of the full-window chat stay in a
  // column of readable width.
  const columnSx = isWorkspace
    ? {
        width: '100%',
        maxWidth: WORKSPACE_COLUMN_WIDTH,
        alignSelf: 'center',
      }
    : null;
  // There the conversation goes on behind the input: how tall that is says
  // where the conversation ends.
  const inputAreaRef = React.useRef<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => {
    const inputArea = inputAreaRef.current;
    if (!isWorkspace || !inputArea) return undefined;
    const shareHeight = () =>
      inputArea.parentElement?.style.setProperty(
        '--chat-input-height',
        `${inputArea.offsetHeight}px`,
      );
    shareHeight();
    const observer = new ResizeObserver(shareHeight);
    observer.observe(inputArea);
    return () => observer.disconnect();
  }, [isWorkspace]);

  // Load canonical project-specific AI context on the project screen only.
  const projectAgentContextPath =
    scope === 'project' && project?.path
      ? nodePath.join(project.path, PROJECT_AGENT_CONTEXT_FILE)
      : undefined;
  const projectMemoryEnabled =
    scope === 'project' && projectId !== undefined && projectId !== null
      ? localStorage.getItem(projectMemoryEnabledKey(projectId)) !== 'false'
      : false;
  const projectContextDismissKey =
    projectId !== undefined && projectId !== null
      ? `agents-md-dismissed:${projectId}`
      : null;
  const [, setProjectContextDismissalRevision] = React.useState(0);
  const isDismissed = projectContextDismissKey
    ? localStorage.getItem(projectContextDismissKey) === 'true'
    : false;

  const {
    isError: projectAgentContextMissing,
    isFetched: projectAgentContextFetched,
  } = useGetFileContent(projectAgentContextPath, {
    // Re-fetch after a stream finishes in case the agent just created the file
    refetchOnWindowFocus: false,
    retry: false,
  });

  const projectAgentContextExists = projectAgentContextFetched
    ? !projectAgentContextMissing
    : null;
  const projectContextGenerationInFlightRef = React.useRef(false);

  const handleGenerateProjectContext = async () => {
    if (streamState.isStreaming || projectContextGenerationInFlightRef.current)
      return;
    projectContextGenerationInFlightRef.current = true;
    const prompt =
      `Please create an \`${PROJECT_AGENT_CONTEXT_FILE}\` file at the root of this dbt project. ` +
      `The file should include sections for: Project Overview, Naming Conventions, ` +
      `Model Layers, and Rules for the AI. Use the project name from \`dbt_project.yml\` ` +
      `and populate what you can from the project structure. Leave placeholder comments ` +
      `for sections the user should fill in themselves.`;
    try {
      await startStream(
        prompt,
        [],
        undefined,
        currentMode,
        scope,
        connectionId,
        notebookId,
        pageId,
        undefined,
      );
    } finally {
      projectContextGenerationInFlightRef.current = false;
    }
  };

  const handleDismissProjectContext = () => {
    if (projectContextDismissKey) {
      localStorage.setItem(projectContextDismissKey, 'true');
      setProjectContextDismissalRevision((revision) => revision + 1);
    }
  };

  // Re-check project context after the agent may have created the file.
  const queryClient = useQueryClient();
  const prevIsStreamingRef = React.useRef(false);
  React.useEffect(() => {
    if (
      prevIsStreamingRef.current &&
      !streamState.isStreaming &&
      projectAgentContextPath
    ) {
      queryClient.invalidateQueries([
        'GET_FILE_CONTENT',
        projectAgentContextPath,
      ]);
    }
    prevIsStreamingRef.current = streamState.isStreaming;
  }, [streamState.isStreaming, projectAgentContextPath, queryClient]);

  const {
    data: latestCompactionSummary,
    isLoading: isLoadingCompactionSummary,
  } = useGetLatestChatCompactionSummary(selectedSessionId);
  const { data: activeProvider, isLoading: isLoadingActiveProvider } =
    useGetActiveAIProvider();
  const activeProviderModel = React.useMemo(() => {
    try {
      const config =
        typeof (activeProvider as any)?.config === 'string'
          ? JSON.parse((activeProvider as any).config)
          : (activeProvider as any)?.config;
      return typeof config?.model === 'string' ? config.model : undefined;
    } catch {
      return undefined;
    }
  }, [activeProvider]);
  const contextOverheadRequest = React.useMemo(
    () =>
      selectedSessionId
        ? {
            conversationId: selectedSessionId,
            requestedModel: isWorkspace
              ? sessionModel.model || undefined
              : activeProviderModel,
            ...(sessionModel.run.providerId !== undefined
              ? { providerId: sessionModel.run.providerId }
              : {}),
            projectPath,
            toolMode: currentMode,
            scope,
            connectionId,
            notebookId,
            pageId,
          }
        : undefined,
    [
      selectedSessionId,
      isWorkspace,
      sessionModel.model,
      sessionModel.run.providerId,
      activeProviderModel,
      projectPath,
      currentMode,
      scope,
      connectionId,
      notebookId,
      pageId,
    ],
  );
  // The overhead estimate needs the active model; skip it until one is active.
  const { data: contextOverhead } = useGetAgentContextOverhead(
    activeProvider ? contextOverheadRequest : undefined,
  );

  // Reset usage + context breakdown when session or scope changes
  React.useEffect(() => {
    setLastUsage(null);
    setContextBreakdown(null);
    hasAuthoritativeContextBreakdownRef.current = false;
  }, [selectedSessionId, sessionScopeKey]);

  // Estimate context usage from loaded history whenever session or messages change.
  // This keeps the ring meaningful even before the first agent run.
  React.useEffect(() => {
    if (hasAuthoritativeContextBreakdownRef.current) return;
    if (!selectedSessionId) return;
    if (isLoadingCompactionSummary) return;

    const activeMessages =
      latestCompactionSummary?.coversUpToMessageId != null
        ? sessionMessages.filter(
            (m) => m.id > latestCompactionSummary.coversUpToMessageId!,
          )
        : sessionMessages;

    const estimatedMessages = latestCompactionSummary
      ? [
          {
            content: `## Earlier Conversation (summarized)\n\n${latestCompactionSummary.content}`,
            contextItems: [],
            toolCalls: [],
          },
          ...activeMessages,
        ]
      : activeMessages;

    const historyTokens = estimateMessagesTokens(
      estimatedMessages as Array<{
        content: unknown;
        contextItems?: Array<{
          type?: string;
          name?: string;
          content?: string | null;
        }>;
        imageAttachments?: unknown[];
        toolCalls?: Array<{
          toolInput?: unknown;
          toolOutput?: unknown;
          args?: unknown;
          result?: unknown;
        }>;
      }>,
    );
    const overhead = contextOverhead ?? {
      skills: 0,
      mcpTools: 0,
      secondBrain: 0,
      contextWindow: 32_000,
    };

    const total =
      historyTokens +
      overhead.skills +
      overhead.mcpTools +
      overhead.secondBrain;
    const percentUsed = Math.min(100, (total / overhead.contextWindow) * 100);

    setContextBreakdown({
      conversation: historyTokens,
      userFiles: 0,
      skills: overhead.skills,
      mcpTools: overhead.mcpTools,
      secondBrain: overhead.secondBrain,
      total,
      contextWindow: overhead.contextWindow,
      percentUsed,
    });
  }, [
    selectedSessionId,
    sessionMessages,
    contextOverhead,
    latestCompactionSummary,
    isLoadingCompactionSummary,
  ]);

  // Listen for usage from agent mode (IPC events) — FE-03: via controller hooks, not raw IPC
  useOnStreamChunk(selectedSessionId, (data) => {
    if (data.done && data.usage) {
      setLastUsage(data.usage);
    }
  });

  useOnContextUsage(selectedSessionId, (data) => {
    if (data.breakdown) {
      hasAuthoritativeContextBreakdownRef.current = true;
      setContextBreakdown(data.breakdown as unknown as ContextUsageBreakdown);
    }
  });

  // Context management
  const contextManager = useContextManager();

  const screenBadge = React.useMemo(() => {
    if (!chatScope?.badge) return null;
    return {
      label: chatScope.badge.label,
      color: chatScope.badge.color,
      tooltip: chatScope.badge.tooltip(chatContext),
    };
  }, [chatScope, chatContext]);

  const disabledReason = React.useMemo(
    () => chatScope?.disabledReason?.(chatContext) ?? null,
    [chatScope, chatContext],
  );

  const canUseChatScope = React.useMemo(() => {
    // A scope that says when it is unusable is usable the rest of the time.
    if (chatScope?.disabledReason) return !disabledReason;

    return Boolean(projectId || connectionId || notebookId || pageId);
  }, [chatScope, disabledReason, projectId, connectionId, notebookId, pageId]);

  const { data: sessions = [], isLoading } = useGetChatSessions(
    {
      projectId: projectId ?? undefined,
      scope,
      connectionId: connectionId ?? null,
      notebookId: notebookId ?? null,
      pageId: pageId ?? null,
    },
    {
      // The AI workspace lists its conversations itself, in its sidebar.
      enabled: canUseChatScope && !isWorkspace,
    },
  );

  const { data: providers = [], isLoading: isLoadingProviders } =
    useGetAIProviders();
  const providerSetupState = getAIProviderSetupState({
    isLoading: isLoadingProviders || isLoadingActiveProvider,
    providerCount: providers.length,
    hasActiveProvider: Boolean(activeProvider),
  });
  const { mutate: createSession, isLoading: isCreating } = useCreateChatSession(
    {
      onSuccess: (session) =>
        setSelectedSessionId(session.id as unknown as number),
      onError: (error) => {
        toast.error(`Failed to create session: ${error.message}`);
      },
    },
  );

  const { mutate: updateSession } = useUpdateChatSession({
    onError: (error) => {
      toast.error(`Failed to update session: ${error.message}`);
    },
  });
  const { mutate: deleteSession } = useDeleteChatSession({
    onSuccess: (_, deletedSessionId) => {
      // If the deleted session was selected, switch to another session
      if (selectedSessionId === deletedSessionId) {
        const remainingSessions = sessions.filter(
          (s) => s.id !== deletedSessionId,
        );
        if (remainingSessions.length > 0) {
          setSelectedSessionId(remainingSessions[0].id as unknown as number);
        } else {
          setSelectedSessionId(undefined);
        }
      }
    },
    onError: (error) => {
      toast.error(`Failed to delete session: ${error.message}`);
    },
  });

  const isCreatingRef = React.useRef(false);

  React.useEffect(() => {
    // The AI workspace picks and creates its conversations itself.
    if (isWorkspace) return;
    if (!canUseChatScope) {
      previousScopeKeyRef.current = sessionScopeKey;
      setSelectedSessionId(undefined);
      return;
    }

    if (isLoading || isCreatingRef.current) return;

    const previousScopeKey = previousScopeKeyRef.current;
    const hasScopeChanged =
      previousScopeKey !== null && previousScopeKey !== sessionScopeKey;
    previousScopeKeyRef.current = sessionScopeKey;

    if (sessions.length > 0) {
      setSelectedSessionId((prev) => {
        // On connection/screen scope change, always switch to latest session
        // in the new scope.
        if (hasScopeChanged) {
          return sessions[0].id as unknown as number;
        }

        // Keep current selection only if it still exists in current scope.
        if (
          prev &&
          sessions.some((s) => (s.id as unknown as number) === prev)
        ) {
          return prev;
        }

        // Initial load or stale selection fallback.
        return sessions[0].id as unknown as number;
      });
      return;
    }
    if (canUseChatScope) {
      // Auto-create a default chat session for the project or connection
      isCreatingRef.current = true;
      createSession({
        title: 'New Chat',
        projectId: projectId ?? undefined,
        scope,
        connectionId,
        notebookId,
        pageId,
      });
    }
  }, [
    sessions,
    isLoading,
    projectId,
    connectionId,
    notebookId,
    pageId,
    scope,
    canUseChatScope,
    sessionScopeKey,
    createSession,
    isWorkspace,
  ]);

  // Reset isCreatingRef when isCreating state changes to false
  React.useEffect(() => {
    if (!isCreating) {
      isCreatingRef.current = false;
    }
  }, [isCreating]);

  const handleCreateNewSession = () => {
    if (canUseChatScope) {
      const sessionCount = sessions.length;
      const title = `Chat ${sessionCount + 1}`;
      createSession({
        title,
        projectId: projectId ?? undefined,
        scope,
        connectionId,
        notebookId,
        pageId,
      });
    }
  };

  const handleSessionSelect = (sessionId: number) => {
    setSelectedSessionId(sessionId);
  };

  const handleSessionDelete = (sessionId: number) => {
    deleteSession(sessionId);
  };

  const handleSessionRename = (sessionId: number, newTitle: string) => {
    updateSession({
      sessionId,
      updates: { title: newTitle },
    });
  };

  const [menuAnchor, setMenuAnchor] = React.useState<null | HTMLElement>(null);

  const handleMenuOpen = (e: React.MouseEvent<HTMLElement>) =>
    setMenuAnchor(e.currentTarget);
  const handleMenuClose = () => setMenuAnchor(null);

  const navigateToAISettings = (tab: string) => {
    handleMenuClose();
    navigate(aiSettingsPath(tab));
  };

  const [dismissedRunKey, setDismissedRunKey] = React.useState<string | null>(
    null,
  );
  const [completedDiscard, setCompletedDiscard] = React.useState<{
    runKey: string;
    paths: string[];
  } | null>(null);

  // Build a stable key for the current run: sessionId + step count fingerprint
  // Resets to null whenever a new stream starts (steps reset to [])
  const currentRunKey = React.useMemo(() => {
    if (!selectedSessionId || streamState.steps.length === 0) return null;
    // Use the first step's toolCallId as a stable run identifier
    const firstToolCallId =
      streamState.steps[0]?.toolCalls[0]?.id ?? String(Date.now());
    return `${selectedSessionId}:${firstToolCallId}`;
  }, [selectedSessionId, streamState.steps]);

  // Drag and drop state for entire ChatWindow
  const [isDragOver, setIsDragOver] = React.useState(false);

  // Handle file drops on entire ChatWindow
  const handleDragOver = React.useCallback((e: React.DragEvent) => {
    // Check if this has file path data (from Monaco tabs or tree files)
    const hasFilePath =
      e.dataTransfer.types.includes('application/x-file-path') ||
      e.dataTransfer.types.includes('text/plain');

    // Handle any drag with file paths (Monaco tabs or tree files)
    if (hasFilePath && scope === 'project') {
      e.preventDefault();
      e.stopPropagation();
      setIsDragOver(true);
    }
  }, []);

  const handleDragLeave = React.useCallback((e: React.DragEvent) => {
    // Only reset if we're leaving the ChatWindow entirely
    if (e.currentTarget === e.target) {
      setIsDragOver(false);
    }
  }, []);

  const handleDrop = React.useCallback(
    (e: React.DragEvent) => {
      const hasFilePath =
        e.dataTransfer.types.includes('application/x-file-path') ||
        e.dataTransfer.types.includes('text/plain');

      // Handle any drop with file paths (Monaco tabs or tree files)
      if (hasFilePath && scope === 'project') {
        e.preventDefault();
        e.stopPropagation();
        setIsDragOver(false);

        const filePath =
          e.dataTransfer.getData('application/x-file-path') ||
          e.dataTransfer.getData('text/plain');

        if (!filePath) return;

        const name = nodePath.basename(filePath) || filePath;
        const alreadyAdded = contextManager.additionalFiles.some(
          (f) => f.path === filePath,
        );

        if (!alreadyAdded) {
          contextManager.addFiles([
            { path: filePath, name, relativePath: name, fileType: 'other' },
          ]);
        }
      }
    },
    [contextManager],
  );

  // Reset dismissed state when a new stream starts
  React.useEffect(() => {
    if (streamState.isStreaming) {
      setDismissedRunKey(null);
      setCompletedDiscard(null);
    }
  }, [streamState.isStreaming]);

  // Derive changed files from completed stream
  const changedFiles = React.useMemo(() => {
    if (
      streamState.isStreaming ||
      !selectedSessionId ||
      !currentRunKey ||
      dismissedRunKey === currentRunKey
    ) {
      return [];
    }

    // The files the run's tool calls changed, as the renderer of each tool
    // reports them; one entry per file.
    const files = projectPath
      ? collectChangedFiles(
          toolCallRenderers,
          projectPath,
          streamState.steps.flatMap((step) => step.toolCalls),
        )
      : [];

    const completedPaths =
      completedDiscard?.runKey === currentRunKey
        ? new Set(completedDiscard.paths)
        : null;
    return files.filter((file) => !completedPaths?.has(file.path));
  }, [
    toolCallRenderers,
    streamState.steps,
    streamState.isStreaming,
    selectedSessionId,
    currentRunKey,
    dismissedRunKey,
    projectPath,
    completedDiscard,
  ]);

  const handleOpenFile = (path: string) => {
    // In the AI workspace the project screen is behind the chat: go to it.
    if (isWorkspace) openFileInIde(path);
    else openFile(path);
  };

  // A conversation of the AI workspace without messages starts in the middle:
  // the input under a question, with what can be asked as buttons.
  const startScreen =
    isWorkspace &&
    areMessagesLoaded &&
    sessionMessages.length === 0 &&
    !streamState.isStreaming &&
    !streamState.error &&
    !disabledReason &&
    providerSetupState === 'ready'
      ? chatScope?.emptyState
      : undefined;

  const changedFilesBlock = changedFiles.length > 0 && (
    <FilesChangedBlock
      files={changedFiles}
      onOpenFile={handleOpenFile}
      opensFilesOnKeep={!isWorkspace}
      onDismiss={() => {
        const mutationIds = changedFiles.flatMap((file) =>
          file.discard.action === 'rollback' ? [file.discard.mutationId] : [],
        );
        releaseFileMutations(mutationIds).catch(() => undefined);
        if (currentRunKey) setDismissedRunKey(currentRunKey);
      }}
      onDiscard={async () => {
        const results = await Promise.allSettled(
          changedFiles.map(async (file) => {
            if (file.discard.action === 'restore') {
              const restored = await projectsServices.saveFileContent({
                path: file.path,
                content: file.discard.content,
              });
              const restoredContent = restored
                ? await projectsServices.getFileContent({
                    path: file.path,
                  })
                : null;
              if (restoredContent !== file.discard.content) {
                throw new Error('Restored file verification failed.');
              }
            } else if (file.discard.action === 'rollback') {
              await restoreFileMutation(file.discard.mutationId);
            } else {
              await projectsServices.deleteItem({
                filePath: file.path,
              });
            }
          }),
        );
        const { successfulFiles, failedFiles } = partitionDiscardResults(
          changedFiles,
          results,
        );
        const failureCount = failedFiles.length;

        if (successfulFiles.length > 0) {
          if (currentRunKey) {
            setCompletedDiscard((previous) => ({
              runKey: currentRunKey,
              paths: Array.from(
                new Set([
                  ...(previous?.runKey === currentRunKey ? previous.paths : []),
                  ...successfulFiles.map((file) => file.path),
                ]),
              ),
            }));
          }

          successfulFiles
            .filter((file) => file.discard.action === 'delete')
            .forEach((file) => closeFile(file.path));
          try {
            await refreshFileTree();
          } catch {
            toast.warning(
              'File changes were discarded, but the project tree could not be refreshed.',
            );
          }

          const restoredFiles = successfulFiles.filter(
            (file) => file.discard.action !== 'delete',
          );
          await Promise.allSettled(
            restoredFiles.map((file) =>
              queryClient.invalidateQueries(['GET_FILE_CONTENT', file.path]),
            ),
          );
          restoredFiles.forEach((file) => openFile(file.path));
        }

        if (failureCount > 0) {
          toast.error(
            `Failed to discard ${failureCount} file ${failureCount === 1 ? 'change' : 'changes'}. The failed changes were kept for retry.`,
          );
          return;
        }

        if (currentRunKey) setDismissedRunKey(currentRunKey);
        toast.success('Agent file changes discarded.');
      }}
    />
  );

  const renderMessages = () => {
    if (disabledReason) {
      return (
        <Box
          sx={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 1.5,
            textAlign: 'center',
            px: 3,
          }}
        >
          <Typography variant="subtitle1" fontWeight={600}>
            AI Agent Disabled
          </Typography>
          <Typography variant="body2" color="text.secondary">
            {disabledReason}
          </Typography>
        </Box>
      );
    }

    if (providerSetupState === 'loading') {
      return (
        <Box
          sx={{
            flex: 1,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: 1.5,
          }}
        >
          <CircularProgress size={18} />
          <Typography variant="body2" color="text.secondary">
            Loading AI providers...
          </Typography>
        </Box>
      );
    }

    if (
      providerSetupState === 'no-providers' ||
      providerSetupState === 'no-active-provider'
    ) {
      return (
        <AIProviderSetupNotice
          state={providerSetupState}
          onOpenSettings={() => navigateToAISettings('Providers')}
        />
      );
    }

    return (
      <Box
        sx={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          position: 'relative',
          minWidth: 0,
          overflow: 'hidden',
        }}
      >
        <ChatMessageList
          sessionId={selectedSessionId}
          lastUsage={lastUsage}
          streamState={streamState}
          isAgentRunning={streamState.isStreaming}
          scope={scope}
          onConfirmTerminal={confirmTerminal}
          onClearError={clearError}
          onOpenFile={handleOpenFile}
          projectMemoryPrompt={
            scope === 'project' &&
            projectMemoryEnabled &&
            projectAgentContextExists === false &&
            !isDismissed
              ? {
                  fileName: PROJECT_AGENT_CONTEXT_FILE,
                  disabled: streamState.isStreaming,
                  onAccept: handleGenerateProjectContext,
                  onDecline: handleDismissProjectContext,
                }
              : undefined
          }
        />

        {!isWorkspace && changedFilesBlock && (
          <Box sx={{ px: 2, pb: 2 }}>{changedFilesBlock}</Box>
        )}
      </Box>
    );
  };

  // What the header holds in both looks: the buttons Studio and extensions
  // add, the buttons of the side panels, and the menu.
  const headerButtons = (
    <>
      {visibleIn(headerActions, chatContext).map((action) => (
        // eslint-disable-next-line react/jsx-props-no-spreading
        <action.Component key={action.id} {...chatContext} />
      ))}

      <ChatSidePanelButtons
        panels={sidePanels}
        openId={openSidePanel?.id ?? null}
        onToggle={(id) =>
          setOpenSidePanelId((open) => (open === id ? null : id))
        }
      />
    </>
  );

  const moreOptions = (
    <>
      <Tooltip title="More options">
        <IconButton
          size="small"
          onClick={handleMenuOpen}
          sx={{ width: 24, height: 24, padding: 0.25 }}
        >
          <MoreHoriz sx={{ fontSize: '0.875rem' }} />
        </IconButton>
      </Tooltip>

      <Menu
        anchorEl={menuAnchor}
        open={Boolean(menuAnchor)}
        onClose={handleMenuClose}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'right' }}
        transformOrigin={{ vertical: 'top', horizontal: 'right' }}
        slotProps={{
          paper: {
            sx: {
              minWidth: 190,
              py: 0.5,
              borderRadius: 1.5,
              border: 1,
              borderColor: 'divider',
              boxShadow: 6,
            },
          },
        }}
      >
        {visibleIn(headerMenuItems, chatContext).flatMap((item) => [
          item.dividerBefore ? (
            <Divider key={`${item.id}-divider`} sx={{ my: 0.5 }} />
          ) : null,
          <MenuItem
            key={item.id}
            onClick={() => {
              handleMenuClose();
              item.onSelect({ ...chatContext, navigate });
            }}
            dense
            sx={{
              minHeight: 34,
              px: 1.25,
              borderRadius: 0.75,
              mx: 0.5,
            }}
          >
            <ListItemIcon
              sx={{
                minWidth: 30,
                color: 'text.secondary',
                '& svg': { width: 17, height: 17 },
              }}
            >
              <item.icon />
            </ListItemIcon>
            <ListItemText
              primary={item.label}
              primaryTypographyProps={{ fontSize: '0.8rem' }}
            />
          </MenuItem>,
        ])}
      </Menu>
    </>
  );

  return (
    <ChatContextProvider value={chatContext}>
      <ChatPreviewProvider value={previewHost}>
        <ChatLookProvider value={isWorkspace ? 'workspace' : 'panel'}>
          <Paper
            // Raised, it is a little lighter in the dark theme; in the AI
            // workspace it has the colour of the main area it is in.
            elevation={isWorkspace ? 0 : 1}
            sx={{
              ...(isWorkspace ? { bgcolor: 'transparent' } : null),
              height: '100%',
              minHeight: 0, // allow children to shrink and scroll
              display: 'flex',
              flexDirection: 'column',
              borderRadius: 0,
              borderLeft: isWorkspace ? 'none' : '1px solid',
              borderColor: isDragOver ? 'primary.main' : 'divider',
              borderWidth: isDragOver ? '2px' : '1px',
              overflow: 'hidden',
              position: 'relative',
              transition: 'border-color 0.2s, border-width 0.2s',
            }}
            onDragOver={handleDragOver}
            onDragLeave={handleDragLeave}
            onDrop={handleDrop}
          >
            {/* Drag overlay indicator */}
            {isDragOver && (
              <Box
                sx={{
                  position: 'absolute',
                  inset: 0,
                  zIndex: 1000,
                  bgcolor: 'rgba(25, 118, 210, 0.08)',
                  border: '2px dashed',
                  borderColor: 'primary.main',
                  borderRadius: 0,
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  pointerEvents: 'none',
                }}
              >
                <Box
                  sx={{
                    bgcolor: 'background.paper',
                    px: 3,
                    py: 1.5,
                    borderRadius: 1,
                    boxShadow: 3,
                    display: 'flex',
                    alignItems: 'center',
                    gap: 1,
                  }}
                >
                  <AddIcon sx={{ color: 'primary.main', fontSize: 20 }} />
                  <Typography
                    variant="body2"
                    color="primary.main"
                    fontWeight={500}
                  >
                    Drop to add to context
                  </Typography>
                </Box>
              </Box>
            )}

            {/* Chat Header with Session Management */}
            {!isWorkspace && (
              <Box
                sx={{
                  px: 1,
                  pyb: 0.5,
                  boxShadow: '0 4px 12px rgba(0, 0, 0, 0.15)',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 0.5,
                  minHeight: 32,
                  minWidth: 0,
                  overflow: 'hidden',
                  position: 'relative',
                  zIndex: 1,
                }}
              >
                {/* Left side: active session title */}
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 0.75,
                    flex: 1,
                    minWidth: 0,
                    overflow: 'hidden',
                  }}
                >
                  {selectedSessionId &&
                    sessions.length > 0 &&
                    (() => {
                      const activeSession = sessions.find(
                        (s) =>
                          (s.id as unknown as number) === selectedSessionId,
                      );
                      return activeSession ? (
                        <>
                          <Tag
                            sx={{
                              fontSize: '0.75rem',
                              color: 'text.secondary',
                              ml: 0.5,
                            }}
                          />
                          <Typography
                            variant="caption"
                            sx={{
                              fontSize: '0.75rem',
                              fontWeight: 400,
                              color: 'text.secondary',
                              overflow: 'hidden',
                              textOverflow: 'ellipsis',
                              whiteSpace: 'nowrap',
                              minWidth: 0,
                              lineHeight: 1,
                            }}
                          >
                            {activeSession.title}
                          </Typography>
                        </>
                      ) : null;
                    })()}
                </Box>

                {/* Screen Context Badge */}
                {screenBadge && (
                  <Tooltip title={screenBadge.tooltip} arrow>
                    <Box
                      id={`ai-chat-screen-badge-${scope}`}
                      sx={{
                        flexShrink: 0,
                        fontSize: '0.5rem',
                        fontWeight: 700,
                        lineHeight: 1,
                        px: 0.75,
                        py: 0.25,
                        borderRadius: '4px',
                        bgcolor: screenBadge.color,
                        color: '#fff',
                        letterSpacing: '0.05em',
                        textTransform: 'uppercase',
                        cursor: 'help',
                      }}
                    >
                      {screenBadge.label}
                    </Box>
                  </Tooltip>
                )}

                {/* Right side controls - Session Management + Close */}
                <Box
                  sx={{
                    display: 'flex',
                    alignItems: 'center',
                    gap: 0.25,
                    flexShrink: 0,
                  }}
                >
                  {headerButtons}

                  <NewChatButton
                    onCreate={handleCreateNewSession}
                    disabled={!canUseChatScope || isLoading}
                    loading={isCreating}
                  />

                  <SessionHistoryButton
                    sessions={sessions}
                    selectedId={selectedSessionId}
                    onSelect={handleSessionSelect}
                    onDelete={handleSessionDelete}
                    onRename={handleSessionRename}
                    disabled={!canUseChatScope || isLoading}
                  />

                  {moreOptions}

                  <Tooltip title="Close">
                    <IconButton
                      size="small"
                      onClick={() => {
                        if (onClose) onClose();
                        else setIsChatOpen?.(false);
                      }}
                      sx={{
                        width: 24,
                        height: 24,
                        padding: 0.25,
                      }}
                    >
                      <Close sx={{ fontSize: '0.875rem' }} />
                    </IconButton>
                  </Tooltip>
                </Box>
              </Box>
            )}

            {/* In the AI workspace the same controls sit in its top bar, so
            the window has one bar. Starting and switching conversations is
            the sidebar's. */}
            {isWorkspace &&
              headerPortal &&
              createPortal(
                <>
                  {headerButtons}
                  {moreOptions}
                </>,
                headerPortal,
              )}

            <Box sx={{ flex: 1, minHeight: 0, display: 'flex' }}>
              <Box
                sx={{
                  position: 'relative',
                  flex: 1,
                  minWidth: 0,
                  minHeight: 0,
                  display: 'flex',
                  flexDirection: 'column',
                  justifyContent: startScreen ? 'center' : undefined,
                }}
              >
                {/* Messages Area. All of it scrolls, so the scrollbar is at
                    its edge; what is in it keeps to the column itself. */}
                <Box
                  sx={{
                    flex: startScreen ? '0 0 auto' : 1,
                    minHeight: 0,
                    display: 'flex',
                    flexDirection: 'column',
                  }}
                >
                  {startScreen ? (
                    <>
                      <img
                        src={rosettaIcon}
                        alt=""
                        style={{
                          width: 48,
                          height: 48,
                          alignSelf: 'center',
                          marginBottom: 14,
                        }}
                      />
                      <Typography
                        align="center"
                        sx={{ px: 2, mb: 3, fontSize: 24, fontWeight: 600 }}
                      >
                        {startScreen.title}
                      </Typography>
                    </>
                  ) : (
                    renderMessages()
                  )}
                </Box>

                {/* Input Area */}
                <Box
                  ref={inputAreaRef}
                  sx={
                    isWorkspace
                      ? {
                          // The input draws its own card here, with the
                          // model and the mode under it.
                          ...columnSx,
                          // Clear of the window's edges when it is narrow.
                          width: 'calc(100% - 32px)',
                          boxSizing: 'border-box',
                          pb: 1,
                          // In front of the conversation, which is not seen
                          // through it.
                          ...(startScreen
                            ? null
                            : {
                                position: 'absolute',
                                bottom: 0,
                                left: 0,
                                right: 0,
                                mx: 'auto',
                                zIndex: 2,
                                bgcolor: workspaceMainColor,
                              }),
                        }
                      : { borderTop: '1px solid', borderColor: 'divider' }
                  }
                >
                  {isWorkspace && changedFilesBlock && (
                    <Box sx={{ pb: 1 }}>{changedFilesBlock}</Box>
                  )}
                  {startScreen && newChatPlace && (
                    <Typography
                      color="text.secondary"
                      sx={{
                        // Starts where the typed text does: the card's
                        // border, padding, + button and gap, and the
                        // editor's own padding.
                        pl: '55px',
                        pb: 1,
                        fontSize: 13,
                      }}
                    >
                      This conversation will be added to{' '}
                      <Box
                        component="strong"
                        sx={{ color: 'text.primary', fontWeight: 600 }}
                      >
                        {newChatPlace.name}
                      </Box>
                      .{' '}
                      <Box
                        component="button"
                        type="button"
                        onClick={onLeaveNewChatPlace}
                        sx={{
                          p: 0,
                          border: 0,
                          bgcolor: 'transparent',
                          font: 'inherit',
                          color: 'inherit',
                          textDecoration: 'underline',
                          textUnderlineOffset: '2px',
                          cursor: 'pointer',
                          '&:hover': { color: 'text.primary' },
                        }}
                      >
                        Don’t add it to this {newChatPlace.kind}
                      </Box>
                    </Typography>
                  )}
                  <GradientBorder
                    loading={streamState.isStreaming && !isWorkspace}
                  >
                    <ChatInputBox
                      sessionId={selectedSessionId}
                      scope={scope}
                      isHidden={isHidden}
                      contextManager={contextManager}
                      isStreaming={streamState.isStreaming}
                      disabledReason={disabledReason}
                      onStartStream={(
                        content,
                        contextItems,
                        toolMode,
                        imageAttachmentIds,
                        imageAttachments,
                      ) =>
                        // toolMode is now forwarded from ChatInputBox (owns the toggle state)
                        startStream(
                          content,
                          contextItems,
                          // The model picked for the conversation; nothing
                          // next to a screen, where the active provider runs.
                          sessionModel.run.requestedModel,
                          toolMode ?? currentMode,
                          scope,
                          connectionId,
                          notebookId,
                          pageId,
                          projectMemoryEnabled,
                          imageAttachmentIds,
                          imageAttachments,
                          {
                            providerId: sessionModel.run.providerId,
                            effort: sessionModel.run.effort,
                          },
                        )
                      }
                      onCancelStream={cancelStream}
                      contextBreakdown={contextBreakdown}
                      suggestions={startScreen?.bullets}
                    />
                  </GradientBorder>
                </Box>
              </Box>
              {openSidePanel &&
                sidePanelPortal &&
                createPortal(
                  <ChatSidePanelPane
                    panel={openSidePanel}
                    context={chatContext}
                    onClose={() => setOpenSidePanelId(null)}
                  />,
                  sidePanelPortal,
                )}
            </Box>

            <MemoryConsentDialog providerSetupState={providerSetupState} />
          </Paper>
        </ChatLookProvider>
      </ChatPreviewProvider>
    </ChatContextProvider>
  );
};

import React from 'react';
import { toast } from 'react-toastify';
import {
  Box,
  IconButton,
  Tooltip,
  Menu,
  MenuItem,
  Typography,
} from '@mui/material';
import { useTheme } from '@mui/material/styles';
import ArrowUpwardIcon from '@mui/icons-material/ArrowUpward';
import StopIcon from '@mui/icons-material/Stop';
import QuestionAnswerOutlinedIcon from '@mui/icons-material/QuestionAnswerOutlined';
import CodeOutlinedIcon from '@mui/icons-material/CodeOutlined';
import AddIcon from '@mui/icons-material/Add';
import ImageOutlinedIcon from '@mui/icons-material/ImageOutlined';
import InsertDriveFileOutlinedIcon from '@mui/icons-material/InsertDriveFileOutlined';
import AttachFileOutlinedIcon from '@mui/icons-material/AttachFileOutlined';
import CloseIcon from '@mui/icons-material/Close';

import { FilePickerModal } from './FilePickerModal';

import { useGetAISettings } from '../../controllers/aiSettings.controller';

import {
  useGetAIProviders,
  useGetActiveAIProvider,
  useSetActiveAIProvider,
  type AIProvider,
} from '../../controllers/aiProviders.controller';
import {
  aiProviderIconOf,
  useAiProviderUis,
} from '../ai/providers/aiProviderUi';
import { TipTapEditor } from './TipTapEditor';
import { AutopilotToggle } from './AutopilotToggle';
import { WorkspaceModelPicker } from './WorkspaceModelPicker';
import { useChatLook } from './chatLook';
import { ContextTabs } from './ContextTabs';
import { useAutoRenameSession } from '../../hooks/useAutoRenameSession';
import { htmlToPlainText } from '../../utils/chatHelpers';
import { useAppContext } from '../../hooks';
import { useContextManager } from '../../hooks/useContextManager';
import { useToolMode } from '../../hooks/useToolMode';
import { ContextUsageRing } from './ContextUsageRing';
import type { ContextUsageBreakdown } from './ContextUsageRing';
import { getUserMessageLimitError } from '../../../types/agentEvents';
import {
  selectChatImages,
  previewChatImage,
  releaseChatImages,
} from '../../services/agent.service';
import { ImageLightbox } from './ImageLightbox';
import {
  useChatCommands,
  useChatContext,
  useChatInputActions,
  visibleIn,
} from './contributions';
import {
  ChatCommandMenu,
  matchSlashCommands,
  parseSlashCommand,
  slashQueryOfHtml,
  type SlashCommandItem,
} from './slashCommands';
import {
  useAiCommands,
  useAttachmentKinds,
} from '../../controllers/aiChat.controller';
import {
  ipcErrorMessage,
  resolveAiCommandPrompt,
  selectAttachments,
} from '../../services/aiChat.service';
import {
  MAX_CHAT_ATTACHMENTS_PER_MESSAGE,
  MAX_CHAT_IMAGES_PER_MESSAGE,
  type ChatImageAttachment,
  type ChatTextAttachment,
} from '../../../types/chatAttachments';

// ---------------------------------------------------------------------------
// InputImageChip — thumbnail chip shown in the composer before sending
// ---------------------------------------------------------------------------

interface InputImageChipProps {
  image: ChatImageAttachment;
  onRemove: () => void;
}

const InputImageChip: React.FC<InputImageChipProps> = ({ image, onRemove }) => {
  const [dataUrl, setDataUrl] = React.useState<string | null>(null);
  const [lightboxOpen, setLightboxOpen] = React.useState(false);

  React.useEffect(() => {
    let cancelled = false;
    const load = async () => {
      try {
        const res = await previewChatImage(image.id, image.conversationId);
        if (!cancelled) setDataUrl(res.dataUrl);
      } catch {
        // silently ignore — image just won't show
      }
    };
    load();
    return () => {
      cancelled = true;
    };
  }, [image.id]);

  return (
    <>
      <Box
        sx={{
          position: 'relative',
          width: 48,
          height: 48,
          borderRadius: 0.75,
          border: '1px solid',
          borderColor: 'divider',
          overflow: 'hidden',
          flexShrink: 0,
          cursor: 'pointer',
          '&:hover .remove-btn': { opacity: 1 },
        }}
        onClick={() => setLightboxOpen(true)}
        title={image.name}
      >
        {dataUrl ? (
          <Box
            component="img"
            src={dataUrl}
            alt={image.name}
            sx={{
              width: '100%',
              height: '100%',
              objectFit: 'cover',
              display: 'block',
            }}
          />
        ) : (
          <Box
            sx={{
              width: '100%',
              height: '100%',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: 'action.hover',
            }}
          >
            <ImageOutlinedIcon sx={{ fontSize: 18, color: 'text.disabled' }} />
          </Box>
        )}
        {/* Remove button */}
        <IconButton
          className="remove-btn"
          size="small"
          aria-label={`Remove ${image.name}`}
          onClick={(e) => {
            e.stopPropagation();
            onRemove();
          }}
          sx={{
            position: 'absolute',
            top: 1,
            right: 1,
            p: 0.125,
            opacity: 0,
            transition: 'opacity 0.15s',
            bgcolor: 'rgba(0,0,0,0.55)',
            color: 'white',
            '&:hover': { bgcolor: 'rgba(0,0,0,0.8)' },
            fontSize: 10,
            width: 16,
            height: 16,
          }}
        >
          <CloseIcon sx={{ fontSize: 10 }} />
        </IconButton>
      </Box>

      <ImageLightbox
        id={image.id}
        conversationId={image.conversationId}
        name={image.name}
        open={lightboxOpen}
        onClose={() => setLightboxOpen(false)}
      />
    </>
  );
};

// The editor takes HTML; text set from outside is kept literal.
const plainTextToEditorHtml = (text: string): string =>
  text
    ? `<p>${text
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')}</p>`
    : '';

interface ChatInputBoxProps {
  sessionId?: number;
  scope?: string;
  contextManager?: ReturnType<typeof useContextManager>;
  isStreaming?: boolean;
  onStartStream?: (
    content: string,
    contextItems?: any[],
    toolMode?: 'chat' | 'agent',
    imageAttachmentIds?: string[],
    imageAttachments?: ChatImageAttachment[],
  ) => Promise<boolean>;
  onCancelStream?: () => void;
  contextBreakdown?: ContextUsageBreakdown | null;
  disabledReason?: string | null;
}

export const ChatInputBox: React.FC<ChatInputBoxProps> = ({
  sessionId,
  scope = 'project',
  contextManager,
  isStreaming,
  onStartStream,
  onCancelStream,
  contextBreakdown,
  disabledReason,
}) => {
  const theme = useTheme();
  const isDarkMode = theme.palette.mode === 'dark';
  // The AI workspace shows the same input larger and rounded.
  const isWorkspaceLook = useChatLook() === 'workspace';
  const [input, setInput] = React.useState('');
  // Counts up when the editor should take the focus (after dictation).
  const [focusRequest, setFocusRequest] = React.useState(0);
  const [isFilePickerOpen, setIsFilePickerOpen] = React.useState(false);
  const [addMenuAnchor, setAddMenuAnchor] = React.useState<null | HTMLElement>(
    null,
  );
  const [images, setImages] = React.useState<ChatImageAttachment[]>([]);
  const [isSelectingImages, setIsSelectingImages] = React.useState(false);
  // Files attached as text, sent with the next message as context items.
  const [attachments, setAttachments] = React.useState<ChatTextAttachment[]>(
    [],
  );
  const [isSelectingAttachments, setIsSelectingAttachments] =
    React.useState(false);
  // The command the menu on "/" has marked, for the name typed at the time.
  const [commandMark, setCommandMark] = React.useState({ query: '', index: 0 });
  // What was typed when Escape closed the command menu.
  const [commandMenuClosedFor, setCommandMenuClosedFor] = React.useState<
    string | null
  >(null);
  const [isRunningCommand, setIsRunningCommand] = React.useState(false);
  const editorBoxRef = React.useRef<HTMLDivElement | null>(null);
  const [modeMenuAnchor, setModeMenuAnchor] =
    React.useState<null | HTMLElement>(null);
  const [providerMenuAnchor, setProviderMenuAnchor] =
    React.useState<null | HTMLElement>(null);

  const { pendingMessage, setPendingMessage } = useAppContext();
  const chatContext = useChatContext();
  const inputActions = useChatInputActions();
  const windowCommands = useChatCommands();

  // Use provided context manager or create a fallback
  const fallbackContextManager = useContextManager();
  const activeContextManager = contextManager || fallbackContextManager;

  // Tool mode state (replaces useAgentMode)
  const { isCodeMode, currentMode, setToolMode } = useToolMode(sessionId);

  const { data: aiSettings } = useGetAISettings();

  const { data: providers = [] } = useGetAIProviders();
  const { data: activeProvider } = useGetActiveAIProvider();
  const { mutate: setActiveProvider, isLoading: switching } =
    useSetActiveAIProvider();

  // All messages now route through the agent path
  const isLoading = isStreaming;
  const isCanceling = false;
  const isBlocked = !!disabledReason;
  const inputDisabled = isLoading || isBlocked;
  const supportsFileContext = scope === 'project';

  const { data: attachmentKinds = [] } = useAttachmentKinds(
    scope,
    Boolean(addMenuAnchor),
  );

  // The menu on "/": the commands of the window and of the main process
  // whose name matches what is typed after the slash.
  const slashQuery = React.useMemo(
    () => (inputDisabled ? null : slashQueryOfHtml(input)),
    [input, inputDisabled],
  );
  const { data: mainCommands } = useAiCommands(scope, slashQuery !== null);
  const commandItems = React.useMemo<SlashCommandItem[]>(
    () =>
      slashQuery === null
        ? []
        : matchSlashCommands(
            [
              ...visibleIn(windowCommands, chatContext),
              ...(mainCommands ?? []),
            ],
            slashQuery,
          ),
    [slashQuery, windowCommands, chatContext, mainCommands],
  );
  const commandMenuOpen =
    commandItems.length > 0 && commandMenuClosedFor !== input;
  const activeCommandIndex =
    commandMark.query === slashQuery
      ? Math.min(commandMark.index, commandItems.length - 1)
      : 0;

  // Auto-rename session hook
  const { autoRename } = useAutoRenameSession(sessionId);

  // Use the utility function instead of inline implementation
  const plainText = React.useMemo(() => htmlToPlainText(input), [input]);
  const messageLimitError = React.useMemo(
    () =>
      getUserMessageLimitError(
        plainText.trim(),
        contextBreakdown?.contextWindow ?? 32_000,
      ),
    [plainText, contextBreakdown?.contextWindow],
  );

  const selectedProvider = React.useMemo(() => {
    const id = activeProvider?.id?.toString();
    return providers.find((p) => p.id?.toString() === id) || null;
  }, [providers, activeProvider]);

  const getProviderModel = React.useCallback((provider?: AIProvider | null) => {
    if (!provider?.config) return '';
    try {
      const config =
        typeof provider.config === 'string'
          ? JSON.parse(provider.config)
          : provider.config;
      return config?.model || config?.modelId || '';
    } catch {
      return '';
    }
  }, []);

  const selectedModelLabel =
    getProviderModel(selectedProvider) ||
    selectedProvider?.name ||
    'No AI Provider';

  const providerKinds = useAiProviderUis();
  const selectedIcon = aiProviderIconOf(providerKinds, selectedProvider?.type);

  // All messages now route through the agent path
  const handleSendAgentMessage = async (messageContent: string) => {
    if (!sessionId || !onStartStream) return;

    const agentContextItems = supportsFileContext
      ? await activeContextManager.getContextItemsWithAdditionalFiles()
      : [];
    const activeFileContext = supportsFileContext
      ? activeContextManager.selectedFileContext
      : undefined;
    if (
      aiSettings?.chat?.autoIncludeFileContext !== false &&
      activeFileContext &&
      !agentContextItems.some(
        (item) => item.metadata?.path === activeFileContext.metadata?.path,
      )
    ) {
      agentContextItems.unshift(activeFileContext);
    }

    // Snapshot current drafts before clearing.
    const pendingImages = [...images];
    const pendingAttachments = [...attachments];
    agentContextItems.push(...pendingAttachments);

    // Clear the composer immediately; the optimistic user turn remains visible
    // while the request runs or reports an execution error.
    setInput('');
    setImages([]);
    setAttachments([]);
    activeContextManager.clearAdditionalFiles();

    autoRename(
      messageContent || pendingAttachments[0]?.name || 'Image conversation',
    );
    await onStartStream(
      messageContent,
      agentContextItems.length > 0 ? agentContextItems : undefined,
      currentMode,
      pendingImages.map((image) => image.id),
      pendingImages,
    );
  };

  /** Resolves false when the message was not sent (the chat cannot take it). */
  const handleSendMessage = async (content?: string): Promise<boolean> => {
    if (disabledReason) return false;

    const messageContent = content || plainText.trim();
    const limitError = getUserMessageLimitError(
      messageContent,
      contextBreakdown?.contextWindow ?? 32_000,
    );
    if (limitError) return false;
    if (
      sessionId &&
      (messageContent || images.length > 0 || attachments.length > 0) &&
      activeProvider
    ) {
      await handleSendAgentMessage(messageContent);
      return true;
    }
    return false;
  };

  /**
   * What an action next to Send (dictation) sends. Text the chat cannot
   * take right now is put into the input, so what was said is not lost.
   */
  const sendFromAction = async (text?: string) => {
    const sent = await handleSendMessage(text);
    if (!sent && text) {
      setInput(plainTextToEditorHtml(text));
      setFocusRequest((count) => count + 1);
    }
  };

  /**
   * Runs what was typed as a slash command. A command of the window runs
   * here; one of the main process (an extension's, a skill, an MCP prompt)
   * is asked for its prompt, which is sent as the message. False when the
   * chat has no such command: what was typed is then an ordinary message.
   */
  const runSlashCommand = async (
    name: string,
    args: string,
  ): Promise<boolean> => {
    const windowCommand = visibleIn(windowCommands, chatContext).find(
      (command) => command.name === name,
    );
    if (windowCommand) {
      setInput('');
      try {
        await windowCommand.run({
          ...chatContext,
          args,
          setText: (text) => setInput(plainTextToEditorHtml(text)),
          send: (text) => {
            handleSendMessage(text);
          },
        });
      } catch (error) {
        toast.error(ipcErrorMessage(error, `/${name} failed.`));
      }
      return true;
    }

    if (!sessionId || !activeProvider) return false;
    try {
      const prompt = await resolveAiCommandPrompt(name, args, {
        scope,
        conversationId: sessionId,
        projectPath: chatContext.projectPath,
        connectionId: chatContext.connectionId,
        notebookId: chatContext.notebookId,
        pageId: chatContext.pageId,
      });
      if (prompt === null) return false;
      const limitError = getUserMessageLimitError(
        prompt,
        contextBreakdown?.contextWindow ?? 32_000,
      );
      if (limitError) {
        toast.error(limitError);
        return true;
      }
      await handleSendAgentMessage(prompt);
    } catch (error) {
      toast.error(ipcErrorMessage(error, `/${name} failed.`));
    }
    return true;
  };

  const handleSend = async () => {
    if (isRunningCommand) return;
    const command = disabledReason ? null : parseSlashCommand(plainText);
    if (command) {
      setIsRunningCommand(true);
      try {
        if (await runSlashCommand(command.name, command.args)) return;
      } finally {
        setIsRunningCommand(false);
      }
    }
    await handleSendMessage();
  };

  // Puts a command of the menu into the input, ready for its arguments.
  const completeCommand = (command: SlashCommandItem) => {
    setInput(plainTextToEditorHtml(`/${command.name} `));
  };

  // Enter on a command of the menu runs it without arguments.
  const runMarkedCommand = async (command: SlashCommandItem) => {
    setIsRunningCommand(true);
    try {
      // A command that is gone by now is left typed out.
      if (!(await runSlashCommand(command.name, ''))) completeCommand(command);
    } finally {
      setIsRunningCommand(false);
    }
  };

  // The keys of the open command menu; the caret stays in the input.
  const handleEditorKeyDown = (event: KeyboardEvent): boolean => {
    if (!commandMenuOpen || slashQuery === null) return false;
    const count = commandItems.length;
    switch (event.key) {
      case 'ArrowDown':
        setCommandMark({
          query: slashQuery,
          index: (activeCommandIndex + 1) % count,
        });
        return true;
      case 'ArrowUp':
        setCommandMark({
          query: slashQuery,
          index: (activeCommandIndex - 1 + count) % count,
        });
        return true;
      case 'Tab':
        completeCommand(commandItems[activeCommandIndex]);
        return true;
      case 'Enter':
        if (event.shiftKey || isRunningCommand) return false;
        runMarkedCommand(commandItems[activeCommandIndex]);
        return true;
      case 'Escape':
        setCommandMenuClosedFor(input);
        return true;
      default:
        return false;
    }
  };

  const handleCancel = () => {
    if (!sessionId) return;
    if (onCancelStream) onCancelStream();
  };

  const handleSelectImages = async () => {
    if (!sessionId || isSelectingImages) return;
    setAddMenuAnchor(null);
    if (images.length >= MAX_CHAT_IMAGES_PER_MESSAGE) {
      toast.error(
        `Attach at most ${MAX_CHAT_IMAGES_PER_MESSAGE} images per message.`,
      );
      return;
    }
    setIsSelectingImages(true);
    try {
      const selected = await selectChatImages(
        sessionId,
        MAX_CHAT_IMAGES_PER_MESSAGE - images.length,
      );
      setImages((existing) => [...existing, ...selected]);
    } catch (error) {
      toast.error(
        error instanceof Error
          ? error.message
          : 'Unable to attach images. Please try again.',
      );
    } finally {
      setIsSelectingImages(false);
    }
  };

  const handleSelectAttachments = async () => {
    if (!sessionId || isSelectingAttachments) return;
    setAddMenuAnchor(null);
    if (attachments.length >= MAX_CHAT_ATTACHMENTS_PER_MESSAGE) {
      toast.error(
        `Attach at most ${MAX_CHAT_ATTACHMENTS_PER_MESSAGE} files per message.`,
      );
      return;
    }
    setIsSelectingAttachments(true);
    try {
      const selected = await selectAttachments(
        scope,
        sessionId,
        MAX_CHAT_ATTACHMENTS_PER_MESSAGE - attachments.length,
      );
      setAttachments((existing) =>
        [
          ...existing,
          // A file picked again replaces its earlier copy.
          ...selected,
        ].filter(
          (item, index, all) =>
            all.findIndex(
              (other) => other.metadata.path === item.metadata.path,
            ) === index,
        ),
      );
    } catch (error) {
      toast.error(
        ipcErrorMessage(error, 'Unable to attach the file. Please try again.'),
      );
    } finally {
      setIsSelectingAttachments(false);
    }
  };

  // Release staged images when the session changes so prior-session
  // attachments are never sent in the new conversation.
  React.useEffect(() => {
    return () => {
      setAttachments([]);
      // Capture the current snapshot before teardown.
      setImages((current) => {
        if (current.length > 0 && sessionId) {
          releaseChatImages(
            sessionId,
            current.map((img) => img.id),
          ).catch(() => {});
        }
        return [];
      });
    };
  }, [sessionId]);

  React.useEffect(() => {
    if (
      pendingMessage &&
      sessionId &&
      activeProvider &&
      !isLoading &&
      !disabledReason
    ) {
      setTimeout(() => {
        handleSendMessage(pendingMessage);
        setPendingMessage(null);
        setInput('');
      }, 500);
    }
  }, [pendingMessage, sessionId, activeProvider, isLoading, disabledReason]);

  return (
    <Box
      sx={{ display: 'flex', flexDirection: 'column', position: 'relative' }}
    >
      {/* Context file chips (manually added files only) */}
      {supportsFileContext &&
        activeContextManager.additionalFiles.length > 0 && (
          <ContextTabs contextManager={activeContextManager} />
        )}
      {images.length > 0 && (
        <Box
          sx={{
            px: 1.5,
            pt: 0.75,
            display: 'flex',
            gap: 0.5,
            flexWrap: 'wrap',
          }}
        >
          {images.map((image) => (
            <InputImageChip
              key={image.id}
              image={image}
              onRemove={() =>
                setImages((existing) => {
                  releaseChatImages(image.conversationId, [image.id]).catch(
                    () => {},
                  );
                  return existing.filter((item) => item.id !== image.id);
                })
              }
            />
          ))}
        </Box>
      )}

      {attachments.length > 0 && (
        <Box
          sx={{
            px: 1.5,
            pt: 0.75,
            display: 'flex',
            gap: 0.5,
            flexWrap: 'wrap',
          }}
        >
          {attachments.map((attachment) => (
            <Box
              key={attachment.metadata.path}
              title={`${attachment.metadata.path}\n${attachment.description}`}
              sx={{
                display: 'flex',
                alignItems: 'center',
                gap: 0.5,
                maxWidth: 220,
                pl: 0.75,
                pr: 0.25,
                py: 0.125,
                border: '1px solid',
                borderColor: 'divider',
                borderRadius: 0.75,
              }}
            >
              <AttachFileOutlinedIcon
                sx={{ fontSize: 12, color: 'text.secondary' }}
              />
              <Typography
                variant="caption"
                noWrap
                sx={{ fontSize: 11, minWidth: 0 }}
              >
                {attachment.name}
              </Typography>
              <IconButton
                size="small"
                aria-label={`Remove ${attachment.name}`}
                onClick={() =>
                  setAttachments((existing) =>
                    existing.filter((item) => item !== attachment),
                  )
                }
                sx={{ p: 0.125 }}
              >
                <CloseIcon sx={{ fontSize: 12 }} />
              </IconButton>
            </Box>
          ))}
        </Box>
      )}

      <ChatCommandMenu
        anchorEl={commandMenuOpen ? editorBoxRef.current : null}
        commands={commandItems}
        activeIndex={activeCommandIndex}
        onActivate={(index) =>
          setCommandMark({ query: slashQuery ?? '', index })
        }
        onPick={completeCommand}
      />
      <Box
        sx={{
          px: isWorkspaceLook ? 1.25 : 1,
          pt: isWorkspaceLook ? 1.25 : 1,
          pb: 0.25,
          display: 'flex',
          alignItems: 'center',
          gap: 1,
        }}
      >
        <Box
          ref={editorBoxRef}
          sx={{
            flex: 1,
            minWidth: 0,
            minHeight: 36,
            maxHeight: '40vh',
            overflow: 'auto',
            borderRadius: theme.spacing(0.75),
          }}
        >
          <TipTapEditor
            value={input}
            onChange={setInput}
            placeholder={
              disabledReason ??
              (isWorkspaceLook
                ? 'Ask anything, / for commands'
                : 'Type a message...')
            }
            disabled={inputDisabled}
            onSubmit={handleSend}
            onKeyDown={handleEditorKeyDown}
            focusRequest={focusRequest}
          />
        </Box>
      </Box>
      <Box
        sx={{
          px: 1.5,
          pb: isWorkspaceLook ? 1.25 : 1,
          display: 'flex',
          alignItems: 'center',
          gap: isWorkspaceLook ? 1 : 0.75,
        }}
      >
        {/* + button to add context files */}
        <>
          <Tooltip
            title={disabledReason ?? 'Add context...'}
            placement="top"
            arrow
            enterDelay={500}
          >
            <IconButton
              size="small"
              onClick={(event) => {
                if (!isBlocked) setAddMenuAnchor(event.currentTarget);
              }}
              disabled={isBlocked}
              sx={{
                width: isWorkspaceLook ? 28 : 20,
                height: isWorkspaceLook ? 28 : 20,
                color: 'text.secondary',
                border: `1px solid ${theme.palette.divider}`,
                borderRadius: isWorkspaceLook ? '50%' : 0.5,
                '&:hover': {
                  color: 'text.primary',
                  bgcolor: 'action.hover',
                  borderColor: 'text.secondary',
                },
              }}
            >
              <AddIcon sx={{ fontSize: isWorkspaceLook ? '1rem' : '0.8rem' }} />
            </IconButton>
          </Tooltip>

          <Menu
            anchorEl={addMenuAnchor}
            open={Boolean(addMenuAnchor)}
            onClose={() => setAddMenuAnchor(null)}
            anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
            transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
            PaperProps={{ sx: { mt: -0.5, minWidth: 160 } }}
            MenuListProps={{ sx: { py: 0.5 } }}
          >
            <MenuItem
              onClick={handleSelectImages}
              disabled={isSelectingImages}
              sx={{ py: 0.5, px: 1.5, minHeight: 'auto' }}
            >
              <ImageOutlinedIcon
                sx={{ fontSize: 14, mr: 1, color: 'text.secondary' }}
              />
              <Typography variant="body2" sx={{ fontSize: 12 }}>
                Upload image
              </Typography>
            </MenuItem>
            {attachmentKinds.length > 0 && (
              <MenuItem
                onClick={handleSelectAttachments}
                disabled={isSelectingAttachments}
                sx={{ py: 0.5, px: 1.5, minHeight: 'auto' }}
              >
                <AttachFileOutlinedIcon
                  sx={{ fontSize: 14, mr: 1, color: 'text.secondary' }}
                />
                <Typography variant="body2" sx={{ fontSize: 12 }}>
                  Attach file
                </Typography>
              </MenuItem>
            )}
            {supportsFileContext && (
              <MenuItem
                onClick={() => {
                  setAddMenuAnchor(null);
                  setIsFilePickerOpen(true);
                }}
                sx={{ py: 0.5, px: 1.5, minHeight: 'auto' }}
              >
                <InsertDriveFileOutlinedIcon
                  sx={{ fontSize: 14, mr: 1, color: 'text.secondary' }}
                />
                <Typography variant="body2" sx={{ fontSize: 12 }}>
                  Files
                </Typography>
              </MenuItem>
            )}
          </Menu>

          {supportsFileContext && (
            <FilePickerModal
              open={isFilePickerOpen}
              onClose={() => setIsFilePickerOpen(false)}
              onSelect={(selectedFiles) => {
                const currentPaths = activeContextManager.additionalFiles.map(
                  (f) => f.path,
                );
                const toAdd = selectedFiles
                  .filter((f) => !currentPaths.includes(f.path))
                  .map((f) => ({ ...f, fileType: f.fileType ?? 'other' }));
                if (toAdd.length > 0) activeContextManager.addFiles(toAdd);
                setIsFilePickerOpen(false);
              }}
              selectedFiles={activeContextManager.additionalFiles.map(
                (f) => f.path,
              )}
              excludeFiles={activeContextManager.additionalFiles.map(
                (f) => f.path,
              )}
            />
          )}
        </>

        {/* Agent/Chat Mode Selector - Custom Dropdown */}
        <Box
          onClick={(e) => {
            if (!inputDisabled) {
              setModeMenuAnchor(e.currentTarget);
            }
          }}
          sx={{
            display: 'flex',
            alignItems: 'center',
            position: 'relative',
            border: '1px solid',
            borderColor: 'divider',
            opacity: isBlocked ? 0.6 : 1,
            cursor: inputDisabled ? 'default' : 'pointer',
            '&:hover': {
              bgcolor: inputDisabled ? 'transparent' : 'action.hover',
            },
            ...(isWorkspaceLook
              ? {
                  gap: 0.5,
                  height: 28,
                  px: 1.25,
                  borderRadius: 999,
                  flexShrink: 0,
                }
              : { gap: 0.25, borderRadius: 0.5, px: 0.5, py: 0.125 }),
          }}
        >
          {isCodeMode ? (
            <CodeOutlinedIcon
              sx={{
                fontSize: isWorkspaceLook ? 16 : 14,
                color: 'text.secondary',
              }}
            />
          ) : (
            <QuestionAnswerOutlinedIcon
              sx={{
                fontSize: isWorkspaceLook ? 16 : 14,
                color: 'text.secondary',
              }}
            />
          )}
          <Typography
            variant="caption"
            sx={{
              fontSize: isWorkspaceLook ? 12.5 : 11,
              color: 'text.primary',
              userSelect: 'none',
            }}
          >
            {isCodeMode ? 'Code' : 'Ask'}
          </Typography>
        </Box>

        {/* Autopilot: nothing is asked while it is on. It can be switched
            while the assistant works, so a run in flight does not lock it. */}
        <AutopilotToggle conversationId={sessionId} disabled={isBlocked} />

        {/* The model. The AI workspace picks one per conversation; next to a
            screen the chip switches the active provider of Studio. */}
        {isWorkspaceLook && (
          <WorkspaceModelPicker
            sessionId={sessionId}
            disabled={inputDisabled}
          />
        )}

        {/* AI Provider Selector - Custom Dropdown */}
        {!isWorkspaceLook && (
          <Box
            onClick={(e) =>
              !switching &&
              !inputDisabled &&
              setProviderMenuAnchor(e.currentTarget)
            }
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.5,
              position: 'relative',
              borderRadius: 0.5,
              px: 0.5,
              py: 0.125,
              border: '1px solid',
              borderColor: 'divider',
              opacity: isBlocked ? 0.6 : 1,
              cursor: switching || inputDisabled ? 'default' : 'pointer',
              '&:hover': {
                bgcolor:
                  switching || inputDisabled ? 'transparent' : 'action.hover',
              },
            }}
          >
            <Box
              component="img"
              src={selectedIcon.src}
              sx={{
                width: 10,
                height: 10,
                filter:
                  isDarkMode && selectedIcon.monochrome
                    ? 'brightness(0) invert(1) opacity(0.85)'
                    : undefined,
              }}
            />
            <Typography
              variant="caption"
              sx={{
                fontSize: 11,
                color: 'text.primary',
                userSelect: 'none',
                maxWidth: 180,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
              }}
            >
              {selectedModelLabel}
            </Typography>
          </Box>
        )}

        {/* Context usage ring — right of provider selector */}
        <ContextUsageRing
          breakdown={contextBreakdown ?? null}
          size={isWorkspaceLook ? 20 : 16}
        />

        <Menu
          anchorEl={providerMenuAnchor}
          open={Boolean(providerMenuAnchor)}
          onClose={() => setProviderMenuAnchor(null)}
          anchorOrigin={{ vertical: 'top', horizontal: 'left' }}
          transformOrigin={{ vertical: 'bottom', horizontal: 'left' }}
          PaperProps={{ sx: { mt: -0.5, minWidth: 200, maxHeight: 300 } }}
          MenuListProps={{ sx: { py: 0.5 } }}
        >
          {providers.length === 0 ? (
            <MenuItem disabled sx={{ py: 0.5, px: 1.5, minHeight: 'auto' }}>
              <Typography
                variant="caption"
                sx={{ fontSize: 11, color: 'text.secondary' }}
              >
                No AI providers configured
              </Typography>
            </MenuItem>
          ) : (
            providers.map((p: AIProvider) => {
              const providerIcon = aiProviderIconOf(providerKinds, p.type);
              const modelLabel = getProviderModel(p) || p.type;
              return (
                <MenuItem
                  key={p.id}
                  selected={p.id === activeProvider?.id}
                  onClick={() => {
                    setActiveProvider(p.id?.toString() ?? '');
                    setProviderMenuAnchor(null);
                  }}
                  sx={{ py: 0.5, px: 1.5, minHeight: 'auto' }}
                >
                  <Box
                    component="img"
                    src={providerIcon.src}
                    sx={{
                      width: 16,
                      height: 16,
                      mr: 1,
                      filter:
                        isDarkMode && providerIcon.monochrome
                          ? 'brightness(0) invert(1) opacity(0.85)'
                          : undefined,
                    }}
                  />
                  <Box sx={{ flex: 1 }}>
                    <Typography
                      variant="body2"
                      sx={{ fontSize: 12, fontWeight: 500, lineHeight: 1.4 }}
                    >
                      {p.name}
                    </Typography>
                    <Typography
                      variant="caption"
                      sx={{
                        fontSize: 10,
                        color: 'text.secondary',
                        lineHeight: 1.2,
                      }}
                    >
                      {modelLabel}
                    </Typography>
                  </Box>
                </MenuItem>
              );
            })
          )}
        </Menu>

        <Menu
          anchorEl={modeMenuAnchor}
          open={Boolean(modeMenuAnchor)}
          onClose={() => setModeMenuAnchor(null)}
          anchorOrigin={{
            vertical: 'top',
            horizontal: 'left',
          }}
          transformOrigin={{
            vertical: 'bottom',
            horizontal: 'left',
          }}
          PaperProps={{
            sx: {
              mt: -0.5,
              minWidth: 200,
            },
          }}
          MenuListProps={{
            sx: {
              py: 0.5,
            },
          }}
        >
          <MenuItem
            selected={currentMode === 'chat'}
            onClick={() => {
              setToolMode('chat');
              setModeMenuAnchor(null);
            }}
            sx={{
              py: 0.5,
              px: 1.5,
              minHeight: 'auto',
            }}
          >
            <QuestionAnswerOutlinedIcon
              sx={{ fontSize: 16, mr: 1, color: 'text.secondary' }}
            />
            <Box>
              <Typography
                variant="body2"
                sx={{ fontWeight: currentMode === 'chat' ? 600 : 400 }}
              >
                Ask
              </Typography>
              <Typography variant="caption" color="text.disabled">
                Ask questions about your project
              </Typography>
            </Box>
          </MenuItem>
          <MenuItem
            selected={currentMode === 'agent'}
            onClick={() => {
              setToolMode('agent');
              setModeMenuAnchor(null);
            }}
            sx={{
              py: 0.5,
              px: 1.5,
              minHeight: 'auto',
            }}
          >
            <CodeOutlinedIcon
              sx={{ fontSize: 16, mr: 1, color: 'text.secondary' }}
            />
            <Box>
              <Typography
                variant="body2"
                sx={{ fontWeight: currentMode === 'agent' ? 600 : 400 }}
              >
                Code
              </Typography>
              <Typography variant="caption" color="text.disabled">
                Autonomously explore and edit code
              </Typography>
            </Box>
          </MenuItem>
        </Menu>

        <Box sx={{ flex: 1 }} />

        {/* What Studio and extensions put next to the Send button */}
        {visibleIn(inputActions, chatContext).map((action) => (
          <action.Component
            key={action.id}
            // eslint-disable-next-line react/jsx-props-no-spreading
            {...chatContext}
            text={plainText}
            setText={(text) => {
              setInput(plainTextToEditorHtml(text));
              // The focus is on the action's button: the words are typed
              // on (or sent with Enter) without a click into the input.
              setFocusRequest((count) => count + 1);
            }}
            send={(text) => {
              sendFromAction(text);
            }}
            disabled={inputDisabled || !sessionId}
          />
        ))}

        {isStreaming && (
          <span
            style={{
              fontSize: isWorkspaceLook ? 12 : 11,
              color: theme.palette.text.disabled,
            }}
          >
            Generating…
          </span>
        )}
        {(() => {
          if (isLoading) {
            return (
              <Tooltip
                title={isCodeMode ? 'Stop code generation' : 'Stop generation'}
                placement="top"
                arrow
                disableInteractive
              >
                <span>
                  <IconButton
                    color="primary"
                    size="small"
                    onClick={handleCancel}
                    disabled={isCanceling}
                    aria-label={
                      isCodeMode ? 'Stop code generation' : 'Stop generation'
                    }
                    sx={{
                      bgcolor: 'primary.main',
                      color: 'primary.contrastText',
                      width: isWorkspaceLook ? 32 : 22,
                      height: isWorkspaceLook ? 32 : 22,
                      borderRadius: '50%',
                      p: 0,
                      ml: 'auto',
                      '&:hover': { bgcolor: 'primary.dark' },
                      '&:disabled': {
                        bgcolor: 'action.disabledBackground',
                        color: 'action.disabled',
                      },
                    }}
                  >
                    <StopIcon fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
            );
          }

          const sendDisabled =
            isBlocked ||
            !sessionId ||
            (!plainText.trim() &&
              images.length === 0 &&
              attachments.length === 0) ||
            isRunningCommand ||
            !!messageLimitError ||
            !activeProvider ||
            activeContextManager.isResolvingContext;
          let tooltipTitle = 'Send message (Enter)';
          if (disabledReason) tooltipTitle = disabledReason;
          else if (!activeProvider)
            tooltipTitle = 'Select an AI provider to send';
          else if (!sessionId) tooltipTitle = 'Open or create a chat session';
          else if (
            !plainText.trim() &&
            images.length === 0 &&
            attachments.length === 0
          )
            tooltipTitle = 'Type a message or upload an image to enable send';
          else if (messageLimitError) tooltipTitle = messageLimitError;
          else if (activeContextManager.isResolvingContext)
            tooltipTitle = 'Resolving context files...';
          else if (activeContextManager.hasContext) {
            tooltipTitle = `Send with ${activeContextManager.totalContextFiles} file${activeContextManager.totalContextFiles !== 1 ? 's' : ''} context (Enter)`;
          }

          return (
            <Tooltip
              title={tooltipTitle}
              placement="top"
              arrow
              disableInteractive
            >
              <span>
                <IconButton
                  color="primary"
                  size="small"
                  onClick={handleSend}
                  disabled={sendDisabled}
                  aria-label="Send message"
                  sx={{
                    bgcolor: 'primary.main',
                    color: 'primary.contrastText',
                    width: isWorkspaceLook ? 32 : 22,
                    height: isWorkspaceLook ? 32 : 22,
                    borderRadius: '50%',
                    p: 0,
                    ml: 'auto',
                    '&:hover': {
                      bgcolor: 'primary.dark',
                    },
                    '&:disabled': {
                      bgcolor: 'action.disabledBackground',
                      color: 'action.disabled',
                    },
                  }}
                >
                  <ArrowUpwardIcon fontSize="small" />
                </IconButton>
              </span>
            </Tooltip>
          );
        })()}
      </Box>
    </Box>
  );
};

/* eslint-disable no-alert -- destructive memory actions require explicit user confirmation */
import React from 'react';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Divider,
  FormControl,
  FormControlLabel,
  IconButton,
  LinearProgress,
  List,
  ListItemButton,
  ListItemText,
  MenuItem,
  Paper,
  Radio,
  RadioGroup,
  Select,
  Stack,
  Switch,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
  useMediaQuery,
  useTheme,
} from '@mui/material';
import {
  Archive,
  Code,
  CreateNewFolder,
  FolderOpen,
  PreviewOutlined,
  Refresh,
  Restore,
  Save,
  Search,
  Stop,
  Terminal,
  WarningAmber,
  PsychologyAltOutlined,
  FolderSpecialOutlined,
  ArticleOutlined,
} from '@mui/icons-material';
import { toast } from 'react-toastify';
import type * as monaco from 'monaco-editor';
import { useNavigate } from 'react-router-dom';
import { MonacoCodeEditor } from '../monaco/MonacoCodeEditor';
import {
  SettingsRow,
  SettingsSection,
  SettingsSectionBody,
  SettingsStack,
  SettingsStatus,
  settingsTabsSx,
} from './SettingsLayout';
import { FileIcon } from '../fileIcon';
import { MarkdownPreview } from '../editor/markdownPreview';
import {
  ModifiedDot,
  TabButton,
  TabIconSlot,
  TabTitle,
} from '../editor/tabManager/styles';
import { getMonaco } from '../../lib/monaco/bootstrap';
import {
  openSecondBrainWikiFolder,
  openSecondBrainWikiTerminal,
  useApplySecondBrainRefresh,
  useArchiveSecondBrainPage,
  useCancelSecondBrainRefresh,
  useClearAndDisableSecondBrain,
  useInitializeSecondBrain,
  usePauseSecondBrain,
  usePreviewSecondBrainRefresh,
  useRestoreSecondBrainPage,
  useSecondBrainPage,
  useSecondBrainProgress,
  useSecondBrainRevision,
  useSecondBrainRevisions,
  useSecondBrainSearch,
  useSecondBrainStatus,
  useSecondBrainTree,
  useWriteSecondBrainPage,
} from '../../controllers/secondBrain.controller';
import {
  useGetAISettings,
  useSaveAISettings,
} from '../../controllers/aiSettings.controller';
import {
  useGetAIProviders,
  useGetActiveAIProvider,
  useSetActiveAIProvider,
} from '../../controllers/aiProviders.controller';
import { useGetSelectedProject } from '../../controllers/projects.controller';
import {
  type SecondBrainProgressEvent,
  type SecondBrainRefreshResult,
  type SecondBrainTreeItem,
} from '../../../types/secondBrain';
import {
  AGENT_MEMORY_ENTRY_FILE,
  PROJECT_AGENT_CONTEXT_FILE,
} from '../../../shared/agentMemoryConstants';
import {
  aiProviderIconOf,
  useAiProviderUis,
} from '../ai/providers/aiProviderUi';
import {
  getSecondBrainOperationTitle,
  getSecondBrainProgressMessage,
  getSecondBrainProviderTooltip,
  getRunningSecondBrainOperation,
  getSecondBrainTerminalPhase,
  isCurrentSecondBrainProgress,
  isSecondBrainTerminalStage,
  SECOND_BRAIN_GENERATION_HELPERS,
  type SecondBrainOperationKind,
} from './secondBrainOperationUi';

const canonicalPages = new Set([
  AGENT_MEMORY_ENTRY_FILE,
  'preferences.md',
  'workflows.md',
]);

const projectMemoryEnabledKey = (projectId: number | string) =>
  `project-memory-enabled:${projectId}`;

type SecondBrainOperationDialogState = {
  kind: SecondBrainOperationKind;
  phase: 'running' | 'stopping' | 'succeeded' | 'failed' | 'cancelled';
  startedAt: number;
  providerName: string;
  operationId?: string;
  progress?: SecondBrainProgressEvent;
  result?: SecondBrainRefreshResult;
  error?: string;
  stopError?: string;
  /** Started outside this tab; this tab only follows its progress. */
  adopted?: boolean;
};

const getOperationPrimaryMessage = (
  operation: SecondBrainOperationDialogState | null,
): string => {
  if (operation?.phase === 'failed') {
    return 'Agent Memory could not be updated.';
  }
  if (operation?.phase === 'cancelled') {
    return 'Agent Memory operation stopped.';
  }
  if (operation?.phase === 'succeeded') return 'Agent Memory is ready.';
  return getSecondBrainProgressMessage(
    operation?.progress,
    operation?.phase === 'stopping',
  );
};

// A followed build has no local promise or error to read; its final progress
// event decides how the dialog ends.
const getAdoptedEndState = (
  phase: 'succeeded' | 'cancelled' | 'failed',
): Pick<SecondBrainOperationDialogState, 'phase' | 'progress' | 'error'> => ({
  phase,
  progress: undefined,
  error:
    phase === 'failed'
      ? 'The Agent Memory build failed. The error notification has the reason.'
      : undefined,
});

const getOperationResultMessage = (
  result?: SecondBrainRefreshResult,
): string | undefined => {
  if (!result) return undefined;
  if (result.status === 'no-change') {
    return 'No source changes were found. No model call or memory write was needed.';
  }
  return `${result.operationsApplied} applied, ${result.operationsSkipped} skipped, and ${result.operationsFailed} failed from ${result.operationsProposed} proposals.`;
};

const memorySwitchSx = {
  '& .MuiSwitch-switchBase.Mui-checked': {
    color: 'success.main',
  },
  '& .MuiSwitch-switchBase.Mui-checked + .MuiSwitch-track': {
    backgroundColor: 'success.main',
    opacity: 0.55,
  },
  '& .MuiSwitch-switchBase.Mui-checked:hover': {
    backgroundColor: 'rgba(76, 175, 80, 0.08)',
  },
};

const emptyMarkdown = (pageId: string) => {
  const title = pageId
    .split('/')
    .at(-1)!
    .replace(/\.md$/u, '')
    .replace(/[-_]+/gu, ' ')
    .replace(/^./u, (value) => value.toUpperCase());
  return `---
type: Knowledge Note
id: ${pageId.replace(/\.md$/u, '').replace(/\//gu, '-')}
title: ${title}
description: Durable Agent Memory knowledge.
scope: global
updated_by: user
sources: []
---

# ${title}

`;
};

export const SecondBrainTab: React.FC = () => {
  const theme = useTheme();
  const navigate = useNavigate();
  const prefersReducedMotion = useMediaQuery(
    '(prefers-reduced-motion: reduce)',
  );
  const { data: settings } = useGetAISettings();
  const saveSettings = useSaveAISettings();
  const {
    data: providers = [],
    isLoading: providersLoading,
    error: providersError,
  } = useGetAIProviders();
  const {
    data: activeProvider,
    isLoading: activeProviderLoading,
    error: activeProviderError,
  } = useGetActiveAIProvider();
  const setActiveProvider = useSetActiveAIProvider();
  const statusQuery = useSecondBrainStatus();
  const status = statusQuery.data;
  const treeQuery = useSecondBrainTree(Boolean(status?.initialized));
  const [selected, setSelected] = React.useState<SecondBrainTreeItem | null>(
    null,
  );
  const [newPageId, setNewPageId] = React.useState<string | null>(null);
  const [newPageDialogOpen, setNewPageDialogOpen] = React.useState(false);
  const [newPageInput, setNewPageInput] = React.useState('');
  const [search, setSearch] = React.useState('');
  const [draft, setDraft] = React.useState('');
  const [dirty, setDirty] = React.useState(false);
  const [showPreview, setShowPreview] = React.useState(false);
  const dirtyRef = React.useRef(false);
  const savedContentRef = React.useRef('');
  const isApplyingExternalContentRef = React.useRef(false);
  const [selectedRevisionId, setSelectedRevisionId] = React.useState<
    string | undefined
  >();
  const [lastRefreshMessage, setLastRefreshMessage] = React.useState('');
  const pageQuery = useSecondBrainPage(
    selected?.pageId,
    Boolean(selected?.archived),
  );
  const revisionsQuery = useSecondBrainRevisions(
    selected && !selected.archived ? selected.pageId : undefined,
  );
  const revisionQuery = useSecondBrainRevision(
    selected?.pageId,
    selectedRevisionId,
  );
  const searchQuery = useSecondBrainSearch(
    search,
    Boolean(status?.initialized),
  );
  const writePage = useWriteSecondBrainPage();
  const archivePage = useArchiveSecondBrainPage();
  const restorePage = useRestoreSecondBrainPage();
  const initialize = useInitializeSecondBrain();
  const previewRefresh = usePreviewSecondBrainRefresh();
  const applyRefresh = useApplySecondBrainRefresh();
  const pauseMemory = usePauseSecondBrain();
  const clearAndDisableMemory = useClearAndDisableSecondBrain();
  const cancelRefresh = useCancelSecondBrainRefresh();
  const { progress, clearProgress } = useSecondBrainProgress();
  const [providerSelectionError, setProviderSelectionError] =
    React.useState<string>();
  const [operationDialog, setOperationDialog] =
    React.useState<SecondBrainOperationDialogState | null>(null);
  const [elapsedSeconds, setElapsedSeconds] = React.useState(0);
  const [generationHelperIndex, setGenerationHelperIndex] = React.useState(0);
  const [memorySettingsTab, setMemorySettingsTab] = React.useState<
    'global' | 'project'
  >('global');
  const [disableDialogOpen, setDisableDialogOpen] = React.useState(false);
  const [disableMode, setDisableMode] = React.useState<'pause' | 'clear'>(
    'pause',
  );
  const [clearConfirmOpen, setClearConfirmOpen] = React.useState(false);
  const { data: selectedProject } = useGetSelectedProject();
  const selectedProjectId = selectedProject?.id as number | string | undefined;
  const projectMemoryEnabledStorageKey =
    selectedProjectId !== undefined
      ? projectMemoryEnabledKey(selectedProjectId)
      : undefined;
  const [projectMemoryEnabled, setProjectMemoryEnabled] = React.useState(true);
  const model = React.useMemo(() => {
    const monacoNs = getMonaco();
    return monacoNs.editor.createModel(
      '',
      'markdown',
      monacoNs.Uri.parse('inmemory://second-brain/active-page.md'),
    );
  }, []);

  React.useEffect(() => () => model.dispose(), [model]);

  React.useEffect(() => {
    if (!projectMemoryEnabledStorageKey) {
      setProjectMemoryEnabled(false);
      return;
    }
    setProjectMemoryEnabled(
      localStorage.getItem(projectMemoryEnabledStorageKey) !== 'false',
    );
  }, [projectMemoryEnabledStorageKey]);

  const operationActive =
    operationDialog?.phase === 'running' ||
    operationDialog?.phase === 'stopping';

  // Follow a build started elsewhere (the AI panel's memory prompt) so the
  // user can watch or stop it here. Status can be stale right after a local
  // build ends, so adopt only from a fresh read.
  const runningElsewhere = Boolean(
    !operationDialog && getRunningSecondBrainOperation(status),
  );
  React.useEffect(() => {
    if (!runningElsewhere) return undefined;
    let ignore = false;
    const followRunningBuild = async () => {
      const { data } = await statusQuery.refetch();
      const running = getRunningSecondBrainOperation(data);
      if (ignore || !running) return;
      // The final event can land before this tab listens for progress, so
      // the snapshot may already hold it.
      const endedPhase = running.progress
        ? getSecondBrainTerminalPhase(running.progress.stage)
        : null;
      setOperationDialog(
        (current) =>
          current ?? {
            ...running,
            phase: 'running',
            providerName: activeProvider?.name ?? '',
            adopted: true,
            ...(endedPhase && getAdoptedEndState(endedPhase)),
          },
      );
      if (endedPhase) {
        statusQuery.refetch();
        treeQuery.refetch();
      }
    };
    followRunningBuild().catch(() => undefined);
    return () => {
      ignore = true;
    };
  }, [runningElsewhere]);

  React.useEffect(() => {
    if (!operationDialog || !operationActive || !progress) return;
    if (
      !isCurrentSecondBrainProgress(
        progress,
        operationDialog.operationId,
        operationDialog.startedAt,
      )
    ) {
      return;
    }
    setOperationDialog((current) => {
      if (
        !current ||
        current.progress === progress ||
        !isCurrentSecondBrainProgress(
          progress,
          current.operationId,
          current.startedAt,
        )
      ) {
        return current;
      }
      return {
        ...current,
        operationId: current.operationId ?? progress.operationId,
        progress,
      };
    });
  }, [
    operationActive,
    operationDialog?.operationId,
    operationDialog?.startedAt,
    progress,
  ]);

  // A followed build has no local promise; its final progress event ends it.
  React.useEffect(() => {
    if (!operationDialog?.adopted || !operationActive || !progress) return;
    const phase = getSecondBrainTerminalPhase(progress.stage);
    if (
      !phase ||
      !isCurrentSecondBrainProgress(
        progress,
        operationDialog.operationId,
        operationDialog.startedAt,
      )
    ) {
      return;
    }
    setOperationDialog((current) =>
      current ? { ...current, ...getAdoptedEndState(phase) } : current,
    );
    clearProgress();
    statusQuery.refetch();
    treeQuery.refetch();
  }, [
    operationDialog?.adopted,
    operationActive,
    operationDialog?.operationId,
    operationDialog?.startedAt,
    progress,
  ]);

  React.useEffect(() => {
    if (!operationDialog || !operationActive) {
      setElapsedSeconds(0);
      return undefined;
    }
    const updateElapsed = () =>
      setElapsedSeconds(
        Math.max(
          0,
          Math.floor((Date.now() - operationDialog.startedAt) / 1000),
        ),
      );
    updateElapsed();
    const intervalId = window.setInterval(updateElapsed, 1_000);
    return () => window.clearInterval(intervalId);
  }, [operationActive, operationDialog?.startedAt]);

  React.useEffect(() => {
    const generating =
      operationActive && operationDialog?.progress?.stage === 'generating';
    setGenerationHelperIndex(0);
    if (!generating || prefersReducedMotion) return undefined;
    const intervalId = window.setInterval(
      () =>
        setGenerationHelperIndex(
          (current) => (current + 1) % SECOND_BRAIN_GENERATION_HELPERS.length,
        ),
      6_000,
    );
    return () => window.clearInterval(intervalId);
  }, [operationActive, operationDialog?.progress?.stage, prefersReducedMotion]);

  React.useEffect(() => {
    const page = pageQuery.data;
    if (!page || selectedRevisionId || dirtyRef.current) return;
    savedContentRef.current = page.content;
    setDraft(page.content);
    if (model.getValue() !== page.content) {
      isApplyingExternalContentRef.current = true;
      model.setValue(page.content);
      isApplyingExternalContentRef.current = false;
    }
  }, [model, pageQuery.data, selectedRevisionId]);

  React.useEffect(() => {
    if (!selectedRevisionId || !revisionQuery.data) return;
    const { content } = revisionQuery.data;
    isApplyingExternalContentRef.current = true;
    model.setValue(content);
    isApplyingExternalContentRef.current = false;
  }, [model, revisionQuery.data, selectedRevisionId]);

  // The tree query is disabled once memory is gone, but keeps its old data.
  const memoryPages = status?.initialized ? treeQuery.data : undefined;

  // A new-page draft owns the editor, so revisions and restore must not
  // target an auto-selected page behind it.
  React.useEffect(() => {
    if (!selected && !newPageId && memoryPages?.length) {
      setSelected(
        memoryPages.find((page) => page.pageId === AGENT_MEMORY_ENTRY_FILE) ??
          memoryPages[0],
      );
    }
  }, [selected, newPageId, memoryPages]);

  // Memory can be deleted under this tab (Clear and disable, or a failed first
  // build rolling back). Drop the selection once its page is gone.
  React.useEffect(() => {
    if (!selected || treeQuery.isFetching || statusQuery.isFetching) return;
    const pageStillExists = memoryPages?.some(
      (page) => page.pageId === selected.pageId,
    );
    if (pageStillExists) return;
    setSelected(null);
    setSelectedRevisionId(undefined);
    if (dirtyRef.current) {
      // Keep unsaved edits as a new-page draft so saving recreates the page.
      setNewPageId(selected.pageId);
      savedContentRef.current = '';
      if (model.getValue() !== draft) {
        isApplyingExternalContentRef.current = true;
        model.setValue(draft);
        isApplyingExternalContentRef.current = false;
      }
      toast.warning(
        `${selected.pageId} was removed from Agent Memory. Your unsaved draft is kept; save it to create the page again.`,
      );
      return;
    }
    setDraft('');
    savedContentRef.current = '';
    dirtyRef.current = false;
    setDirty(false);
    model.setValue('');
  }, [selected, memoryPages, treeQuery.isFetching, statusQuery.isFetching]);

  const selectPage = (item: SecondBrainTreeItem) => {
    if (
      dirtyRef.current &&
      !window.confirm('Discard the unsaved Agent Memory draft?')
    ) {
      return;
    }
    dirtyRef.current = false;
    setDirty(false);
    setNewPageId(null);
    setSelectedRevisionId(undefined);
    setSelected(item);
  };

  const startNewPage = () => {
    setNewPageInput('');
    setNewPageDialogOpen(true);
  };

  const confirmNewPage = () => {
    const pageId = newPageInput.trim();
    if (!pageId) return;
    if (
      !/^(?:topics|projects|connections|notebooks|analytics)\/[a-z0-9][a-z0-9/_-]*\.md$/u.test(
        pageId,
      )
    ) {
      toast.error('Use a safe Markdown page ID under an allowed folder.');
      return;
    }
    setNewPageDialogOpen(false);
    const content = emptyMarkdown(pageId);
    setSelected(null);
    setNewPageId(pageId);
    setSelectedRevisionId(undefined);
    setDraft(content);
    savedContentRef.current = '';
    isApplyingExternalContentRef.current = true;
    model.setValue(content);
    isApplyingExternalContentRef.current = false;
    dirtyRef.current = true;
    setDirty(true);
  };

  const handleEditorMount = (editor: monaco.editor.IStandaloneCodeEditor) => {
    const subscription = editor.onDidChangeModelContent(() => {
      if (isApplyingExternalContentRef.current) return;
      const value = editor.getValue();
      const isDirty = value !== savedContentRef.current;
      setDraft(value);
      dirtyRef.current = isDirty;
      setDirty(isDirty);
    });
    return () => subscription.dispose();
  };

  const handleSave = async () => {
    const pageId = newPageId ?? selected?.pageId;
    if (!pageId || selected?.archived || selectedRevisionId) return;
    const save = (expectedHash?: string) =>
      writePage.mutateAsync({ pageId, content: draft, expectedHash });
    // A new or recovered draft can target a page that exists again. Overwrite
    // it only after the user agrees; otherwise keep the draft unsaved.
    const saveNewDraft = async () => {
      try {
        return await save();
      } catch (error) {
        const { code, details } = error as Error & {
          code?: string;
          details?: { currentHash?: string };
        };
        const currentHash = details?.currentHash;
        if (code !== 'CONFLICT' || !currentHash) throw error;
        if (
          !window.confirm(
            `${pageId} already exists in Agent Memory (current hash ${currentHash.slice(0, 12)}). Overwrite it with your draft?\n\nChoose Cancel to keep your draft unsaved.`,
          )
        ) {
          return null;
        }
        return save(currentHash);
      }
    };
    try {
      const saved = newPageId
        ? await saveNewDraft()
        : await save(pageQuery.data?.hash);
      if (!saved) return;
      savedContentRef.current = saved.content;
      dirtyRef.current = false;
      setDraft(saved.content);
      setDirty(false);
      setNewPageId(null);
      setSelected({ ...saved, archived: false });
      toast.success('Agent Memory page saved.');
    } catch (error) {
      const { code } = error as Error & { code?: string };
      toast.error(
        code === 'CONFLICT'
          ? 'The page changed elsewhere. Your Monaco draft has been preserved.'
          : (error as Error).message,
      );
    }
  };

  const handleEnable = async (enabled: boolean) => {
    if (!settings) return;
    if (!enabled) {
      setDisableMode('pause');
      setDisableDialogOpen(true);
      return;
    }
    await saveSettings.mutateAsync({
      ...settings,
      secondBrain: { ...settings.secondBrain, enabled },
    });
    await statusQuery.refetch();
  };

  const handleConfirmDisable = async () => {
    if (disableMode === 'clear') {
      setDisableDialogOpen(false);
      setClearConfirmOpen(true);
      return;
    }
    try {
      await pauseMemory.mutateAsync();
      setDisableDialogOpen(false);
      toast.success('Agent Memory paused.');
      await statusQuery.refetch();
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const handleConfirmClearAndDisable = async () => {
    try {
      await clearAndDisableMemory.mutateAsync();
      setClearConfirmOpen(false);
      setSelected(null);
      setNewPageId(null);
      setDraft('');
      savedContentRef.current = '';
      dirtyRef.current = false;
      setDirty(false);
      model.setValue('');
      toast.success('Agent Memory cleared and disabled.');
      await statusQuery.refetch();
      await treeQuery.refetch();
    } catch (error) {
      toast.error((error as Error).message);
    }
  };

  const handleSetProjectMemoryEnabled = (enabled: boolean) => {
    if (!projectMemoryEnabledStorageKey) return;
    localStorage.setItem(projectMemoryEnabledStorageKey, String(enabled));
    setProjectMemoryEnabled(enabled);
  };

  const handleProviderChange = async (providerId: string) => {
    setProviderSelectionError(undefined);
    try {
      await setActiveProvider.mutateAsync(providerId);
    } catch (error) {
      setProviderSelectionError((error as Error).message);
    }
  };

  const handleRefresh = async (kind: SecondBrainOperationKind) => {
    if (!activeProvider?.id || operationActive) return;
    const startedAt = Date.now();
    clearProgress();
    setLastRefreshMessage('');
    setOperationDialog({
      kind,
      phase: 'running',
      startedAt,
      providerName: activeProvider.name,
    });
    try {
      let response;
      if (kind === 'init') response = await initialize.mutateAsync();
      else if (kind === 'preview') {
        response = await previewRefresh.mutateAsync();
      } else response = await applyRefresh.mutateAsync();
      const { result } = response;
      let refreshMessage = `${result.operationsApplied} applied and ${result.operationsSkipped} skipped from ${result.operationsProposed} proposals.`;
      if (result.status === 'no-change') {
        refreshMessage =
          'No source changes; no model call or file write was made.';
      } else if (result.status === 'partial') {
        refreshMessage = `${result.operationsApplied} applied, ${result.operationsSkipped} skipped, and ${result.operationsFailed} failed.`;
      }
      setLastRefreshMessage(refreshMessage);
      setOperationDialog((current) =>
        current
          ? {
              ...current,
              phase: result.status === 'cancelled' ? 'cancelled' : 'succeeded',
              result,
              progress: undefined,
            }
          : current,
      );
      if (kind === 'init' && settings) {
        await saveSettings.mutateAsync({
          ...settings,
          secondBrain: { ...settings.secondBrain, initialized: true },
        });
      }
      await statusQuery.refetch();
      await treeQuery.refetch();
    } catch (error) {
      setOperationDialog((current) =>
        current
          ? {
              ...current,
              phase: 'failed',
              error: (error as Error).message,
              progress: undefined,
            }
          : current,
      );
    } finally {
      clearProgress();
    }
  };

  const handleStopRefresh = async () => {
    if (
      !operationDialog?.operationId ||
      operationDialog.phase !== 'running' ||
      !operationDialog.progress?.cancellable
    ) {
      return;
    }
    const { operationId } = operationDialog;
    setOperationDialog((current) =>
      current ? { ...current, phase: 'stopping', stopError: undefined } : null,
    );
    try {
      await cancelRefresh.mutateAsync(operationId);
    } catch (error) {
      setOperationDialog((current) =>
        current
          ? {
              ...current,
              stopError: (error as Error).message,
            }
          : current,
      );
    }
  };

  const closeOperationDialog = () => {
    if (operationActive) return;
    clearProgress();
    setOperationDialog(null);
  };

  const readOnly = Boolean(
    selected?.archived || selected?.generated || selectedRevisionId,
  );
  const displayedContent = selectedRevisionId
    ? (revisionQuery.data?.content ?? '')
    : draft;
  const busy =
    initialize.isLoading ||
    previewRefresh.isLoading ||
    applyRefresh.isLoading ||
    operationActive;
  const providerLoading = providersLoading || activeProviderLoading;
  const hasActiveProvider = Boolean(activeProvider?.id);
  const providerError =
    providerSelectionError ||
    (providersError as Error | null)?.message ||
    (activeProviderError as Error | null)?.message;
  const providerKinds = useAiProviderUis();
  const getProviderIcon = (providerType: string) =>
    aiProviderIconOf(providerKinds, providerType).src;
  const providerIconSx = (providerType?: string) => ({
    width: 18,
    height: 18,
    flexShrink: 0,
    filter:
      theme.palette.mode === 'dark' &&
      aiProviderIconOf(providerKinds, providerType).monochrome
        ? 'brightness(0) invert(1) opacity(0.85)'
        : undefined,
  });
  const providerSelector = (
    <Stack
      direction={{ xs: 'column', sm: 'row' }}
      gap={1}
      alignItems={{ xs: 'stretch', sm: 'center' }}
    >
      <FormControl
        size="small"
        sx={{
          minWidth: 200,
          '& .MuiInputBase-root': { height: 32 },
        }}
      >
        <Select
          displayEmpty
          value={activeProvider?.id?.toString() ?? ''}
          onChange={(event) => handleProviderChange(event.target.value)}
          inputProps={{ 'aria-label': 'AI provider' }}
          sx={{
            '& .MuiSelect-select': {
              display: 'flex',
              alignItems: 'center',
            },
          }}
          disabled={
            providerLoading ||
            providers.length === 0 ||
            operationActive ||
            setActiveProvider.isLoading
          }
          renderValue={(providerId) => {
            const provider = providers.find(
              (item) => item.id?.toString() === providerId,
            );
            if (!provider) {
              return (
                <Typography variant="body2" color="text.secondary">
                  AI provider
                </Typography>
              );
            }
            return (
              <Stack direction="row" spacing={1} alignItems="center">
                <Box
                  component="img"
                  src={getProviderIcon(provider.type)}
                  alt=""
                  sx={providerIconSx(provider.type)}
                />
                <Typography variant="body2" noWrap>
                  {provider.name}
                </Typography>
              </Stack>
            );
          }}
        >
          <MenuItem value="" disabled>
            {providerLoading
              ? 'Loading AI providers…'
              : 'Select an AI provider'}
          </MenuItem>
          {providers.map((provider) => (
            <MenuItem key={provider.id} value={provider.id?.toString() ?? ''}>
              <Box
                component="img"
                src={getProviderIcon(provider.type)}
                alt=""
                sx={{ ...providerIconSx(provider.type), mr: 1 }}
              />
              {provider.name} ({provider.type})
            </MenuItem>
          ))}
        </Select>
      </FormControl>
      {providers.length === 0 && !providerLoading && (
        <Button
          size="small"
          variant="outlined"
          onClick={() => navigate('/app/settings/ai-providers?tab=Providers')}
        >
          Configure providers
        </Button>
      )}
    </Stack>
  );
  const operationProgress = operationDialog?.progress;
  const operationStopping = operationDialog?.phase === 'stopping';
  const operationPrimaryMessage = getOperationPrimaryMessage(operationDialog);
  const showStop = Boolean(
    operationDialog?.phase === 'running' &&
      operationDialog.operationId &&
      operationProgress?.cancellable &&
      !isSecondBrainTerminalStage(operationProgress.stage),
  );
  const operationHasDeterminateProgress = Boolean(
    operationProgress?.total &&
      operationProgress.total > 0 &&
      operationProgress.completed >= 0 &&
      operationProgress.completed <= operationProgress.total &&
      operationProgress.stage !== 'generating',
  );
  const operationProgressValue = operationHasDeterminateProgress
    ? ((operationProgress?.completed ?? 0) / (operationProgress?.total ?? 1)) *
      100
    : undefined;
  const elapsedLabel = `${Math.floor(elapsedSeconds / 60)}:${String(
    elapsedSeconds % 60,
  ).padStart(2, '0')}`;
  const operationResultMessage = getOperationResultMessage(
    operationDialog?.result,
  );
  const visiblePages = search.trim()
    ? (searchQuery.data ?? [])
        .map((hit) =>
          treeQuery.data?.find((page) => page.pageId === hit.pageId),
        )
        .filter((page): page is SecondBrainTreeItem => Boolean(page))
    : (treeQuery.data ?? []);
  const displayPageTitle = (item: SecondBrainTreeItem) =>
    item.pageId === AGENT_MEMORY_ENTRY_FILE || item.pageId === 'index.md'
      ? 'Agent Memory'
      : item.title;
  return (
    <SettingsStack>
      <Tabs
        value={memorySettingsTab}
        onChange={(_, value: 'global' | 'project') =>
          setMemorySettingsTab(value)
        }
        sx={settingsTabsSx}
      >
        <Tab value="global" label="Global" />
        <Tab value="project" label="Project" />
      </Tabs>

      {memorySettingsTab === 'global' && (
        <SettingsSection
          title="Agent Memory"
          icon={<PsychologyAltOutlined />}
          description="User-owned Markdown memory maintained through progressive discovery."
          action={
            <>
              <Tooltip title="Open the user-owned Agent Memory wiki folder">
                <span>
                  <IconButton
                    size="small"
                    onClick={() =>
                      openSecondBrainWikiFolder().catch((error) =>
                        toast.error(error.message),
                      )
                    }
                    disabled={!status?.initialized}
                  >
                    <FolderOpen fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
              <Tooltip title="Open terminal in the Agent Memory folder">
                <span>
                  <IconButton
                    size="small"
                    onClick={() =>
                      openSecondBrainWikiTerminal().catch((error) =>
                        toast.error(error.message),
                      )
                    }
                    disabled={!status?.initialized}
                    aria-label="Open terminal in Agent Memory folder"
                  >
                    <Terminal fontSize="small" />
                  </IconButton>
                </span>
              </Tooltip>
            </>
          }
        >
          <SettingsRow
            label="Enabled"
            description="Let agents discover durable Markdown memory across sessions."
          >
            <SettingsStatus tone={status?.initialized ? 'success' : 'neutral'}>
              {status?.initialized
                ? `${status.pageCount} pages`
                : 'Not initialized'}
            </SettingsStatus>
            {status?.okfVersion && (
              <Chip
                size="small"
                variant="outlined"
                label={`OKF ${status.okfVersion}`}
              />
            )}
            <Switch
              checked={Boolean(settings?.secondBrain.enabled)}
              onChange={(_, checked) => handleEnable(checked)}
              sx={memorySwitchSx}
            />
          </SettingsRow>
          {settings?.secondBrain.enabled && !status?.initialized && (
            <SettingsRow
              label="Initialize Agent Memory"
              description="Create the local Markdown memory wiki and run the first refresh so agents can use durable context across sessions."
            >
              {providerSelector}
              <Tooltip
                title={
                  !hasActiveProvider
                    ? getSecondBrainProviderTooltip('init')
                    : ''
                }
              >
                <span>
                  <Button
                    size="small"
                    variant="contained"
                    onClick={() => handleRefresh('init')}
                    disabled={
                      busy ||
                      providerLoading ||
                      setActiveProvider.isLoading ||
                      !hasActiveProvider
                    }
                    startIcon={
                      busy ? (
                        <CircularProgress color="inherit" size={16} />
                      ) : null
                    }
                  >
                    Initialize memory
                  </Button>
                </span>
              </Tooltip>
            </SettingsRow>
          )}
          {settings?.secondBrain.enabled && status?.initialized && (
            <SettingsRow
              label="Refresh memory"
              description={lastRefreshMessage || undefined}
            >
              {providerSelector}
              <Tooltip
                title={
                  !hasActiveProvider
                    ? getSecondBrainProviderTooltip('preview')
                    : ''
                }
              >
                <span>
                  <Button
                    size="small"
                    variant="outlined"
                    startIcon={<Search />}
                    onClick={() => handleRefresh('preview')}
                    disabled={
                      busy ||
                      providerLoading ||
                      setActiveProvider.isLoading ||
                      !hasActiveProvider
                    }
                  >
                    Preview refresh
                  </Button>
                </span>
              </Tooltip>
              <Tooltip
                title={
                  !hasActiveProvider
                    ? getSecondBrainProviderTooltip('apply')
                    : ''
                }
              >
                <span>
                  <Button
                    size="small"
                    variant="contained"
                    startIcon={
                      busy ? <CircularProgress size={16} /> : <Refresh />
                    }
                    onClick={() => handleRefresh('apply')}
                    disabled={
                      busy ||
                      providerLoading ||
                      setActiveProvider.isLoading ||
                      !hasActiveProvider
                    }
                  >
                    Refresh memory
                  </Button>
                </span>
              </Tooltip>
            </SettingsRow>
          )}
          {settings?.secondBrain.enabled && providerError && (
            <SettingsSectionBody>
              <Alert severity="error">{providerError}</Alert>
            </SettingsSectionBody>
          )}
        </SettingsSection>
      )}

      {memorySettingsTab === 'project' && (
        <SettingsSection
          title="Project Memory"
          icon={<FolderSpecialOutlined />}
          description={
            <>
              Stored as <code>{PROJECT_AGENT_CONTEXT_FILE}</code> in this dbt
              project and travels with the repository.
            </>
          }
        >
          {!selectedProject ? (
            <SettingsRow
              label="No project selected"
              description="Select a dbt project to configure project-scoped AI context."
            />
          ) : (
            <SettingsRow
              label={`Include ${PROJECT_AGENT_CONTEXT_FILE} in Project Agent context`}
              description={`The Project Agent reads the current project's root ${PROJECT_AGENT_CONTEXT_FILE} file when starting a request.`}
            >
              <Switch
                checked={projectMemoryEnabled}
                onChange={(_, checked) =>
                  handleSetProjectMemoryEnabled(checked)
                }
                sx={memorySwitchSx}
              />
            </SettingsRow>
          )}
        </SettingsSection>
      )}

      {memorySettingsTab === 'global' &&
        settings?.secondBrain.enabled &&
        status?.initialized && (
          <SettingsSection title="Memory pages" icon={<ArticleOutlined />}>
            <Box
              sx={{
                display: 'grid',
                gridTemplateColumns: {
                  xs: '1fr',
                  md: '220px minmax(0, 1fr)',
                },
                minHeight: 620,
                overflow: 'hidden',
              }}
            >
              <Box
                sx={{ borderRight: { md: 1 }, borderColor: 'divider', p: 1 }}
              >
                <Stack direction="row" gap={1} mb={1}>
                  <TextField
                    size="small"
                    fullWidth
                    value={search}
                    onChange={(event) => setSearch(event.target.value)}
                    placeholder="Search memory"
                    inputProps={{ 'aria-label': 'Search Agent Memory pages' }}
                    sx={{
                      '& .MuiInputBase-root': { height: 32 },
                      '& .MuiInputBase-input': { py: 0.5 },
                    }}
                  />
                  <Tooltip title="Create Markdown page">
                    <IconButton
                      size="small"
                      onClick={startNewPage}
                      sx={{ width: 32, height: 32 }}
                    >
                      <CreateNewFolder />
                    </IconButton>
                  </Tooltip>
                </Stack>
                <List dense sx={{ maxHeight: 560, overflow: 'auto' }}>
                  {visiblePages.map((item) => (
                    <ListItemButton
                      key={`${item.archived ? 'archive' : 'active'}:${item.pageId}`}
                      selected={
                        selected?.pageId === item.pageId &&
                        selected.archived === item.archived
                      }
                      onClick={() => selectPage(item)}
                    >
                      <ListItemText
                        primary={displayPageTitle(item)}
                        secondary={`${item.archived ? 'Archived · ' : ''}${item.generated ? 'Generated · ' : ''}${item.pageId}`}
                      />
                    </ListItemButton>
                  ))}
                </List>
              </Box>

              <Box
                sx={{ minWidth: 0, display: 'flex', flexDirection: 'column' }}
              >
                <Box
                  sx={{
                    display: 'flex',
                    minHeight: 40,
                    bgcolor: 'background.paper',
                  }}
                >
                  <TabButton active isLast sx={{ flex: '0 1 auto' }}>
                    <TabIconSlot>
                      <FileIcon
                        fileName={
                          newPageId ??
                          selected?.pageId ??
                          AGENT_MEMORY_ENTRY_FILE
                        }
                      />
                    </TabIconSlot>
                    <TabTitle>
                      {(newPageId ?? selected?.pageId ?? 'Select a page')
                        .split('/')
                        .at(-1)}
                    </TabTitle>
                    <ModifiedDot hidden={!dirty} />
                  </TabButton>
                  <Stack
                    direction="row"
                    alignItems="center"
                    justifyContent="flex-end"
                    gap={1}
                    sx={{ flex: 1, px: 1.5 }}
                  >
                    <Tooltip
                      title={showPreview ? 'Close Preview' : 'Open Preview'}
                    >
                      <span>
                        <IconButton
                          onClick={() => setShowPreview((current) => !current)}
                          size="small"
                          sx={{
                            color: showPreview
                              ? 'primary.main'
                              : 'text.secondary',
                            bgcolor: showPreview
                              ? 'action.selected'
                              : 'transparent',
                            '&:hover': {
                              bgcolor: showPreview
                                ? 'action.selected'
                                : 'action.hover',
                            },
                          }}
                          aria-label={
                            showPreview
                              ? 'Close Markdown preview'
                              : 'Open Markdown preview'
                          }
                        >
                          {showPreview ? (
                            <Code fontSize="small" />
                          ) : (
                            <PreviewOutlined fontSize="small" />
                          )}
                        </IconButton>
                      </span>
                    </Tooltip>
                    <Tooltip title="Save Markdown with expected revision hash">
                      <span>
                        <Button
                          variant="contained"
                          size="small"
                          startIcon={<Save sx={{ fontSize: 16 }} />}
                          onClick={handleSave}
                          disabled={!dirty || readOnly || writePage.isLoading}
                          sx={{ textTransform: 'none' }}
                        >
                          Save
                        </Button>
                      </span>
                    </Tooltip>
                  </Stack>
                </Box>
                <Box
                  sx={{
                    height: 560,
                    minWidth: 0,
                    borderTop: 1,
                    borderColor: 'divider',
                  }}
                >
                  {showPreview ? (
                    <MarkdownPreview content={displayedContent} />
                  ) : (
                    <MonacoCodeEditor
                      model={model}
                      modelKey={newPageId ?? selected?.pageId ?? null}
                      theme={
                        theme.palette.mode === 'dark' ? 'vs-dark' : 'light'
                      }
                      readOnly={readOnly}
                      onMount={handleEditorMount}
                    />
                  )}
                </Box>
              </Box>

              <Box
                sx={{
                  gridColumn: '1 / -1',
                  borderTop: 1,
                  borderColor: 'divider',
                  p: 1.5,
                }}
              >
                <Typography variant="subtitle2">Page details</Typography>
                <Typography variant="body2" sx={{ wordBreak: 'break-word' }}>
                  {newPageId ?? selected?.pageId ?? 'Select a page'}
                </Typography>
                {pageQuery.data && (
                  <>
                    <Typography variant="caption" color="text.secondary">
                      Updated{' '}
                      {new Date(pageQuery.data.modifiedAt).toLocaleString()}
                    </Typography>
                    <Divider sx={{ my: 1.5 }} />
                    {selected?.archived ? (
                      <Button
                        size="small"
                        startIcon={<Restore />}
                        onClick={async () => {
                          if (window.confirm('Restore this archived page?')) {
                            await restorePage.mutateAsync({
                              kind: 'archive',
                              pageId: selected.pageId,
                              expectedHash: pageQuery.data.hash,
                            });
                            setSelected({ ...selected, archived: false });
                          }
                        }}
                      >
                        Restore archived page
                      </Button>
                    ) : (
                      <Button
                        size="small"
                        startIcon={<Archive />}
                        disabled={
                          readOnly || canonicalPages.has(pageQuery.data.pageId)
                        }
                        onClick={async () => {
                          if (
                            window.confirm(
                              'Archive this page? History will be retained.',
                            )
                          ) {
                            await archivePage.mutateAsync({
                              pageId: pageQuery.data.pageId,
                              expectedHash: pageQuery.data.hash,
                            });
                            setSelected({ ...pageQuery.data, archived: true });
                          }
                        }}
                      >
                        Archive
                      </Button>
                    )}
                  </>
                )}
                {!selected?.archived && selected && (
                  <>
                    <Divider sx={{ my: 1.5 }} />
                    <Typography variant="subtitle2">Revisions</Typography>
                    <List dense>
                      {(revisionsQuery.data ?? []).map((revision) => (
                        <ListItemButton
                          key={revision.revisionId}
                          selected={selectedRevisionId === revision.revisionId}
                          onClick={() => {
                            setSelectedRevisionId(revision.revisionId);
                          }}
                        >
                          <ListItemText
                            primary={new Date(
                              revision.createdAt,
                            ).toLocaleString()}
                            secondary={`${revision.sizeBytes} bytes`}
                          />
                        </ListItemButton>
                      ))}
                    </List>
                    {selectedRevisionId && pageQuery.data && (
                      <Stack gap={1}>
                        <Button
                          size="small"
                          onClick={() => setSelectedRevisionId(undefined)}
                        >
                          Return to current
                        </Button>
                        <Button
                          size="small"
                          startIcon={<Restore />}
                          onClick={async () => {
                            if (
                              window.confirm(
                                'Restore this historical revision?',
                              )
                            ) {
                              await restorePage.mutateAsync({
                                kind: 'revision',
                                pageId: selected.pageId,
                                revisionId: selectedRevisionId,
                                expectedHash: pageQuery.data.hash,
                              });
                              setSelectedRevisionId(undefined);
                              await pageQuery.refetch();
                            }
                          }}
                        >
                          Restore revision
                        </Button>
                      </Stack>
                    )}
                  </>
                )}
              </Box>
            </Box>
          </SettingsSection>
        )}

      <Dialog
        open={Boolean(operationDialog)}
        onClose={() => closeOperationDialog()}
        disableEscapeKeyDown={operationActive}
        maxWidth="sm"
        fullWidth
        aria-labelledby="agent-memory-operation-title"
        aria-describedby="agent-memory-operation-status"
      >
        <DialogTitle id="agent-memory-operation-title">
          {operationDialog
            ? getSecondBrainOperationTitle(operationDialog.kind)
            : 'Agent Memory'}
        </DialogTitle>
        <DialogContent>
          <Stack spacing={2} sx={{ pt: 0.5 }}>
            {operationDialog && (
              <Stack direction="row" justifyContent="space-between" gap={2}>
                <Typography variant="caption" color="text.secondary">
                  Provider: {operationDialog.providerName}
                </Typography>
                <Typography variant="caption" color="text.secondary">
                  Elapsed: {elapsedLabel}
                </Typography>
              </Stack>
            )}

            {operationActive && (
              <LinearProgress
                variant={
                  operationHasDeterminateProgress
                    ? 'determinate'
                    : 'indeterminate'
                }
                value={operationProgressValue}
                aria-label="Agent Memory operation progress"
              />
            )}

            <Box
              id="agent-memory-operation-status"
              role="status"
              aria-live="polite"
            >
              <Typography variant="body1" fontWeight={600}>
                {operationPrimaryMessage}
              </Typography>
              {operationActive &&
                operationProgress?.message &&
                operationProgress.message !== operationPrimaryMessage && (
                  <Typography variant="body2" color="text.secondary" mt={0.5}>
                    {operationProgress.message}
                  </Typography>
                )}
            </Box>

            {operationActive && operationProgress?.stage === 'generating' && (
              <Typography
                variant="body2"
                color="text.secondary"
                aria-hidden="true"
              >
                {
                  SECOND_BRAIN_GENERATION_HELPERS[
                    prefersReducedMotion ? 0 : generationHelperIndex
                  ]
                }
              </Typography>
            )}

            {operationResultMessage && (
              <Alert severity="success">{operationResultMessage}</Alert>
            )}
            {operationDialog?.phase === 'cancelled' && (
              <Alert severity="info">
                No additional memory updates applied.
              </Alert>
            )}
            {operationDialog?.error && (
              <Alert severity="error">{operationDialog.error}</Alert>
            )}
            {operationDialog?.stopError && (
              <Alert severity="error">
                Could not stop the operation: {operationDialog.stopError}
              </Alert>
            )}
          </Stack>
        </DialogContent>
        <DialogActions>
          {showStop && (
            <Button
              color="warning"
              startIcon={<Stop />}
              onClick={handleStopRefresh}
              disabled={cancelRefresh.isLoading}
            >
              Stop
            </Button>
          )}
          {operationStopping && (
            <Button
              color="warning"
              startIcon={<CircularProgress size={16} />}
              disabled
            >
              Stopping…
            </Button>
          )}
          {!operationActive && (
            <Button variant="contained" onClick={closeOperationDialog}>
              Close
            </Button>
          )}
        </DialogActions>
      </Dialog>

      <Dialog
        open={newPageDialogOpen}
        onClose={() => setNewPageDialogOpen(false)}
        maxWidth="sm"
        fullWidth
      >
        <DialogTitle>Create Markdown page</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            fullWidth
            margin="dense"
            label="Page ID"
            placeholder="topics/revenue-rules.md"
            value={newPageInput}
            onChange={(event) => setNewPageInput(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Enter' && newPageInput.trim()) {
                event.preventDefault();
                confirmNewPage();
              }
            }}
            helperText="Use a Markdown path under topics, projects, connections, notebooks, or analytics."
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setNewPageDialogOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            onClick={confirmNewPage}
            disabled={!newPageInput.trim()}
          >
            Create
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={disableDialogOpen}
        onClose={() => setDisableDialogOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>How do you want to disable Agent Memory?</DialogTitle>
        <DialogContent>
          <RadioGroup
            value={disableMode}
            onChange={(event) =>
              setDisableMode(event.target.value as 'pause' | 'clear')
            }
          >
            <Paper variant="outlined" sx={{ mb: 1 }}>
              <FormControlLabel
                value="pause"
                control={<Radio />}
                sx={{ alignItems: 'flex-start', m: 0, p: 1.25, width: '100%' }}
                label={
                  <Box>
                    <Typography variant="subtitle2">
                      Pause temporarily
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Stop saving and retrieving Agent Memory. Existing memory
                      files remain intact.
                    </Typography>
                  </Box>
                }
              />
            </Paper>
            <Paper variant="outlined">
              <FormControlLabel
                value="clear"
                control={<Radio />}
                sx={{ alignItems: 'flex-start', m: 0, p: 1.25, width: '100%' }}
                label={
                  <Box>
                    <Typography variant="subtitle2">
                      Clear and disable
                    </Typography>
                    <Typography variant="caption" color="text.secondary">
                      Permanently delete saved Agent Memory and disable memory.
                      This action cannot be undone.
                    </Typography>
                  </Box>
                }
              />
            </Paper>
          </RadioGroup>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDisableDialogOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            color={disableMode === 'clear' ? 'error' : 'primary'}
            onClick={handleConfirmDisable}
            disabled={pauseMemory.isLoading}
          >
            Confirm
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={clearConfirmOpen}
        onClose={() => setClearConfirmOpen(false)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle>
          <Stack direction="row" gap={1} alignItems="center">
            <WarningAmber color="warning" fontSize="small" />
            <span>Confirm clearing all Agent Memory?</span>
          </Stack>
        </DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary">
            This will permanently delete all saved Agent Memory, including wiki
            pages, revisions, archive, and state. Project{' '}
            {PROJECT_AGENT_CONTEXT_FILE} files are not deleted.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setClearConfirmOpen(false)}>Cancel</Button>
          <Button
            variant="contained"
            color="error"
            onClick={handleConfirmClearAndDisable}
            disabled={clearAndDisableMemory.isLoading}
          >
            Confirm
          </Button>
        </DialogActions>
      </Dialog>
    </SettingsStack>
  );
};

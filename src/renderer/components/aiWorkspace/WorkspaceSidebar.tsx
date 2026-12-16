import React from 'react';
import {
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogContentText,
  DialogTitle,
  IconButton,
  InputBase,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Tooltip,
  Typography,
} from '@mui/material';
import { alpha } from '@mui/material/styles';
import {
  Add,
  ArrowBack,
  ChevronLeft,
  Check,
  ChevronRight,
  Close,
  CloudOutlined,
  DeleteOutline,
  EditOutlined,
  ExpandMore,
  ExtensionOutlined,
  FolderOutlined,
  KeyboardArrowDown,
  Search,
  SettingsOutlined,
  Tune,
} from '@mui/icons-material';
import type { ChatSession } from '../../../types/chat';
import type { AiWorkspace } from './useAiWorkspace';
import {
  GROUP_FIRST_COUNT,
  SHOW_MORE_STEP,
  UNGROUPED_FIRST_COUNT,
  WORKSPACE_GROUP_BY,
  filterSessions,
  formatRelativeTime,
  groupSessions,
  sessionTime,
  type SessionGroup,
} from './workspaceSessions';

/** What the main area of the workspace shows. */
export type WorkspaceView = 'chat' | 'plugins' | 'settings';

export const WORKSPACE_SIDEBAR_WIDTH = 268;
/** How narrow and how wide the sidebar can be dragged. */
export const WORKSPACE_SIDEBAR_MIN_WIDTH = 220;
export const WORKSPACE_SIDEBAR_MAX_WIDTH = 440;
const SIDEBAR_WIDTH_KEY = 'aiWorkspace:sidebarWidth';

const clampWidth = (width: number) =>
  Math.min(
    WORKSPACE_SIDEBAR_MAX_WIDTH,
    Math.max(WORKSPACE_SIDEBAR_MIN_WIDTH, Math.round(width)),
  );

const readStoredWidth = (): number => {
  try {
    const value = Number(localStorage.getItem(SIDEBAR_WIDTH_KEY));
    return Number.isFinite(value) && value > 0
      ? clampWidth(value)
      : WORKSPACE_SIDEBAR_WIDTH;
  } catch {
    return WORKSPACE_SIDEBAR_WIDTH;
  }
};

/**
 * The width of the sidebar, dragged on its right edge and remembered.
 * Double-clicking the edge puts it back to the default width.
 */
const useSidebarWidth = () => {
  const [width, setWidth] = React.useState(readStoredWidth);
  const [isResizing, setIsResizing] = React.useState(false);
  const save = (next: number) => {
    try {
      localStorage.setItem(SIDEBAR_WIDTH_KEY, String(next));
    } catch {
      // Still holds until the window is closed.
    }
  };
  const startResize = (event: React.PointerEvent) => {
    event.preventDefault();
    const startX = event.clientX;
    const startWidth = width;
    let latest = startWidth;
    setIsResizing(true);
    const { cursor, userSelect } = document.body.style;
    document.body.style.cursor = 'col-resize';
    document.body.style.userSelect = 'none';
    const onMove = (move: PointerEvent) => {
      latest = clampWidth(startWidth + move.clientX - startX);
      setWidth(latest);
    };
    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      document.body.style.cursor = cursor;
      document.body.style.userSelect = userSelect;
      setIsResizing(false);
      save(latest);
    };
    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };
  const resetWidth = () => {
    setWidth(WORKSPACE_SIDEBAR_WIDTH);
    save(WORKSPACE_SIDEBAR_WIDTH);
  };
  return { width, isResizing, startResize, resetWidth };
};

interface WorkspaceSidebarProps {
  workspace: AiWorkspace;
  view: WorkspaceView;
  /** Shows a conversation (from the list, or a new one). */
  onShowChat: () => void;
  onOpenPlugins: () => void;
  onOpenSettings: () => void;
  onCloseSettings: () => void;
  /** Hides the sidebar (the top bar brings it back). */
  onCollapse?: () => void;
  /** The list of settings pages, while the settings are shown. */
  settingsContent?: React.ReactNode;
}

const rowSx = {
  display: 'flex',
  alignItems: 'center',
  gap: 1,
  width: '100%',
  minHeight: 32,
  px: 1,
  py: 0.25,
  border: 0,
  borderRadius: '10px',
  bgcolor: 'transparent',
  color: 'text.primary',
  font: 'inherit',
  fontSize: 13.5,
  textAlign: 'left',
  cursor: 'pointer',
  transition: 'background-color 0.12s ease',
  '&:hover': { bgcolor: 'action.hover' },
  '&:focus-visible': {
    outline: '2px solid',
    outlineColor: 'primary.main',
    outlineOffset: -2,
  },
  '&:disabled': { opacity: 0.5, cursor: 'default' },
} as const;

const iconSx = { fontSize: 17, color: 'text.secondary', flexShrink: 0 };

const sectionTitleSx = {
  fontSize: 11,
  fontWeight: 600,
  color: 'text.disabled',
  letterSpacing: '0.06em',
  textTransform: 'uppercase',
  flex: 1,
  minWidth: 0,
};

const smallButtonSx = {
  width: 22,
  height: 22,
  p: 0,
  borderRadius: 1.5,
  color: 'text.secondary',
};

interface SessionRowProps {
  session: ChatSession;
  isSelected: boolean;
  isRunning: boolean;
  now: number;
  onSelect: () => void;
  onRename: (title: string) => void;
  onDelete: () => void;
}

const SessionRow: React.FC<SessionRowProps> = ({
  session,
  isSelected,
  isRunning,
  now,
  onSelect,
  onRename,
  onDelete,
}) => {
  const [draft, setDraft] = React.useState<string | null>(null);
  const isEditing = draft !== null;
  const time = sessionTime(session);

  // Renaming ends once: by saving or by cancelling. What comes after (the
  // field losing focus as it goes away) changes nothing.
  const isDoneRef = React.useRef(true);
  const startRename = () => {
    isDoneRef.current = false;
    setDraft(session.title);
  };
  const cancel = () => {
    isDoneRef.current = true;
    setDraft(null);
  };
  const save = () => {
    if (isDoneRef.current) return;
    isDoneRef.current = true;
    if (draft !== null) onRename(draft);
    setDraft(null);
  };

  if (isEditing) {
    return (
      <Box
        // Leaving the row (a click elsewhere, Tab past its buttons) keeps
        // the name that was typed, as pressing Enter does.
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) save();
        }}
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.25,
          minHeight: 30,
          pl: 1,
          pr: 0.5,
          borderRadius: 2,
          border: '1px solid',
          borderColor: 'primary.main',
        }}
      >
        <InputBase
          autoFocus
          value={draft}
          onChange={(event) => setDraft(event.target.value)}
          onFocus={(event) => event.target.select()}
          onKeyDown={(event) => {
            if (event.key === 'Enter') {
              event.preventDefault();
              save();
            } else if (event.key === 'Escape') {
              event.preventDefault();
              cancel();
            }
          }}
          inputProps={{ 'aria-label': 'Conversation name', maxLength: 120 }}
          sx={{ flex: 1, minWidth: 0, fontSize: 13 }}
        />
        <Tooltip title="Save name">
          <IconButton size="small" onClick={save} sx={smallButtonSx}>
            <Check sx={{ fontSize: 15 }} />
          </IconButton>
        </Tooltip>
        <Tooltip title="Cancel">
          <IconButton size="small" onClick={cancel} sx={smallButtonSx}>
            <Close sx={{ fontSize: 15 }} />
          </IconButton>
        </Tooltip>
      </Box>
    );
  }

  return (
    <Box
      sx={{
        position: 'relative',
        '&:hover .workspace-session-actions, &:focus-within .workspace-session-actions':
          { display: 'flex' },
        '&:hover .workspace-session-time, &:focus-within .workspace-session-time':
          { visibility: 'hidden' },
      }}
    >
      <Box
        component="button"
        type="button"
        onClick={onSelect}
        aria-current={isSelected ? 'true' : undefined}
        title={session.title}
        sx={{
          ...rowSx,
          pl: 1.25,
          // The open conversation: a soft tint of the brand colour.
          ...(isSelected
            ? {
                bgcolor: (theme) =>
                  alpha(
                    theme.palette.primary.main,
                    theme.palette.mode === 'dark' ? 0.18 : 0.08,
                  ),
                '&:hover': {
                  bgcolor: (theme) =>
                    alpha(
                      theme.palette.primary.main,
                      theme.palette.mode === 'dark' ? 0.22 : 0.11,
                    ),
                },
              }
            : {}),
        }}
      >
        <Box
          component="span"
          sx={{
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
            fontWeight: isSelected ? 600 : 400,
          }}
        >
          {session.title}
        </Box>
        {isRunning ? (
          <CircularProgress
            size={12}
            thickness={5}
            aria-label="The assistant is working"
            sx={{ color: 'text.secondary', flexShrink: 0, mr: 0.25 }}
          />
        ) : (
          time !== undefined && (
            <Box
              component="span"
              className="workspace-session-time"
              sx={{ fontSize: 11.5, color: 'text.disabled', flexShrink: 0 }}
            >
              {formatRelativeTime(time, now)}
            </Box>
          )
        )}
      </Box>
      <Box
        className="workspace-session-actions"
        sx={{
          display: 'none',
          position: 'absolute',
          right: 4,
          top: '50%',
          transform: 'translateY(-50%)',
          alignItems: 'center',
          gap: 0.25,
          borderRadius: 1.5,
          bgcolor: 'background.paper',
        }}
      >
        <Tooltip title="Rename">
          <IconButton
            size="small"
            aria-label={`Rename ${session.title}`}
            onClick={startRename}
            sx={smallButtonSx}
          >
            <EditOutlined sx={{ fontSize: 15 }} />
          </IconButton>
        </Tooltip>
        <Tooltip
          title={
            isRunning
              ? 'The assistant is working on it. Stop it first.'
              : 'Delete'
          }
        >
          {/* The span keeps the tooltip working on a disabled button. */}
          <span>
            <IconButton
              size="small"
              aria-label={`Delete ${session.title}`}
              disabled={isRunning}
              onClick={onDelete}
              sx={smallButtonSx}
            >
              <DeleteOutline sx={{ fontSize: 15 }} />
            </IconButton>
          </span>
        </Tooltip>
      </Box>
    </Box>
  );
};

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  workspace,
  view,
  onShowChat,
  onOpenPlugins,
  onOpenSettings,
  onCloseSettings,
  onCollapse,
  settingsContent,
}) => {
  const { width, isResizing, startResize, resetWidth } = useSidebarWidth();
  const navSx = {
    width,
    flexShrink: 0,
    display: 'flex',
    flexDirection: 'column',
    minHeight: 0,
    position: 'relative',
    bgcolor: 'background.paper',
    borderRight: '1px solid',
    // A barely-there hairline, not a hard dark line.
    borderColor: (theme: any) =>
      theme.palette.mode === 'dark'
        ? 'rgba(255, 255, 255, 0.06)'
        : 'rgba(16, 24, 40, 0.07)',
    '&:hover .workspace-sidebar-collapse': { opacity: 1 },
  } as const;
  // The right edge: drag it to resize; on hover it shows a line and the
  // button that hides the sidebar.
  const edge = (
    <>
      <Box
        role="separator"
        aria-orientation="vertical"
        aria-label="Resize the sidebar"
        aria-valuemin={WORKSPACE_SIDEBAR_MIN_WIDTH}
        aria-valuemax={WORKSPACE_SIDEBAR_MAX_WIDTH}
        aria-valuenow={width}
        onPointerDown={startResize}
        onDoubleClick={resetWidth}
        sx={(theme) => ({
          position: 'absolute',
          top: 0,
          bottom: 0,
          right: -4,
          width: 8,
          zIndex: 3,
          cursor: 'col-resize',
          '&::after': {
            content: '""',
            position: 'absolute',
            top: 0,
            bottom: 0,
            left: 3,
            width: 2,
            borderRadius: 1,
            bgcolor: isResizing
              ? alpha(theme.palette.primary.main, 0.5)
              : 'transparent',
            transition: 'background-color 0.15s ease',
          },
          '&:hover::after': {
            bgcolor: alpha(theme.palette.primary.main, 0.35),
          },
        })}
      />
      {onCollapse && (
        <Tooltip title="Hide the sidebar" placement="right">
          <IconButton
            className="workspace-sidebar-collapse"
            size="small"
            aria-label="Hide the sidebar"
            onClick={onCollapse}
            sx={(theme) => ({
              position: 'absolute',
              top: '50%',
              marginTop: '-12px',
              right: -12,
              zIndex: 4,
              width: 24,
              height: 24,
              p: 0,
              opacity: 0,
              transition: 'opacity 0.15s ease, background-color 0.15s ease',
              color: 'text.secondary',
              bgcolor: 'background.paper',
              border: '1px solid',
              borderColor: 'divider',
              boxShadow:
                theme.palette.mode === 'dark'
                  ? '0 2px 8px rgba(0, 0, 0, 0.4)'
                  : '0 2px 8px rgba(16, 24, 40, 0.08)',
              '&:hover': {
                color: 'text.primary',
                bgcolor: 'background.paper',
              },
              '&:focus-visible': { opacity: 1 },
            })}
          >
            <ChevronLeft sx={{ fontSize: 17 }} />
          </IconButton>
        </Tooltip>
      )}
    </>
  );

  const {
    sessions,
    isLoading,
    selectedSession,
    selectSession,
    startConversation,
    isStarting,
    renameSession,
    deleteSession,
    runningIds,
    projects,
    groupBy,
    setGroupBy,
  } = workspace;

  const [query, setQuery] = React.useState('');
  const [groupMenuAnchor, setGroupMenuAnchor] =
    React.useState<HTMLElement | null>(null);
  const [projectMenuAnchor, setProjectMenuAnchor] =
    React.useState<HTMLElement | null>(null);
  const [closedGroups, setClosedGroups] = React.useState<ReadonlySet<string>>(
    new Set(),
  );
  const [shownCounts, setShownCounts] = React.useState<Record<string, number>>(
    {},
  );
  const [pendingDelete, setPendingDelete] = React.useState<ChatSession | null>(
    null,
  );
  // The name stays in the dialog while it fades out.
  const deleteTitleRef = React.useRef('');
  if (pendingDelete) deleteTitleRef.current = pendingDelete.title;

  // The times ("5m", "3h") move on while the sidebar is open.
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  // A conversation that was just used reads "now" at once.
  React.useEffect(() => setNow(Date.now()), [sessions]);

  const isSearching = query.trim() !== '';
  const grouped = React.useMemo(
    () => groupSessions(filterSessions(sessions, query), projects, groupBy),
    [sessions, query, projects, groupBy],
  );

  const showConversation = (sessionId: number) => {
    selectSession(sessionId);
    onShowChat();
  };

  const hasProjects = projects.length > 0;

  const startIn = (projectId?: number | null) => {
    startConversation(projectId);
    onShowChat();
  };

  const renderRows = (
    key: string,
    items: ChatSession[],
    firstCount: number,
  ) => {
    // Everything that matches is shown while searching.
    const shown = isSearching ? items.length : (shownCounts[key] ?? firstCount);
    const rest = items.length - shown;
    return (
      <>
        {items.slice(0, shown).map((session) => (
          <SessionRow
            key={session.id}
            session={session}
            isSelected={view === 'chat' && session.id === selectedSession?.id}
            isRunning={runningIds.includes(session.id)}
            now={now}
            onSelect={() => showConversation(session.id)}
            onRename={(title) => renameSession(session.id, title)}
            onDelete={() => setPendingDelete(session)}
          />
        ))}
        {rest > 0 && (
          <Box
            component="button"
            type="button"
            onClick={() =>
              setShownCounts((counts) => ({
                ...counts,
                [key]: shown + SHOW_MORE_STEP,
              }))
            }
            sx={{
              ...rowSx,
              pl: 1.25,
              fontSize: 12,
              color: 'text.secondary',
            }}
          >
            Show {Math.min(rest, SHOW_MORE_STEP)} more
          </Box>
        )}
      </>
    );
  };

  const renderGroup = (group: SessionGroup) => {
    const isClosed = !isSearching && closedGroups.has(group.key);
    const GroupIcon = group.kind === 'repo' ? CloudOutlined : FolderOutlined;
    return (
      <Box key={group.key} sx={{ mb: 0.75 }}>
        <Box
          sx={{
            position: 'relative',
            '&:hover .workspace-group-add, &:focus-within .workspace-group-add':
              { display: 'inline-flex' },
          }}
        >
          <Box
            component="button"
            type="button"
            aria-expanded={!isClosed}
            title={group.label}
            onClick={() =>
              setClosedGroups((closed) => {
                const next = new Set(closed);
                if (next.has(group.key)) next.delete(group.key);
                else next.add(group.key);
                return next;
              })
            }
            sx={{ ...rowSx, pr: 4 }}
          >
            <GroupIcon sx={iconSx} />
            <Box
              component="span"
              sx={{
                flex: 1,
                minWidth: 0,
                overflow: 'hidden',
                textOverflow: 'ellipsis',
                whiteSpace: 'nowrap',
                fontWeight: 500,
              }}
            >
              {group.label}
            </Box>
            {isClosed ? (
              <ChevronRight sx={{ ...iconSx, fontSize: 15 }} />
            ) : (
              <ExpandMore sx={{ ...iconSx, fontSize: 15 }} />
            )}
          </Box>
          <Tooltip title={`New conversation in ${group.label}`}>
            {/* The span keeps the tooltip working on a disabled button. */}
            <Box
              component="span"
              className="workspace-group-add"
              sx={{
                display: 'none',
                position: 'absolute',
                right: 26,
                top: '50%',
                transform: 'translateY(-50%)',
                borderRadius: 1.5,
                bgcolor: 'background.paper',
              }}
            >
              <IconButton
                size="small"
                aria-label={`New conversation in ${group.label}`}
                disabled={isStarting}
                onClick={() => startIn(group.projectId)}
                sx={smallButtonSx}
              >
                <Add sx={{ fontSize: 15 }} />
              </IconButton>
            </Box>
          </Tooltip>
        </Box>
        {!isClosed && (
          <Box sx={{ pl: 2.25 }}>
            {renderRows(group.key, group.sessions, GROUP_FIRST_COUNT)}
          </Box>
        )}
      </Box>
    );
  };

  const groupByButton = (
    <>
      <Tooltip title="Group by">
        <IconButton
          size="small"
          aria-label="Group conversations by"
          onClick={(event) => setGroupMenuAnchor(event.currentTarget)}
          sx={smallButtonSx}
        >
          <Tune sx={{ fontSize: 15 }} />
        </IconButton>
      </Tooltip>
      <Menu
        anchorEl={groupMenuAnchor}
        open={Boolean(groupMenuAnchor)}
        onClose={() => setGroupMenuAnchor(null)}
        slotProps={{
          paper: {
            sx: {
              minWidth: 170,
              borderRadius: 2,
              border: 1,
              borderColor: 'divider',
            },
          },
        }}
      >
        <Typography
          sx={{ px: 2, pt: 0.5, pb: 0.75, fontSize: 11.5 }}
          color="text.secondary"
        >
          Group by
        </Typography>
        {WORKSPACE_GROUP_BY.map((option) => (
          <MenuItem
            key={option.value}
            dense
            selected={option.value === groupBy}
            onClick={() => {
              setGroupBy(option.value);
              setGroupMenuAnchor(null);
            }}
          >
            <ListItemText
              primary={option.label}
              primaryTypographyProps={{ fontSize: 13 }}
            />
            {option.value === groupBy && (
              <Check sx={{ fontSize: 15, ml: 1.5, color: 'text.secondary' }} />
            )}
          </MenuItem>
        ))}
      </Menu>
    </>
  );

  const renderHistory = () => {
    if (isLoading && sessions.length === 0) {
      return (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 3 }}>
          <CircularProgress size={16} />
        </Box>
      );
    }

    const isEmpty =
      grouped.groups.length === 0 && grouped.ungrouped.length === 0;
    let groupsTitle = 'Conversations';
    if (groupBy === 'project') groupsTitle = 'Projects';
    if (groupBy === 'repo') groupsTitle = 'Repos';
    // Without groups there is one list, under one title.
    const hasGroups = grouped.groups.length > 0;

    return (
      <>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            pl: 1,
            pr: 0.5,
            minHeight: 26,
          }}
        >
          <Typography component="h2" sx={sectionTitleSx}>
            {hasGroups ? groupsTitle : 'Conversations'}
          </Typography>
          {groupByButton}
        </Box>

        {isEmpty && (
          <Typography
            sx={{ px: 1.25, py: 1, fontSize: 12.5 }}
            color="text.secondary"
          >
            {isSearching
              ? 'No conversation has that in its name.'
              : 'No conversations yet.'}
          </Typography>
        )}

        {grouped.groups.map(renderGroup)}

        {hasGroups && grouped.ungrouped.length > 0 && (
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              pl: 1,
              pr: 0.5,
              mt: 1,
              minHeight: 26,
            }}
          >
            <Typography component="h2" sx={sectionTitleSx}>
              Conversations
            </Typography>
          </Box>
        )}
        {renderRows('ungrouped', grouped.ungrouped, UNGROUPED_FIRST_COUNT)}
      </>
    );
  };

  if (view === 'settings') {
    return (
      <Box component="nav" aria-label="Settings" sx={navSx}>
        {edge}
        <Box
          sx={{
            p: 1,
            pb: 0.5,
            display: 'flex',
            alignItems: 'center',
            gap: 0.5,
          }}
        >
          <Box
            component="button"
            type="button"
            onClick={onCloseSettings}
            sx={{ ...rowSx, flex: 1, minWidth: 0 }}
          >
            <ArrowBack sx={iconSx} />
            <Box component="span" sx={{ fontWeight: 500 }}>
              Back to conversations
            </Box>
          </Box>
        </Box>
        <Box sx={{ flex: 1, minHeight: 0, overflow: 'hidden' }}>
          {settingsContent}
        </Box>
      </Box>
    );
  }

  return (
    <Box component="nav" aria-label="Conversations" sx={navSx}>
      {edge}
      <Box sx={{ p: 1, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5, mb: 0.75 }}>
          <Box
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 0.75,
              flex: 1,
              minWidth: 0,
              px: 1.25,
              height: 34,
              borderRadius: '10px',
              border: '1px solid',
              borderColor: 'transparent',
              bgcolor: 'action.hover',
              transition:
                'border-color 0.15s ease, background-color 0.15s ease',
              '&:focus-within': {
                borderColor: (theme) => alpha(theme.palette.primary.main, 0.4),
                bgcolor: 'background.paper',
              },
            }}
          >
            <Search sx={{ ...iconSx, fontSize: 16 }} />
            <InputBase
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Escape') setQuery('');
              }}
              placeholder="Search conversations"
              inputProps={{ 'aria-label': 'Search conversations by name' }}
              sx={{ flex: 1, minWidth: 0, fontSize: 13 }}
            />
            {query && (
              <IconButton
                size="small"
                aria-label="Clear search"
                onClick={() => setQuery('')}
                sx={smallButtonSx}
              >
                <Close sx={{ fontSize: 14 }} />
              </IconButton>
            )}
          </Box>
        </Box>

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
          {/* A global conversation, of no project: it is listed under
              "Conversations". The arrow and the "+" of a project group
              start one in a project. */}
          <Box
            component="button"
            type="button"
            disabled={isStarting}
            onClick={() => startIn(null)}
            sx={rowSx}
          >
            <Add sx={iconSx} />
            <Box component="span" sx={{ flex: 1 }}>
              New Conversation
            </Box>
          </Box>
          {hasProjects && (
            <>
              <Tooltip title="New conversation in a project">
                {/* The span keeps the tooltip working on a disabled button. */}
                <span>
                  <IconButton
                    size="small"
                    aria-label="New conversation in a project"
                    disabled={isStarting}
                    onClick={(event) =>
                      setProjectMenuAnchor(event.currentTarget)
                    }
                    sx={{ ...smallButtonSx, width: 26, height: 26 }}
                  >
                    <KeyboardArrowDown sx={{ fontSize: 16 }} />
                  </IconButton>
                </span>
              </Tooltip>
              <Menu
                anchorEl={projectMenuAnchor}
                open={Boolean(projectMenuAnchor)}
                onClose={() => setProjectMenuAnchor(null)}
                anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}
                transformOrigin={{ vertical: 'top', horizontal: 'left' }}
                slotProps={{
                  paper: {
                    sx: {
                      mt: 0.5,
                      minWidth: 220,
                      maxWidth: 340,
                      maxHeight: 360,
                      borderRadius: 2,
                      border: 1,
                      borderColor: 'divider',
                    },
                  },
                }}
              >
                <Typography
                  sx={{ px: 2, pt: 0.5, pb: 0.75, fontSize: 11.5 }}
                  color="text.secondary"
                >
                  New conversation in
                </Typography>
                {projects.map((project) => (
                  <MenuItem
                    key={project.id}
                    dense
                    onClick={() => {
                      setProjectMenuAnchor(null);
                      startIn(project.id);
                    }}
                  >
                    <ListItemIcon sx={{ minWidth: 28 }}>
                      <FolderOutlined sx={{ fontSize: 16 }} />
                    </ListItemIcon>
                    <ListItemText
                      primary={project.name}
                      primaryTypographyProps={{ fontSize: 13, noWrap: true }}
                    />
                  </MenuItem>
                ))}
              </Menu>
            </>
          )}
        </Box>

        <Box
          component="button"
          type="button"
          onClick={onOpenPlugins}
          aria-current={view === 'plugins' ? 'page' : undefined}
          sx={{
            ...rowSx,
            bgcolor: view === 'plugins' ? 'action.selected' : 'transparent',
          }}
        >
          <ExtensionOutlined sx={iconSx} />
          <Box component="span">Plugins</Box>
        </Box>
      </Box>

      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          overflowY: 'auto',
          overflowX: 'hidden',
          px: 1,
          pt: 0.5,
          pb: 1,
        }}
      >
        {renderHistory()}
      </Box>

      <Box
        sx={{
          p: 1,
          // A barely-there hairline above Settings, like the sidebar's edge.
          borderTop: '1px solid',
          borderColor: (theme) =>
            theme.palette.mode === 'dark'
              ? 'rgba(255, 255, 255, 0.06)'
              : 'rgba(16, 24, 40, 0.06)',
        }}
      >
        <Box
          component="button"
          type="button"
          onClick={onOpenSettings}
          sx={rowSx}
        >
          <SettingsOutlined sx={iconSx} />
          <Box component="span">Settings</Box>
        </Box>
      </Box>

      <Dialog
        open={Boolean(pendingDelete)}
        onClose={() => setPendingDelete(null)}
        maxWidth="xs"
        fullWidth
        PaperProps={{ sx: { borderRadius: 3 } }}
      >
        <DialogTitle sx={{ fontSize: 16, pb: 1 }}>
          Delete this conversation?
        </DialogTitle>
        <DialogContent>
          <DialogContentText sx={{ fontSize: 13.5 }}>
            “{deleteTitleRef.current}” and all its messages are deleted. This
            cannot be undone.
          </DialogContentText>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button
            size="small"
            onClick={() => setPendingDelete(null)}
            sx={{ textTransform: 'none' }}
          >
            Cancel
          </Button>
          <Button
            size="small"
            variant="contained"
            color="error"
            onClick={() => {
              if (pendingDelete) deleteSession(pendingDelete.id);
              setPendingDelete(null);
            }}
            sx={{ textTransform: 'none' }}
          >
            Delete
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

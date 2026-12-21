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
  Divider,
  IconButton,
  InputBase,
  ListItemIcon,
  ListItemText,
  Menu,
  MenuItem,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  AccountTreeOutlined,
  Add,
  ArrowBack,
  Check,
  Close,
  DeleteOutline,
  DriveFileMoveOutlined,
  EditOutlined,
  ExtensionOutlined,
  FolderOutlined,
  History,
  KeyboardArrowDown,
  ListOutlined,
  MoreHoriz,
  PlaylistAddOutlined,
  PushPin,
  PushPinOutlined,
  Search,
  SettingsOutlined,
  Tune,
} from '@mui/icons-material';
import type { ChatFolder, ChatSession } from '../../../types/chat';
import type { AiWorkspace } from './useAiWorkspace';
import {
  GROUP_FIRST_COUNT,
  SHOW_MORE_STEP,
  UNGROUPED_FIRST_COUNT,
  WORKSPACE_GROUP_BY,
  filterSessions,
  formatRelativeTime,
  groupSessions,
  isUntouchedSession,
  sessionTime,
  type SessionMove,
  type SessionPlace,
  type WorkspaceProject,
} from './workspaceSessions';

/** What the main area of the workspace shows. */
export type WorkspaceView = 'chat' | 'plugins' | 'settings';

interface WorkspaceSidebarProps {
  workspace: AiWorkspace;
  view: WorkspaceView;
  /** Shows a conversation (from the list, or a new one). */
  onShowChat: () => void;
  onOpenPlugins: () => void;
  /** Without it there is no Settings button: the Studio sidebar has one. */
  onOpenSettings?: () => void;
  onCloseSettings: () => void;
  /** The list of settings pages, while the settings are shown. */
  settingsContent?: React.ReactNode;
}

const rowSx = {
  display: 'flex',
  alignItems: 'center',
  gap: 1,
  width: '100%',
  minHeight: 30,
  px: 1,
  py: 0.25,
  border: 0,
  borderRadius: 2,
  bgcolor: 'transparent',
  color: 'text.primary',
  font: 'inherit',
  fontSize: 13,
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
  fontSize: 11.5,
  fontWeight: 600,
  color: 'text.secondary',
  letterSpacing: '0.02em',
  flex: 1,
  minWidth: 0,
};

const sectionHeaderSx = {
  display: 'flex',
  alignItems: 'center',
  pl: 1,
  pr: 0.5,
  minHeight: 26,
} as const;

/** In a project or section, conversations are a little to the right of its title. */
const conversationListSx = { pl: 2.25 };

const smallButtonSx = {
  width: 22,
  height: 22,
  p: 0,
  borderRadius: 1.5,
  color: 'text.secondary',
};

/**
 * The buttons of a row, at its right end in line with the ones of the
 * header. They are shown on hover in the place of the time, and the name
 * makes room for them.
 */
const rowActionsSx = {
  display: 'none',
  position: 'absolute',
  right: 4,
  top: '50%',
  transform: 'translateY(-50%)',
  alignItems: 'center',
  gap: 0.25,
} as const;

const rowWithActionsSx = (buttonCount: number, isMenuOpen: boolean) => {
  const shownSx = {
    '& > button': { pr: `${buttonCount * 24 + 6}px` },
    '& .workspace-row-actions': { display: 'flex' },
    '& .workspace-row-end': { display: 'none' },
  };
  return {
    position: 'relative',
    '&:hover, &:focus-within': shownSx,
    // Says which row the open menu is of.
    ...(isMenuOpen ? shownSx : null),
  } as const;
};

const menuPaperSx = {
  minWidth: 170,
  maxWidth: 300,
  maxHeight: 360,
  borderRadius: 2,
  border: 1,
  borderColor: 'divider',
} as const;

/**
 * Where the menu of a button opens. A place and not the button: the button
 * is hidden again once the mouse leaves its row.
 */
const menuPositionOf = (button: HTMLElement) => {
  const { bottom, left } = button.getBoundingClientRect();
  return { top: bottom + 2, left };
};

const menuIconSx = { minWidth: 28, '& svg': { fontSize: 16 } };

/** An answer ended in a conversation that was not shown. */
const UnseenDot: React.FC = () => (
  <Box
    component="span"
    role="img"
    aria-label="New answer"
    sx={{
      width: 8,
      height: 8,
      mr: 0.5,
      flexShrink: 0,
      borderRadius: '50%',
      bgcolor: 'primary.main',
    }}
  />
);

interface DropAreaProps {
  /** A conversation that can be put here is being dragged. */
  isActive: boolean;
  onDrop: () => void;
  children: React.ReactNode;
}

/** A part of the list a dragged conversation can be dropped on. */
const DropArea: React.FC<DropAreaProps> = ({ isActive, onDrop, children }) => {
  const [isOver, setIsOver] = React.useState(false);
  return (
    <Box
      onDragOver={(event) => {
        if (!isActive) return;
        event.preventDefault();
        setIsOver(true);
      }}
      onDragLeave={(event) => {
        // Going over something inside of it is not leaving it.
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) {
          setIsOver(false);
        }
      }}
      onDrop={(event) => {
        setIsOver(false);
        if (!isActive) return;
        event.preventDefault();
        onDrop();
      }}
      sx={{
        borderRadius: 2,
        // An empty place can still be dropped on while something is dragged.
        ...(isActive ? { minHeight: 32 } : null),
        ...(isActive && isOver
          ? {
              bgcolor: 'action.hover',
              outline: '1px solid',
              outlineColor: 'primary.main',
              outlineOffset: -1,
            }
          : null),
      }}
    >
      {children}
    </Box>
  );
};

interface NameEditorProps {
  /** The name there is; empty for something new. */
  name: string;
  /** What the name is of, for screen readers. */
  label: string;
  onSave: (name: string) => void;
  onCancel: () => void;
}

/** Takes the place of a row while its name is typed. */
const NameEditor: React.FC<NameEditorProps> = ({
  name,
  label,
  onSave,
  onCancel,
}) => {
  const [draft, setDraft] = React.useState(name);
  // Editing ends once: by saving or by cancelling. What comes after (the
  // field losing focus as it goes away) changes nothing.
  const isDoneRef = React.useRef(false);
  const cancel = () => {
    isDoneRef.current = true;
    onCancel();
  };
  const save = () => {
    if (isDoneRef.current) return;
    isDoneRef.current = true;
    onSave(draft);
  };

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
        inputProps={{ 'aria-label': label, maxLength: 120 }}
        // The theme makes every input 48 pixels tall.
        sx={{ flex: 1, minWidth: 0, height: 28, fontSize: 13 }}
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
};

interface SessionRowProps {
  session: ChatSession;
  isSelected: boolean;
  isRunning: boolean;
  isUnseen: boolean;
  now: number;
  folders: ReadonlyArray<ChatFolder>;
  /** The project it belongs to, when that still exists. */
  project: WorkspaceProject | undefined;
  onSelect: () => void;
  onRename: (title: string) => void;
  onMove: (move: SessionMove) => void;
  onDelete: () => void;
  onDragStart: () => void;
  onDragEnd: () => void;
}

const SessionRow: React.FC<SessionRowProps> = ({
  session,
  isSelected,
  isRunning,
  isUnseen,
  now,
  folders,
  project,
  onSelect,
  onRename,
  onMove,
  onDelete,
  onDragStart,
  onDragEnd,
}) => {
  const [isEditing, setIsEditing] = React.useState(false);
  const [menuPosition, setMenuPosition] = React.useState<
    { top: number; left: number } | undefined
  >(undefined);
  const [moveMenuPosition, setMoveMenuPosition] = React.useState<
    { top: number; left: number } | undefined
  >(undefined);
  // Renaming starts once the menu is gone: until then the menu takes the
  // focus back from the name field, which would end it.
  const isRenamePickedRef = React.useRef(false);
  const time = sessionTime(session);

  if (isEditing) {
    return (
      <NameEditor
        name={session.title}
        label="Conversation name"
        onSave={(title) => {
          setIsEditing(false);
          onRename(title);
        }}
        onCancel={() => setIsEditing(false)}
      />
    );
  }

  const isInFolder = folders.some((folder) => folder.id === session.folderId);
  const isInRecents = !isInFolder && (session.inRecents || !project);
  const renderPlace = (
    key: string,
    label: string,
    Icon: typeof History,
    isItsPlace: boolean,
    place: SessionPlace,
  ) => {
    // A pinned one is shown among the pinned ones: putting it in its own
    // place again takes it from there.
    const isCurrent = isItsPlace && !session.isPinned;
    return (
      <MenuItem
        key={key}
        dense
        selected={isCurrent}
        onClick={() => {
          setMoveMenuPosition(undefined);
          if (!isCurrent) onMove({ ...place, isPinned: false });
        }}
      >
        <ListItemIcon sx={{ minWidth: 28 }}>
          <Icon sx={{ fontSize: 16 }} />
        </ListItemIcon>
        <ListItemText
          primary={label}
          primaryTypographyProps={{ fontSize: 13, noWrap: true }}
        />
        {isCurrent && (
          <Check sx={{ fontSize: 15, ml: 1.5, color: 'text.secondary' }} />
        )}
      </MenuItem>
    );
  };

  return (
    <Box
      draggable
      onDragStart={(event) => {
        // eslint-disable-next-line no-param-reassign
        event.dataTransfer.effectAllowed = 'move';
        // Its own type: dropped on the input, it is not text to insert.
        event.dataTransfer.setData(
          'application/x-rosetta-conversation',
          String(session.id),
        );
        onDragStart();
      }}
      onDragEnd={onDragEnd}
      sx={rowWithActionsSx(
        1,
        menuPosition !== undefined || moveMenuPosition !== undefined,
      )}
    >
      <Box
        component="button"
        type="button"
        onClick={onSelect}
        onContextMenu={(event) => {
          event.preventDefault();
          setMenuPosition({ top: event.clientY, left: event.clientX });
        }}
        aria-current={isSelected ? 'true' : undefined}
        title={session.title}
        sx={{
          ...rowSx,
          pl: 1.25,
          bgcolor: isSelected ? 'action.selected' : 'transparent',
          '&:hover': {
            bgcolor: isSelected ? 'action.selected' : 'action.hover',
          },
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
        {isRunning && (
          <CircularProgress
            size={12}
            thickness={5}
            aria-label="The assistant is working"
            sx={{ color: 'text.secondary', flexShrink: 0, mr: 0.25 }}
          />
        )}
        {!isRunning && isUnseen && <UnseenDot />}
        {!isRunning && !isUnseen && time !== undefined && (
          <Box
            component="span"
            className="workspace-row-end"
            sx={{ fontSize: 11.5, color: 'text.disabled', flexShrink: 0 }}
          >
            {formatRelativeTime(time, now)}
          </Box>
        )}
      </Box>
      <Box className="workspace-row-actions" sx={rowActionsSx}>
        <Tooltip title="More">
          <IconButton
            size="small"
            aria-label={`More for ${session.title}`}
            aria-haspopup="menu"
            onClick={(event) =>
              setMenuPosition(menuPositionOf(event.currentTarget))
            }
            sx={smallButtonSx}
          >
            <MoreHoriz sx={{ fontSize: 15 }} />
          </IconButton>
        </Tooltip>
      </Box>
      <Menu
        anchorReference="anchorPosition"
        anchorPosition={menuPosition}
        open={menuPosition !== undefined}
        onClose={() => setMenuPosition(undefined)}
        TransitionProps={{
          onExited: () => {
            if (isRenamePickedRef.current) setIsEditing(true);
            isRenamePickedRef.current = false;
          },
        }}
        slotProps={{ paper: { sx: menuPaperSx } }}
      >
        <MenuItem
          dense
          onClick={() => {
            setMenuPosition(undefined);
            onMove({ isPinned: !session.isPinned });
          }}
        >
          <ListItemIcon sx={menuIconSx}>
            {session.isPinned ? <PushPin /> : <PushPinOutlined />}
          </ListItemIcon>
          <ListItemText
            primary={session.isPinned ? 'Unpin' : 'Pin'}
            primaryTypographyProps={{ fontSize: 13 }}
          />
        </MenuItem>
        <MenuItem
          dense
          onClick={() => {
            isRenamePickedRef.current = true;
            setMenuPosition(undefined);
          }}
        >
          <ListItemIcon sx={menuIconSx}>
            <EditOutlined />
          </ListItemIcon>
          <ListItemText
            primary="Rename"
            primaryTypographyProps={{ fontSize: 13 }}
          />
        </MenuItem>
        <MenuItem
          dense
          onClick={() => {
            // In the place of this menu.
            setMoveMenuPosition(menuPosition);
            setMenuPosition(undefined);
          }}
        >
          <ListItemIcon sx={menuIconSx}>
            <DriveFileMoveOutlined />
          </ListItemIcon>
          <ListItemText
            primary="Move to…"
            primaryTypographyProps={{ fontSize: 13 }}
          />
        </MenuItem>
        <Divider />
        <MenuItem
          dense
          disabled={isRunning}
          onClick={() => {
            setMenuPosition(undefined);
            onDelete();
          }}
          sx={{ color: 'error.main' }}
        >
          <ListItemIcon sx={{ ...menuIconSx, color: 'inherit' }}>
            <DeleteOutline />
          </ListItemIcon>
          <ListItemText
            primary="Delete"
            secondary={isRunning ? 'Stop the assistant first' : undefined}
            primaryTypographyProps={{ fontSize: 13 }}
            secondaryTypographyProps={{ fontSize: 11.5 }}
          />
        </MenuItem>
      </Menu>
      <Menu
        anchorReference="anchorPosition"
        anchorPosition={moveMenuPosition}
        open={moveMenuPosition !== undefined}
        onClose={() => setMoveMenuPosition(undefined)}
        slotProps={{ paper: { sx: menuPaperSx } }}
      >
        <Typography
          sx={{ px: 2, pt: 0.5, pb: 0.75, fontSize: 11.5 }}
          color="text.secondary"
        >
          Move to
        </Typography>
        {folders.map((folder) =>
          renderPlace(
            `folder:${folder.id}`,
            folder.name,
            ListOutlined,
            folder.id === session.folderId,
            // Out of the folder again (it was deleted), it is in Recents.
            { folderId: folder.id, inRecents: true },
          ),
        )}
        {renderPlace('recents', 'Recents', History, isInRecents, {
          folderId: null,
          inRecents: true,
        })}
        {project &&
          renderPlace(
            'project',
            `Project ${project.name}`,
            AccountTreeOutlined,
            !isInFolder && !isInRecents,
            { folderId: null, inRecents: false },
          )}
      </Menu>
    </Box>
  );
};

interface GroupSectionProps {
  label: string;
  isClosed: boolean;
  /** One of its conversations has an answer that was not seen yet. */
  hasUnseen: boolean;
  /** Not given while a search keeps every section open. */
  onToggle?: () => void;
  isStarting: boolean;
  onStart: () => void;
  /** Given for a folder, which can be renamed and deleted. */
  onRename?: (name: string) => void;
  onDelete?: () => void;
  children: React.ReactNode;
}

/** A project, a repo or a folder with its conversations. */
const GroupSection: React.FC<GroupSectionProps> = ({
  label,
  isClosed,
  hasUnseen,
  onToggle,
  isStarting,
  onStart,
  onRename,
  onDelete,
  children,
}) => {
  const [isEditing, setIsEditing] = React.useState(false);
  const [menuPosition, setMenuPosition] = React.useState<
    { top: number; left: number } | undefined
  >(undefined);
  // Renaming starts once the menu is gone: until then the menu takes the
  // focus back from the name field, which would end it.
  const isRenamePickedRef = React.useRef(false);

  return (
    <Box sx={{ mb: 0.75 }}>
      {isEditing && onRename ? (
        <NameEditor
          name={label}
          label="Section name"
          onSave={(name) => {
            setIsEditing(false);
            onRename(name);
          }}
          onCancel={() => setIsEditing(false)}
        />
      ) : (
        <Box sx={rowWithActionsSx(2, menuPosition !== undefined)}>
          <Box
            component="button"
            type="button"
            aria-expanded={!isClosed}
            title={label}
            onClick={onToggle}
            // Still reachable with Tab while a search keeps it open: its
            // buttons show when it has the focus.
            aria-disabled={onToggle ? undefined : true}
            sx={rowSx}
          >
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
              {label}
            </Box>
            {isClosed && hasUnseen && <UnseenDot />}
          </Box>
          <Box className="workspace-row-actions" sx={rowActionsSx}>
            <Tooltip title={`New conversation in ${label}`}>
              {/* The span keeps the tooltip working on a disabled button. */}
              <span>
                <IconButton
                  size="small"
                  aria-label={`New conversation in ${label}`}
                  disabled={isStarting}
                  onClick={onStart}
                  sx={smallButtonSx}
                >
                  <Add sx={{ fontSize: 15 }} />
                </IconButton>
              </span>
            </Tooltip>
            <Tooltip title="More">
              <IconButton
                size="small"
                aria-label={`More for ${label}`}
                aria-haspopup="menu"
                onClick={(event) =>
                  setMenuPosition(menuPositionOf(event.currentTarget))
                }
                sx={smallButtonSx}
              >
                <MoreHoriz sx={{ fontSize: 15 }} />
              </IconButton>
            </Tooltip>
          </Box>
        </Box>
      )}
      <Menu
        anchorReference="anchorPosition"
        anchorPosition={menuPosition}
        open={menuPosition !== undefined}
        onClose={() => setMenuPosition(undefined)}
        TransitionProps={{
          onExited: () => {
            if (isRenamePickedRef.current) setIsEditing(true);
            isRenamePickedRef.current = false;
          },
        }}
        slotProps={{ paper: { sx: { ...menuPaperSx, minWidth: 130 } } }}
      >
        <MenuItem
          dense
          sx={{ fontSize: 13 }}
          disabled={!onToggle}
          onClick={() => {
            setMenuPosition(undefined);
            onToggle?.();
          }}
        >
          {isClosed ? 'Expand' : 'Collapse'}
        </MenuItem>
        {onRename && (
          <MenuItem
            dense
            sx={{ fontSize: 13 }}
            onClick={() => {
              isRenamePickedRef.current = true;
              setMenuPosition(undefined);
            }}
          >
            Rename
          </MenuItem>
        )}
        {onDelete && (
          <MenuItem
            dense
            sx={{ fontSize: 13 }}
            onClick={() => {
              setMenuPosition(undefined);
              onDelete();
            }}
          >
            Delete
          </MenuItem>
        )}
      </Menu>
      {!isClosed && <Box sx={conversationListSx}>{children}</Box>}
    </Box>
  );
};

interface DeleteDialogProps {
  isOpen: boolean;
  title: string;
  text: string;
  onCancel: () => void;
  onDelete: () => void;
}

const DeleteDialog: React.FC<DeleteDialogProps> = ({
  isOpen,
  title,
  text,
  onCancel,
  onDelete,
}) => (
  <Dialog
    open={isOpen}
    onClose={onCancel}
    maxWidth="xs"
    fullWidth
    PaperProps={{ sx: { borderRadius: 3 } }}
  >
    <DialogTitle sx={{ fontSize: 16, pb: 1 }}>{title}</DialogTitle>
    <DialogContent>
      <DialogContentText sx={{ fontSize: 13.5 }}>{text}</DialogContentText>
    </DialogContent>
    <DialogActions sx={{ px: 3, pb: 2 }}>
      <Button size="small" onClick={onCancel} sx={{ textTransform: 'none' }}>
        Cancel
      </Button>
      <Button
        size="small"
        variant="contained"
        color="error"
        onClick={onDelete}
        sx={{ textTransform: 'none' }}
      >
        Delete
      </Button>
    </DialogActions>
  </Dialog>
);

export const WorkspaceSidebar: React.FC<WorkspaceSidebarProps> = ({
  workspace,
  view,
  onShowChat,
  onOpenPlugins,
  onOpenSettings,
  onCloseSettings,
  settingsContent,
}) => {
  const {
    sessions,
    isLoading,
    selectedSession,
    selectSession,
    startConversation,
    isStarting,
    renameSession,
    deleteSession,
    moveSession,
    folders,
    createFolder,
    renameFolder,
    deleteFolder,
    runningIds,
    unseenIds,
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
  const [pendingFolderDelete, setPendingFolderDelete] =
    React.useState<ChatFolder | null>(null);
  const deleteFolderNameRef = React.useRef('');
  if (pendingFolderDelete) {
    deleteFolderNameRef.current = pendingFolderDelete.name;
  }
  const [isAddingFolder, setIsAddingFolder] = React.useState(false);
  const [dragged, setDragged] = React.useState<ChatSession | null>(null);
  const draggedProject = projects.find(
    (project) => project.id === dragged?.projectId,
  );
  const dropDragged = (move: SessionMove) => {
    if (dragged) moveSession(dragged.id, move);
    setDragged(null);
  };

  // The times ("5m", "3h") move on while the sidebar is open.
  const [now, setNow] = React.useState(() => Date.now());
  React.useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);
  // A conversation that was just used reads "now" at once.
  React.useEffect(() => setNow(Date.now()), [sessions]);

  const isSearching = query.trim() !== '';
  // A conversation shows once something was done with it: one that was only
  // started is not listed.
  const grouped = React.useMemo(
    () =>
      groupSessions(
        filterSessions(
          sessions.filter(
            (session) =>
              !isUntouchedSession(session) || runningIds.includes(session.id),
          ),
          query,
        ),
        projects,
        groupBy,
        folders,
      ),
    [sessions, runningIds, query, projects, groupBy, folders],
  );

  const showConversation = (sessionId: number) => {
    selectSession(sessionId);
    onShowChat();
  };

  const startIn = (target?: { projectId?: number; folderId?: number }) => {
    startConversation(target);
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
            isUnseen={unseenIds.includes(session.id)}
            now={now}
            folders={folders}
            project={projects.find((item) => item.id === session.projectId)}
            onSelect={() => showConversation(session.id)}
            onRename={(title) => renameSession(session.id, title)}
            onMove={(move) => moveSession(session.id, move)}
            onDelete={() => setPendingDelete(session)}
            // After the browser began the drag: what shows up because of it
            // would end the drag when it moved the row.
            onDragStart={() => setTimeout(() => setDragged(session), 0)}
            onDragEnd={() => setTimeout(() => setDragged(null), 0)}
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

  const sectionProps = (key: string, items: ChatSession[]) => ({
    hasUnseen: items.some((session) => unseenIds.includes(session.id)),
    isClosed: !isSearching && closedGroups.has(key),
    // A search shows every section open; what was closed stays closed for
    // when the search is cleared.
    onToggle: isSearching
      ? undefined
      : () =>
          setClosedGroups((closed) => {
            const next = new Set(closed);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
          }),
    isStarting,
  });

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

    const folderGroups = grouped.folders.filter(
      ({ sessions: items }) => !isSearching || items.length > 0,
    );
    const hasGroups = grouped.groups.length > 0;
    // The projects (or repos) and the folders are one list. Without any of
    // them, or without grouping, Recents is the list that has the title.
    const hasMainList =
      hasGroups || (groupBy !== 'none' && folderGroups.length > 0);
    // The pinned ones are listed too: then there is something.
    const isNothingListed =
      !hasMainList &&
      grouped.ungrouped.length === 0 &&
      grouped.pinned.length === 0 &&
      (!isSearching || folderGroups.length === 0);
    let title = 'Recents';
    if (hasMainList) title = groupBy === 'repo' ? 'Repos' : 'Projects';

    const newFolderEditor = isAddingFolder && (
      <NameEditor
        name=""
        label="Section name"
        onSave={(name) => {
          setIsAddingFolder(false);
          createFolder(name);
        }}
        onCancel={() => setIsAddingFolder(false)}
      />
    );
    const folderSections = folderGroups.map(({ folder, sessions: items }) => {
      const key = `folder:${folder.id}`;
      return (
        <DropArea
          key={key}
          isActive={
            dragged !== null &&
            (dragged.isPinned || dragged.folderId !== folder.id)
          }
          onDrop={() =>
            dropDragged({
              folderId: folder.id,
              inRecents: true,
              isPinned: false,
            })
          }
        >
          <GroupSection
            // eslint-disable-next-line react/jsx-props-no-spreading
            {...sectionProps(key, items)}
            label={folder.name}
            onStart={() => startIn({ folderId: folder.id })}
            onRename={(name) => renameFolder(folder.id, name)}
            onDelete={() => setPendingFolderDelete(folder)}
          >
            {items.length === 0 ? (
              <Typography
                sx={{ px: 1.25, py: 0.5, fontSize: 12 }}
                color="text.secondary"
              >
                No conversations yet.
              </Typography>
            ) : (
              renderRows(key, items, GROUP_FIRST_COUNT)
            )}
          </GroupSection>
        </DropArea>
      );
    });

    const recentRows = renderRows(
      'ungrouped',
      grouped.ungrouped,
      UNGROUPED_FIRST_COUNT,
    );
    const isDraggedInRecents =
      dragged !== null &&
      !dragged.isPinned &&
      dragged.folderId === null &&
      dragged.inRecents;
    const recentsDropProps = {
      isActive: dragged !== null && !isDraggedInRecents,
      onDrop: () =>
        dropDragged({ folderId: null, inRecents: true, isPinned: false }),
    };

    return (
      <>
        {grouped.pinned.length > 0 && (
          <Box sx={{ mb: 1 }}>
            <Box sx={sectionHeaderSx}>
              <Typography component="h2" sx={sectionTitleSx}>
                Pinned
              </Typography>
            </Box>
            {renderRows('pinned', grouped.pinned, grouped.pinned.length)}
          </Box>
        )}

        {!hasMainList && newFolderEditor}
        {!hasMainList && folderSections}

        <Box sx={sectionHeaderSx}>
          <Typography component="h2" sx={sectionTitleSx}>
            {title}
          </Typography>
          <Tooltip title="New section">
            <IconButton
              size="small"
              aria-label="New section"
              onClick={() => setIsAddingFolder(true)}
              sx={smallButtonSx}
            >
              <PlaylistAddOutlined sx={{ fontSize: 15 }} />
            </IconButton>
          </Tooltip>
          {groupByButton}
        </Box>
        {hasMainList && newFolderEditor}

        {isNothingListed && (
          <Typography
            sx={{ px: 1.25, py: 1, fontSize: 12.5 }}
            color="text.secondary"
          >
            {isSearching
              ? 'No conversation has that in its name.'
              : 'No conversations yet.'}
          </Typography>
        )}

        {grouped.groups.map((group) => (
          <DropArea
            key={group.key}
            // Only back to where it belongs: its project is what the
            // assistant works on, and dropping does not change that.
            isActive={
              draggedProject !== undefined &&
              !group.sessions.some((session) => session.id === dragged?.id) &&
              (group.kind === 'repo'
                ? draggedProject.repo === group.label
                : draggedProject.id === group.projectId)
            }
            onDrop={() =>
              dropDragged({ folderId: null, inRecents: false, isPinned: false })
            }
          >
            <GroupSection
              // eslint-disable-next-line react/jsx-props-no-spreading
              {...sectionProps(group.key, group.sessions)}
              label={group.label}
              onStart={() => startIn({ projectId: group.projectId })}
            >
              {renderRows(group.key, group.sessions, GROUP_FIRST_COUNT)}
            </GroupSection>
          </DropArea>
        ))}
        {hasMainList && folderSections}

        {!hasMainList && (
          // eslint-disable-next-line react/jsx-props-no-spreading
          <DropArea {...recentsDropProps}>{recentRows}</DropArea>
        )}
        {hasMainList &&
          (grouped.ungrouped.length > 0 || recentsDropProps.isActive) && (
            // eslint-disable-next-line react/jsx-props-no-spreading
            <DropArea {...recentsDropProps}>
              <Box sx={{ ...sectionHeaderSx, mt: 1 }}>
                <Typography component="h2" sx={sectionTitleSx}>
                  Recents
                </Typography>
              </Box>
              {recentRows}
            </DropArea>
          )}
      </>
    );
  };

  if (view === 'settings') {
    return (
      <Box
        component="nav"
        aria-label="Settings"
        sx={{
          flex: 1,
          display: 'flex',
          flexDirection: 'column',
          minHeight: 0,
          bgcolor: 'background.paper',
        }}
      >
        <Box sx={{ p: 1, pb: 0.5 }}>
          <Box
            component="button"
            type="button"
            onClick={onCloseSettings}
            sx={rowSx}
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
    <Box
      component="nav"
      aria-label="Conversations"
      sx={{
        flex: 1,
        display: 'flex',
        flexDirection: 'column',
        minHeight: 0,
        bgcolor: 'background.paper',
      }}
    >
      <Box sx={{ p: 1, display: 'flex', flexDirection: 'column', gap: 0.25 }}>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            px: 1,
            mb: 0.5,
            height: 30,
            borderRadius: 2,
            border: '1px solid',
            borderColor: 'divider',
            bgcolor: 'background.default',
            '&:focus-within': { borderColor: 'text.disabled' },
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

        <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.25 }}>
          <Box
            component="button"
            type="button"
            disabled={isStarting}
            onClick={() => startIn()}
            sx={rowSx}
          >
            <Add sx={iconSx} />
            <Box component="span" sx={{ flex: 1 }}>
              New Conversation
            </Box>
          </Box>
          {projects.length > 0 && (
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
                slotProps={{
                  paper: {
                    sx: {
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
                      startIn({ projectId: project.id });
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

        <Box sx={{ position: 'relative' }}>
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
          {/* Over this row while a conversation is dragged: always in sight,
              and the list does not move. */}
          {dragged && !dragged.isPinned && (
            <Box sx={{ position: 'absolute', inset: 0 }}>
              <DropArea isActive onDrop={() => dropDragged({ isPinned: true })}>
                <Box
                  sx={{
                    ...rowSx,
                    boxSizing: 'border-box',
                    bgcolor: 'background.paper',
                    border: '1px dashed',
                    borderColor: 'text.disabled',
                  }}
                >
                  <PushPinOutlined sx={iconSx} />
                  <Box component="span">Drop here to pin</Box>
                </Box>
              </DropArea>
            </Box>
          )}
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

      {onOpenSettings && (
        <Box sx={{ p: 1, borderTop: '1px solid', borderColor: 'divider' }}>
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
      )}

      <DeleteDialog
        isOpen={Boolean(pendingDelete)}
        title="Delete this conversation?"
        text={`“${deleteTitleRef.current}” and all its messages are deleted. This cannot be undone.`}
        onCancel={() => setPendingDelete(null)}
        onDelete={() => {
          if (pendingDelete) deleteSession(pendingDelete.id);
          setPendingDelete(null);
        }}
      />
      <DeleteDialog
        isOpen={Boolean(pendingFolderDelete)}
        title="Delete this section?"
        text={`The section “${deleteFolderNameRef.current}” is deleted. Its conversations are kept and move to Recents.`}
        onCancel={() => setPendingFolderDelete(null)}
        onDelete={() => {
          if (pendingFolderDelete) deleteFolder(pendingFolderDelete.id);
          setPendingFolderDelete(null);
        }}
      />
    </Box>
  );
};

import React from 'react';
import { useQuery, useQueryClient } from 'react-query';
import { toast } from 'react-toastify';
import { QUERY_KEYS } from '../../config/constants';
import {
  useCreateChatFolder,
  useCreateChatSession,
  useDeleteChatFolder,
  useDeleteChatSession,
  useGetChatFolders,
  useGetChatSessions,
  useRenameChatFolder,
  useUpdateChatSession,
} from '../../controllers/chat.controller';
import {
  useGetProjects,
  useGetSelectedProject,
} from '../../controllers/projects.controller';
import { useRunningConversationIds } from '../../hooks/useAgentStream';
import { gitServices, projectsServices } from '../../services';
import { setSessionModel } from '../../services/sessionModels.store';
import { STUDIO_CHAT_SCOPE } from '../../../types/agentEvents';
import type { ChatFolder, ChatSession } from '../../../types/chat';
import {
  NEW_CONVERSATION_TITLE,
  isUntouchedSession,
  isWorkspaceGroupBy,
  repoLabelOfUrl,
  sortSessions,
  type SessionMove,
  type WorkspaceGroupBy,
  type WorkspaceProject,
} from './workspaceSessions';

const SELECTED_SESSION_KEY = 'aiWorkspace:selectedSession';
const GROUP_BY_KEY = 'aiWorkspace:groupBy';
const UNSEEN_KEY = 'aiWorkspace:unseenAnswers';

const readStoredNumber = (key: string): number | undefined => {
  try {
    const value = Number(JSON.parse(localStorage.getItem(key) || 'null'));
    return Number.isInteger(value) && value > 0 ? value : undefined;
  } catch {
    return undefined;
  }
};

const readStoredGroupBy = (): WorkspaceGroupBy => {
  try {
    const value = JSON.parse(localStorage.getItem(GROUP_BY_KEY) || 'null');
    return isWorkspaceGroupBy(value) ? value : 'project';
  } catch {
    return 'project';
  }
};

const readStoredIds = (key: string): number[] => {
  try {
    const value = JSON.parse(localStorage.getItem(key) || '[]');
    return Array.isArray(value) ? value.filter(Number.isInteger) : [];
  } catch {
    return [];
  }
};

const store = (key: string, value: unknown) => {
  try {
    if (value === undefined) localStorage.removeItem(key);
    else localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Still holds until the window is closed.
  }
};

/** The id of a project as the conversations keep it. */
const projectIdOf = (project?: { id: string | number } | null) => {
  if (!project) return undefined;
  const id = Number(project.id);
  return Number.isFinite(id) ? id : undefined;
};

const NO_FOLDERS: ChatFolder[] = [];

export interface AiWorkspace {
  /** Every conversation of the workspace, most recently used first. */
  sessions: ChatSession[];
  isLoading: boolean;
  /** The conversation that is shown. */
  selectedSession: ChatSession | undefined;
  selectSession: (sessionId: number) => void;
  /**
   * Starts a conversation in a project, in a folder, or (without either) in
   * Recents. One that was started there and not used yet is shown again
   * instead of starting another.
   */
  startConversation: (target?: {
    projectId?: number;
    folderId?: number;
  }) => void;
  isStarting: boolean;
  renameSession: (sessionId: number, title: string) => void;
  deleteSession: (sessionId: number) => void;
  /** Puts a conversation somewhere else in the list, or pins it. */
  moveSession: (sessionId: number, move: SessionMove) => void;
  /** Makes it a plain conversation: no section, no project of its own, in Recents. */
  makePlainSession: (sessionId: number) => void;
  /** The folders the user made, by name. */
  folders: ChatFolder[];
  createFolder: (name: string) => void;
  renameFolder: (folderId: number, name: string) => void;
  /** Deletes a folder; its conversations move to Recents. */
  deleteFolder: (folderId: number) => void;
  /** The conversations the assistant is working on right now. */
  runningIds: ReadonlyArray<number>;
  /** The conversations whose answer ended while another one was shown. */
  unseenIds: ReadonlyArray<number>;
  /** The projects, with their repository once that was looked up. */
  projects: WorkspaceProject[];
  groupBy: WorkspaceGroupBy;
  setGroupBy: (groupBy: WorkspaceGroupBy) => void;
  /**
   * The project the shown conversation works on: its own, or the one that
   * is selected in Studio when it has none (or its project is gone).
   */
  project: WorkspaceProject | undefined;
}

/**
 * The conversations of the AI workspace: which there are, which one is
 * shown, and starting, renaming and deleting them. `active` is false while
 * the workspace is not on screen; nothing is loaded or created then.
 * `isChatShown` is false while the workspace shows its settings or plugins
 * over the chat: the answer of the chosen conversation is not seen then.
 */
export const useAiWorkspace = (
  active: boolean,
  isChatShown: boolean = active,
): AiWorkspace => {
  const queryClient = useQueryClient();
  const { data: loadedSessions, isLoading: isLoadingSessions } =
    useGetChatSessions({ scope: STUDIO_CHAT_SCOPE }, { enabled: active });
  const sessions = React.useMemo(
    () => sortSessions(loadedSessions ?? []),
    [loadedSessions],
  );
  const { data: loadedProjects } = useGetProjects({ enabled: active });
  const { data: folders = NO_FOLDERS } = useGetChatFolders({
    enabled: active,
  });
  const { data: selectedProject } = useGetSelectedProject();
  const runningIds = useRunningConversationIds();

  const [selectedId, setSelectedId] = React.useState<number | undefined>(() =>
    readStoredNumber(SELECTED_SESSION_KEY),
  );
  const selectSession = React.useCallback((sessionId: number | undefined) => {
    setSelectedId(sessionId);
    store(SELECTED_SESSION_KEY, sessionId);
  }, []);

  // An answer that ended (well or not) is unseen until its conversation is
  // shown. Also kept track of while the IDE is on screen.
  const [unseenIds, setUnseenIds] = React.useState(() =>
    readStoredIds(UNSEEN_KEY),
  );
  const lastRunningIdsRef = React.useRef(runningIds);
  React.useEffect(() => {
    const ended = lastRunningIdsRef.current.filter(
      (id) => !runningIds.includes(id),
    );
    lastRunningIdsRef.current = runningIds;
    if (ended.length === 0) return;
    setUnseenIds((ids) => [...new Set([...ids, ...ended])]);
  }, [runningIds]);
  React.useEffect(() => {
    if (!active || !loadedSessions) return;
    // A deleted one is forgotten; the one that is shown is seen.
    setUnseenIds((ids) => {
      const left = ids.filter(
        (id) =>
          (id !== selectedId || !isChatShown) &&
          loadedSessions.some((session) => session.id === id),
      );
      return left.length === ids.length ? ids : left;
    });
  }, [active, isChatShown, loadedSessions, selectedId, unseenIds]);
  React.useEffect(() => store(UNSEEN_KEY, unseenIds), [unseenIds]);

  const [groupBy, setGroupByState] =
    React.useState<WorkspaceGroupBy>(readStoredGroupBy);
  const setGroupBy = React.useCallback((next: WorkspaceGroupBy) => {
    setGroupByState(next);
    store(GROUP_BY_KEY, next);
  }, []);

  // The repository of each project, for grouping by it. Looked up only
  // while that grouping is on: it asks git once per project folder.
  const projectPaths = React.useMemo(
    () => (loadedProjects ?? []).map((project) => project.path),
    [loadedProjects],
  );
  const { data: repoByPath } = useQuery(
    ['aiWorkspace', 'repos', projectPaths],
    async () => {
      const entries = await Promise.all(
        projectPaths.map(async (path) => {
          try {
            const remotes = await gitServices.getRemotes(path);
            const origin = remotes.find((remote) => remote.name === 'origin');
            return [
              path,
              repoLabelOfUrl(origin?.refs?.fetch || origin?.refs?.push),
            ] as const;
          } catch {
            // Not a git repository.
            return [path, undefined] as const;
          }
        }),
      );
      return Object.fromEntries(entries) as Record<string, string | undefined>;
    },
    {
      enabled: active && groupBy === 'repo' && projectPaths.length > 0,
      staleTime: 60_000,
    },
  );

  const projects = React.useMemo<WorkspaceProject[]>(
    () =>
      (loadedProjects ?? []).flatMap((project) => {
        const id = projectIdOf(project);
        return id === undefined
          ? []
          : [
              {
                id,
                name: project.name,
                path: project.path,
                repo: repoByPath?.[project.path],
              },
            ];
      }),
    [loadedProjects, repoByPath],
  );

  // The assistant can move a conversation to another project (it selected
  // or created one), and using a conversation changes when it was last
  // used: read the list again when either may have happened.
  const refreshSessions = React.useCallback(() => {
    queryClient.invalidateQueries([QUERY_KEYS.GET_CHAT_SESSIONS]);
  }, [queryClient]);
  React.useEffect(() => {
    if (!active) return undefined;
    return projectsServices.onProjectsChanged(refreshSessions);
  }, [active, refreshSessions]);
  const runningKey = runningIds.join(',');
  React.useEffect(() => {
    if (active) refreshSessions();
  }, [active, runningKey, refreshSessions]);

  const { mutate: createSession, isLoading: isStarting } = useCreateChatSession(
    {
      onSuccess: (session) => selectSession(session.id),
      onError: (error) => {
        toast.error(`Failed to start a conversation: ${error.message}`);
      },
    },
  );
  const { mutate: updateSession } = useUpdateChatSession({
    onError: (error, { updates }) => {
      const action = updates.title === undefined ? 'move' : 'rename';
      toast.error(`Failed to ${action} the conversation: ${error.message}`);
    },
  });
  const { mutate: removeSession } = useDeleteChatSession({
    onSuccess: (_, deletedId) => {
      // What was picked for it goes with it.
      setSessionModel(deletedId, undefined);
    },
    onError: (error) => {
      toast.error(`Failed to delete the conversation: ${error.message}`);
    },
  });

  const { mutate: addFolder } = useCreateChatFolder({
    onError: (error) => {
      toast.error(`Failed to create the section: ${error.message}`);
    },
  });
  const { mutate: updateFolder } = useRenameChatFolder({
    onError: (error) => {
      toast.error(`Failed to rename the section: ${error.message}`);
    },
  });
  const { mutate: deleteFolder } = useDeleteChatFolder({
    onError: (error) => {
      toast.error(`Failed to delete the section: ${error.message}`);
    },
  });

  const selectedProjectId = projectIdOf(selectedProject);

  const startConversation = React.useCallback(
    ({
      projectId,
      folderId,
    }: { projectId?: number; folderId?: number } = {}) => {
      if (isStarting) return;
      // It stays where it was started, also when the assistant gives it a
      // project later.
      const inRecents = projectId === undefined;
      const untouched = sessions.find(
        (session) =>
          isUntouchedSession(session) &&
          !runningIds.includes(session.id) &&
          (session.projectId ?? undefined) === projectId &&
          (session.folderId ?? undefined) === folderId &&
          // A draft without a project from before Recents existed is not
          // marked as in Recents, and is reused all the same.
          (session.inRecents === inRecents || projectId === undefined),
      );
      if (untouched) {
        selectSession(untouched.id);
        return;
      }
      createSession({
        title: NEW_CONVERSATION_TITLE,
        projectId,
        folderId,
        inRecents,
        scope: STUDIO_CHAT_SCOPE,
      });
    },
    [isStarting, sessions, runningIds, selectSession, createSession],
  );

  // A conversation is always shown: the one that was shown last, else the
  // one used last, else a first one.
  const isReady = active && !isLoadingSessions && loadedSessions !== undefined;
  const isFirstCreatedRef = React.useRef(false);
  React.useEffect(() => {
    if (!isReady || isStarting) return;
    if (sessions.some((session) => session.id === selectedId)) {
      // There is one to show: should the list ever be empty again (the last
      // conversation was deleted), a first one is started again.
      isFirstCreatedRef.current = false;
      return;
    }
    if (sessions.length > 0) {
      isFirstCreatedRef.current = false;
      selectSession(sessions[0].id);
      return;
    }
    // Once per empty list: a failed attempt is not repeated in a loop.
    if (isFirstCreatedRef.current) return;
    isFirstCreatedRef.current = true;
    createSession({
      title: NEW_CONVERSATION_TITLE,
      inRecents: true,
      scope: STUDIO_CHAT_SCOPE,
    });
  }, [isReady, isStarting, sessions, selectedId, selectSession, createSession]);

  const renameSession = React.useCallback(
    (sessionId: number, title: string) => {
      const next = title.trim();
      const session = sessions.find((item) => item.id === sessionId);
      if (!next || !session || session.title === next) return;
      updateSession({ sessionId, updates: { title: next } });
    },
    [sessions, updateSession],
  );

  const moveSession = React.useCallback(
    (sessionId: number, move: SessionMove) =>
      updateSession({ sessionId, updates: move }),
    [updateSession],
  );

  const makePlainSession = React.useCallback(
    (sessionId: number) =>
      updateSession({
        sessionId,
        updates: { folderId: null, projectId: null, inRecents: true },
      }),
    [updateSession],
  );

  const createFolder = React.useCallback(
    (name: string) => {
      const next = name.trim();
      if (next) addFolder(next);
    },
    [addFolder],
  );

  const renameFolder = React.useCallback(
    (folderId: number, name: string) => {
      const next = name.trim();
      const folder = folders.find((item) => item.id === folderId);
      if (!next || !folder || folder.name === next) return;
      updateFolder({ id: folderId, name: next });
    },
    [folders, updateFolder],
  );

  const deleteSession = React.useCallback(
    (sessionId: number) => {
      // A conversation the assistant is working on is not deleted.
      if (runningIds.includes(sessionId)) {
        toast.info(
          'The assistant is working on this conversation. Stop it first.',
        );
        return;
      }
      removeSession(sessionId);
    },
    [runningIds, removeSession],
  );

  const selectedSession = sessions.find((session) => session.id === selectedId);
  const project = React.useMemo(() => {
    const own =
      selectedSession?.projectId === null ||
      selectedSession?.projectId === undefined
        ? undefined
        : projects.find((item) => item.id === selectedSession.projectId);
    return own ?? projects.find((item) => item.id === selectedProjectId);
  }, [selectedSession, projects, selectedProjectId]);

  return {
    sessions,
    isLoading: isLoadingSessions,
    selectedSession,
    selectSession,
    startConversation,
    isStarting,
    renameSession,
    deleteSession,
    moveSession,
    makePlainSession,
    folders,
    createFolder,
    renameFolder,
    deleteFolder,
    runningIds,
    unseenIds,
    projects,
    groupBy,
    setGroupBy,
    project,
  };
};

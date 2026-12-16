/**
 * What the sidebar of the AI workspace does with its conversations, apart
 * from showing them: reading their times, grouping, searching.
 */
import type { ChatSession } from '../../../types/chat';

/** How the conversations are grouped in the sidebar. */
export type WorkspaceGroupBy = 'project' | 'repo' | 'none';

export const WORKSPACE_GROUP_BY: ReadonlyArray<{
  value: WorkspaceGroupBy;
  label: string;
}> = [
  { value: 'project', label: 'Project' },
  { value: 'repo', label: 'Repo' },
  { value: 'none', label: 'None' },
];

export const isWorkspaceGroupBy = (value: unknown): value is WorkspaceGroupBy =>
  WORKSPACE_GROUP_BY.some((option) => option.value === value);

/** A project a conversation can belong to. */
export interface WorkspaceProject {
  id: number;
  name: string;
  path: string;
  /** `owner/repo` of its origin remote, once known and when it has one. */
  repo?: string;
}

export interface SessionGroup {
  key: string;
  kind: 'project' | 'repo';
  label: string;
  /** The project a new conversation of the group starts in. */
  projectId: number;
  sessions: ChatSession[];
}

export interface GroupedSessions {
  groups: SessionGroup[];
  /** The conversations that belong to no group. */
  ungrouped: ChatSession[];
}

/** How many conversations a group shows before "Show more". */
export const GROUP_FIRST_COUNT = 5;
/** How many conversations the ungrouped list shows before "Show more". */
export const UNGROUPED_FIRST_COUNT = 10;
/** How many more each "Show more" adds. */
export const SHOW_MORE_STEP = 10;

/** The title a conversation has until its first message names it. */
export const NEW_CONVERSATION_TITLE = 'New Chat';

const SQLITE_TIMESTAMP = /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}:\d{2}(\.\d+)?$/u;

/**
 * A time of a conversation in milliseconds. The database writes two forms:
 * `YYYY-MM-DD HH:MM:SS` (its own clock, which is UTC) for a new row, and an
 * ISO string once the conversation was used.
 */
export const parseSessionTime = (
  value: string | null | undefined,
): number | undefined => {
  if (!value) return undefined;
  const text = value.trim();
  const time = Date.parse(
    SQLITE_TIMESTAMP.test(text) ? `${text.replace(' ', 'T')}Z` : text,
  );
  return Number.isNaN(time) ? undefined : time;
};

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** `now`, `5m`, `3h`, `8d`, `7mo`, `2y`: how long ago, in the shortest form. */
export const formatRelativeTime = (time: number, now: number): string => {
  const elapsed = Math.max(0, now - time);
  if (elapsed < MINUTE) return 'now';
  if (elapsed < HOUR) return `${Math.floor(elapsed / MINUTE)}m`;
  if (elapsed < DAY) return `${Math.floor(elapsed / HOUR)}h`;
  const days = Math.floor(elapsed / DAY);
  if (days < 30) return `${days}d`;
  if (days < 365) return `${Math.floor(days / 30)}mo`;
  return `${Math.floor(days / 365)}y`;
};

/** When the conversation was last used. */
export const sessionTime = (session: ChatSession): number | undefined =>
  parseSessionTime(session.updatedAt) ?? parseSessionTime(session.createdAt);

/**
 * `owner/repo` of a remote URL (`https://host/owner/repo.git`,
 * `git@host:owner/repo.git`, `ssh://git@host/owner/repo`); the whole path
 * for a deeper one (`group/sub/repo`). Undefined when it names no path.
 */
export const repoLabelOfUrl = (
  url: string | null | undefined,
): string | undefined => {
  if (!url) return undefined;
  const text = url.trim();
  if (!text) return undefined;

  let path: string | undefined;
  if (/^[a-z][a-z0-9+.-]*:\/\//iu.test(text)) {
    [, path] = /^[^:]+:\/\/(?:[^/@]*@)?[^/]+\/(.+)$/u.exec(text) ?? [];
  } else {
    // The short ssh form: `git@host:owner/repo.git`. A host of one letter
    // is a drive (`C:\repos\shop`): a folder, not a repository on a server.
    [, path] = /^(?:[^@/\\]+@)?[^:/\\]{2,}:(.+)$/u.exec(text) ?? [];
  }
  if (!path) return undefined;

  const label = path
    .replace(/[?#].*$/u, '')
    .replace(/\/+$/u, '')
    .replace(/\.git$/iu, '')
    .replace(/^\/+/u, '');
  return label || undefined;
};

/** The conversations whose title has the text that was typed. */
export const filterSessions = (
  sessions: ReadonlyArray<ChatSession>,
  query: string,
): ChatSession[] => {
  const needle = query.trim().toLowerCase();
  if (!needle) return [...sessions];
  return sessions.filter((session) =>
    session.title.toLowerCase().includes(needle),
  );
};

/** Most recently used first; a conversation without a time goes last. */
export const sortSessions = (
  sessions: ReadonlyArray<ChatSession>,
): ChatSession[] =>
  [...sessions].sort(
    (a, b) => (sessionTime(b) ?? 0) - (sessionTime(a) ?? 0) || b.id - a.id,
  );

/**
 * True for a conversation nothing was done with since it was started: a
 * new one is not needed while it is there.
 */
export const isUntouchedSession = (session: ChatSession): boolean =>
  Boolean(session.createdAt) && session.createdAt === session.updatedAt;

/**
 * Splits the conversations into groups. By project: one group per project
 * that has conversations. By repo: one group per `owner/repo`, so projects
 * that are clones of the same repository share one. A conversation without
 * a project, of a project that is gone, or (by repo) of a project without
 * an origin remote belongs to no group. Groups and the conversations in
 * them are ordered by when they were last used.
 */
export const groupSessions = (
  sessions: ReadonlyArray<ChatSession>,
  projects: ReadonlyArray<WorkspaceProject>,
  groupBy: WorkspaceGroupBy,
): GroupedSessions => {
  const sorted = sortSessions(sessions);
  if (groupBy === 'none') return { groups: [], ungrouped: sorted };

  const projectsById = new Map(
    projects.map((project) => [project.id, project]),
  );
  const groupsByKey = new Map<string, SessionGroup>();
  const ungrouped: ChatSession[] = [];

  sorted.forEach((session) => {
    const project =
      session.projectId === null || session.projectId === undefined
        ? undefined
        : projectsById.get(session.projectId);
    const label = groupBy === 'project' ? project?.name : project?.repo;
    if (!project || !label) {
      ungrouped.push(session);
      return;
    }
    const key =
      groupBy === 'project' ? `project:${project.id}` : `repo:${label}`;
    const group = groupsByKey.get(key);
    if (group) {
      group.sessions.push(session);
      return;
    }
    groupsByKey.set(key, {
      key,
      kind: groupBy,
      label,
      projectId: project.id,
      sessions: [session],
    });
  });

  // A Map keeps the order of first insertion: the group of the most
  // recently used conversation comes first.
  return { groups: [...groupsByKey.values()], ungrouped };
};

import {
  filterSessions,
  formatRelativeTime,
  groupSessions,
  isUntouchedSession,
  isWorkspaceGroupBy,
  parseSessionTime,
  repoLabelOfUrl,
  sessionTime,
  sortSessions,
  type WorkspaceProject,
} from '../../../../src/renderer/components/aiWorkspace/workspaceSessions';
import type { ChatSession } from '../../../../src/types/chat';

const session = (
  id: number,
  title: string,
  updatedAt: string,
  projectId: number | null = null,
  createdAt = '2026-01-01 00:00:00',
): ChatSession =>
  ({
    id,
    title,
    projectId,
    scope: 'studio',
    connectionId: null,
    notebookId: null,
    pageId: null,
    providerId: null,
    createdAt,
    updatedAt,
  }) as ChatSession;

const projects: WorkspaceProject[] = [
  { id: 1, name: 'shop', path: '/projects/shop', repo: 'acme/shop' },
  { id: 2, name: 'shop-copy', path: '/projects/shop-copy', repo: 'acme/shop' },
  { id: 3, name: 'scratch', path: '/projects/scratch' },
];

describe('parseSessionTime', () => {
  it('reads the time of a new row as UTC', () => {
    expect(parseSessionTime('2026-03-04 05:06:07')).toBe(
      Date.UTC(2026, 2, 4, 5, 6, 7),
    );
  });

  it('reads the ISO time of a conversation that was used', () => {
    expect(parseSessionTime('2026-03-04T05:06:07.000Z')).toBe(
      Date.UTC(2026, 2, 4, 5, 6, 7),
    );
  });

  it('has no time for nothing or for what is not a time', () => {
    expect(parseSessionTime(null)).toBeUndefined();
    expect(parseSessionTime(undefined)).toBeUndefined();
    expect(parseSessionTime('')).toBeUndefined();
    expect(parseSessionTime('yesterday')).toBeUndefined();
  });

  it('takes when a conversation was last used, else when it was started', () => {
    expect(sessionTime(session(1, 'a', '2026-03-04T00:00:00.000Z', null))).toBe(
      Date.UTC(2026, 2, 4),
    );
    expect(
      sessionTime({
        ...session(1, 'a', '', null, '2026-01-02 00:00:00'),
        updatedAt: null,
      } as ChatSession),
    ).toBe(Date.UTC(2026, 0, 2));
  });
});

describe('formatRelativeTime', () => {
  const now = Date.UTC(2026, 5, 15, 12, 0, 0);
  const ago = (ms: number) => formatRelativeTime(now - ms, now);
  const MINUTE = 60_000;
  const HOUR = 60 * MINUTE;
  const DAY = 24 * HOUR;

  it('is the shortest way to say how long ago', () => {
    expect(ago(0)).toBe('now');
    expect(ago(59_000)).toBe('now');
    expect(ago(5 * MINUTE)).toBe('5m');
    expect(ago(59 * MINUTE)).toBe('59m');
    expect(ago(3 * HOUR)).toBe('3h');
    expect(ago(23 * HOUR)).toBe('23h');
    expect(ago(8 * DAY)).toBe('8d');
    expect(ago(29 * DAY)).toBe('29d');
    expect(ago(30 * DAY)).toBe('1mo');
    expect(ago(7 * 30 * DAY)).toBe('7mo');
    expect(ago(364 * DAY)).toBe('12mo');
    expect(ago(2 * 365 * DAY)).toBe('2y');
  });

  it('reads "now" for a time ahead of this clock', () => {
    expect(formatRelativeTime(now + HOUR, now)).toBe('now');
  });
});

describe('repoLabelOfUrl', () => {
  it('is owner/repo of the usual forms of a remote', () => {
    expect(repoLabelOfUrl('https://github.com/acme/shop.git')).toBe(
      'acme/shop',
    );
    expect(repoLabelOfUrl('https://github.com/acme/shop')).toBe('acme/shop');
    expect(repoLabelOfUrl('https://github.com/acme/shop/')).toBe('acme/shop');
    expect(repoLabelOfUrl('git@github.com:acme/shop.git')).toBe('acme/shop');
    expect(repoLabelOfUrl('ssh://git@github.com/acme/shop.git')).toBe(
      'acme/shop',
    );
    expect(repoLabelOfUrl('ssh://git@example.com:2222/acme/shop.git')).toBe(
      'acme/shop',
    );
  });

  it('leaves out a name and password in the URL', () => {
    expect(repoLabelOfUrl('https://user:secret@github.com/acme/shop.git')).toBe(
      'acme/shop',
    );
  });

  it('keeps the whole path of a deeper one', () => {
    expect(repoLabelOfUrl('https://gitlab.com/group/sub/shop.git')).toBe(
      'group/sub/shop',
    );
  });

  it('has no label for what names no repository', () => {
    expect(repoLabelOfUrl(undefined)).toBeUndefined();
    expect(repoLabelOfUrl(null)).toBeUndefined();
    expect(repoLabelOfUrl('  ')).toBeUndefined();
    expect(repoLabelOfUrl('https://github.com/')).toBeUndefined();
    expect(repoLabelOfUrl('https://github.com')).toBeUndefined();
    expect(repoLabelOfUrl('/local/folder')).toBeUndefined();
    expect(repoLabelOfUrl('C:\\repos\\shop')).toBeUndefined();
    expect(repoLabelOfUrl('C:/repos/shop.git')).toBeUndefined();
  });
});

describe('filterSessions and sortSessions', () => {
  const list = [
    session(1, 'Sales by region', '2026-03-01T00:00:00.000Z'),
    session(2, 'Fix the orders model', '2026-03-03T00:00:00.000Z'),
    session(3, 'New Chat', '2026-03-02 00:00:00'),
  ];

  it('finds a conversation by a part of its name, whatever the case', () => {
    expect(filterSessions(list, 'ORDERS').map((item) => item.id)).toEqual([2]);
    expect(filterSessions(list, '  s  ').map((item) => item.id)).toEqual([
      1, 2,
    ]);
    expect(filterSessions(list, 'nothing')).toEqual([]);
  });

  it('keeps every conversation when nothing was typed', () => {
    expect(filterSessions(list, '   ')).toEqual(list);
  });

  it('orders by when they were last used, across both forms of time', () => {
    expect(sortSessions(list).map((item) => item.id)).toEqual([2, 3, 1]);
  });

  it('orders by id when the time is the same, the newer one first', () => {
    const same = '2026-03-01T00:00:00.000Z';
    expect(
      sortSessions([session(4, 'a', same), session(9, 'b', same)]).map(
        (item) => item.id,
      ),
    ).toEqual([9, 4]);
  });
});

describe('isUntouchedSession', () => {
  it('is true until something was done with the conversation', () => {
    expect(
      isUntouchedSession(session(1, 'New Chat', '2026-01-01 00:00:00', null)),
    ).toBe(true);
    expect(
      isUntouchedSession(session(1, 'Sales', '2026-01-01T00:05:00.000Z', null)),
    ).toBe(false);
  });

  it('goes by the saved messages when the list says whether there are any', () => {
    // A message that did not change when it was last used
    expect(
      isUntouchedSession({
        ...session(1, 'Sales', '2026-01-01 00:00:00', null),
        hasMessages: true,
      }),
    ).toBe(false);
    // Renamed or moved, but nothing was asked yet
    expect(
      isUntouchedSession({
        ...session(1, 'Draft', '2026-01-01T00:05:00.000Z', null),
        hasMessages: false,
      }),
    ).toBe(true);
  });
});

describe('groupSessions', () => {
  const list = [
    session(1, 'In shop, old', '2026-03-01T00:00:00.000Z', 1),
    session(2, 'In the copy', '2026-03-05T00:00:00.000Z', 2),
    session(3, 'In scratch', '2026-03-04T00:00:00.000Z', 3),
    session(4, 'No project', '2026-03-06T00:00:00.000Z', null),
    session(5, 'Project is gone', '2026-03-02T00:00:00.000Z', 99),
    session(6, 'In shop, new', '2026-03-03T00:00:00.000Z', 1),
  ];
  const ids = (sessions: ChatSession[]) => sessions.map((item) => item.id);

  it('by project: one group per project, the one used last first', () => {
    const { groups, ungrouped } = groupSessions(list, projects, 'project');

    expect(
      groups.map((group) => [group.label, group.kind, ids(group.sessions)]),
    ).toEqual([
      ['shop-copy', 'project', [2]],
      ['scratch', 'project', [3]],
      ['shop', 'project', [6, 1]],
    ]);
    expect(groups.map((group) => group.projectId)).toEqual([2, 3, 1]);
    // Without a project, or with one that is gone
    expect(ids(ungrouped)).toEqual([4, 5]);
  });

  it('by repo: clones of one repository share a group, a project without a remote has none', () => {
    const { groups, ungrouped } = groupSessions(list, projects, 'repo');

    expect(
      groups.map((group) => [group.label, group.kind, ids(group.sessions)]),
    ).toEqual([['acme/shop', 'repo', [2, 6, 1]]]);
    // A new conversation of the group starts in the project used last
    expect(groups[0].projectId).toBe(2);
    expect(ids(ungrouped)).toEqual([4, 3, 5]);
  });

  it('by nothing: one list, the one used last first', () => {
    const { groups, ungrouped } = groupSessions(list, projects, 'none');

    expect(groups).toEqual([]);
    expect(ids(ungrouped)).toEqual([4, 2, 3, 6, 5, 1]);
  });
});

describe('isWorkspaceGroupBy', () => {
  it('knows the three ways to group', () => {
    expect(isWorkspaceGroupBy('project')).toBe(true);
    expect(isWorkspaceGroupBy('repo')).toBe(true);
    expect(isWorkspaceGroupBy('none')).toBe(true);
    expect(isWorkspaceGroupBy('date')).toBe(false);
    expect(isWorkspaceGroupBy(undefined)).toBe(false);
  });
});

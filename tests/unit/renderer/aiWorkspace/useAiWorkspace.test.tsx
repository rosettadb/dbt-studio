import React from 'react';
import { act, renderHook, waitFor } from '@testing-library/react';
import { QueryClient, QueryClientProvider, setLogger } from 'react-query';
import { toast } from 'react-toastify';
import { useAiWorkspace } from '../../../../src/renderer/components/aiWorkspace/useAiWorkspace';
import type { ChatSession } from '../../../../src/types/chat';

// The conversations of the AI workspace: which there are, which one is
// shown, and starting, renaming and deleting them.

jest.mock('react-toastify', () => ({
  toast: { info: jest.fn(), error: jest.fn(), success: jest.fn() },
}));

// ── The conversations as the main process keeps them ───────────────────
let mockDb: ChatSession[] = [];
let mockNextId = 100;
let mockCreateError: Error | undefined;
const mockChatService = {
  getSessions: jest.fn(async (filter: { scope?: string }) =>
    mockDb
      .filter((item) => item.scope === filter.scope)
      .map((item) => ({ ...item })),
  ),
  createSession: jest.fn(
    async (title: string, projectId?: number, scope?: string) => {
      if (mockCreateError) throw mockCreateError;
      mockNextId += 1;
      const created = {
        id: mockNextId,
        title,
        projectId: projectId ?? null,
        scope,
        createdAt: '2026-12-10 09:00:00',
        updatedAt: '2026-12-10 09:00:00',
      } as ChatSession;
      mockDb.push(created);
      return { ...created };
    },
  ),
  updateSession: jest.fn(
    async (sessionId: number, updates: Partial<ChatSession>) => {
      mockDb = mockDb.map((item) =>
        item.id === sessionId
          ? { ...item, ...updates, updatedAt: '2026-12-11T08:00:00.000Z' }
          : item,
      );
    },
  ),
  deleteSession: jest.fn(async (sessionId: number) => {
    mockDb = mockDb.filter((item) => item.id !== sessionId);
  }),
};
jest.mock('../../../../src/renderer/services/chat.service', () => ({
  chatService: {
    getSessions: (filter: { scope?: string }) =>
      mockChatService.getSessions(filter),
    createSession: (title: string, projectId?: number, scope?: string) =>
      mockChatService.createSession(title, projectId, scope),
    updateSession: (sessionId: number, updates: Partial<ChatSession>) =>
      mockChatService.updateSession(sessionId, updates),
    deleteSession: (sessionId: number) =>
      mockChatService.deleteSession(sessionId),
  },
}));

// ── The projects of Studio ─────────────────────────────────────────────
interface MockProject {
  id: string;
  name: string;
  path: string;
}
const shop: MockProject = { id: '1', name: 'Shop', path: '/projects/shop' };
const lake: MockProject = { id: '2', name: 'Lake', path: '/projects/lake' };
let mockProjects: MockProject[] | undefined = [shop, lake];
let mockSelectedProject: MockProject | undefined = shop;
let mockIsLoadingSelectedProject = false;
const mockProjectsOptions = jest.fn();
jest.mock('../../../../src/renderer/controllers/projects.controller', () => ({
  useGetProjects: (options: { enabled?: boolean }) => {
    mockProjectsOptions(options);
    return { data: options?.enabled === false ? undefined : mockProjects };
  },
  useGetSelectedProject: () => ({
    data: mockSelectedProject,
    isLoading: mockIsLoadingSelectedProject,
  }),
}));

let mockRunningIds: number[] = [];
jest.mock('../../../../src/renderer/hooks/useAgentStream', () => ({
  useRunningConversationIds: () => mockRunningIds,
}));

let mockProjectsChanged: (() => void) | undefined;
const mockStopListening = jest.fn();
const mockGetRemotes = jest.fn();
jest.mock('../../../../src/renderer/services', () => ({
  projectsServices: {
    onProjectsChanged: (handler: () => void) => {
      mockProjectsChanged = handler;
      return mockStopListening;
    },
  },
  gitServices: {
    getRemotes: (path: string) => mockGetRemotes(path),
  },
}));

const mockSetSessionModel = jest.fn();
jest.mock('../../../../src/renderer/services/sessionModels.store', () => ({
  setSessionModel: (...args: unknown[]) => mockSetSessionModel(...args),
}));

// The failures some tests ask for are not printed by react-query.
setLogger({ log: () => undefined, warn: () => undefined, error: () => undefined });

const SELECTED_KEY = 'aiWorkspace:selectedSession';
const GROUP_BY_KEY = 'aiWorkspace:groupBy';

const conversation = (
  id: number,
  title: string,
  projectId: number | null,
  usedOnDay: number,
  scope = 'studio',
): ChatSession =>
  ({
    id,
    title,
    projectId,
    scope,
    createdAt: '2026-12-01 08:00:00',
    updatedAt: `2026-12-0${usedOnDay}T10:00:00.000Z`,
  }) as ChatSession;

/** A conversation nothing was done with since it was started. */
const untouched = (
  id: number,
  projectId: number | null,
  usedOnDay: number,
): ChatSession =>
  ({
    id,
    title: 'New Chat',
    projectId,
    scope: 'studio',
    createdAt: `2026-12-0${usedOnDay} 08:00:00`,
    updatedAt: `2026-12-0${usedOnDay} 08:00:00`,
  }) as ChatSession;

const renderWorkspace = (active = true) => {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  const wrapper: React.FC<{ children: React.ReactNode }> = ({ children }) => (
    <QueryClientProvider client={queryClient}>{children}</QueryClientProvider>
  );
  const view = renderHook(
    ({ isActive }: { isActive: boolean }) => useAiWorkspace(isActive),
    { wrapper, initialProps: { isActive: active } },
  );
  return { ...view, queryClient };
};

const ids = (sessions: ChatSession[]) => sessions.map((item) => item.id);

beforeEach(() => {
  jest.clearAllMocks();
  localStorage.clear();
  mockDb = [
    conversation(1, 'Orders by month', 1, 3),
    conversation(2, 'Churn model', 1, 5),
    conversation(3, 'Ingest the lake', 2, 4),
    // Of a screen of the IDE: not a conversation of the workspace
    conversation(9, 'A query', 1, 9, 'sql'),
  ];
  mockNextId = 100;
  mockCreateError = undefined;
  mockProjects = [shop, lake];
  mockSelectedProject = shop;
  mockIsLoadingSelectedProject = false;
  mockRunningIds = [];
  mockProjectsChanged = undefined;
  mockGetRemotes.mockResolvedValue([]);
});

describe('the conversations of the AI workspace', () => {
  it('loads nothing and starts nothing while the workspace is not shown', async () => {
    mockDb = [];
    const { result } = renderWorkspace(false);
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    });

    expect(mockChatService.getSessions).not.toHaveBeenCalled();
    expect(mockChatService.createSession).not.toHaveBeenCalled();
    expect(mockProjectsOptions).toHaveBeenLastCalledWith({ enabled: false });
    expect(mockProjectsChanged).toBeUndefined();
    expect(result.current.sessions).toEqual([]);
    expect(result.current.selectedSession).toBeUndefined();
  });

  it('has the conversations of the workspace only, the one used last first', async () => {
    const { result } = renderWorkspace();

    await waitFor(() => expect(result.current.sessions).toHaveLength(3));

    expect(mockChatService.getSessions).toHaveBeenCalledWith({
      scope: 'studio',
    });
    expect(ids(result.current.sessions)).toEqual([2, 3, 1]);
    expect(mockChatService.createSession).not.toHaveBeenCalled();
  });

  it('shows the conversation that was shown last', async () => {
    localStorage.setItem(SELECTED_KEY, '1');
    const { result } = renderWorkspace();

    await waitFor(() => expect(result.current.selectedSession?.id).toBe(1));
    expect(result.current.selectedSession?.title).toBe('Orders by month');
  });

  it('shows the one used last when none was shown before, or that one is gone', async () => {
    const first = renderWorkspace();
    await waitFor(() =>
      expect(first.result.current.selectedSession?.id).toBe(2),
    );
    expect(localStorage.getItem(SELECTED_KEY)).toBe('2');
    first.unmount();

    localStorage.setItem(SELECTED_KEY, '77');
    const second = renderWorkspace();
    await waitFor(() =>
      expect(second.result.current.selectedSession?.id).toBe(2),
    );
  });

  it('shows the conversation that is picked, and remembers it', async () => {
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.selectedSession?.id).toBe(2));

    act(() => result.current.selectSession(3));

    expect(result.current.selectedSession?.id).toBe(3);
    expect(localStorage.getItem(SELECTED_KEY)).toBe('3');
  });

  it('starts a first conversation, in the project selected in Studio, when there is none', async () => {
    mockDb = [];
    mockSelectedProject = lake;
    const { result } = renderWorkspace();

    await waitFor(() => expect(result.current.selectedSession).toBeDefined());

    expect(mockChatService.createSession).toHaveBeenCalledTimes(1);
    // 'New Chat': the name the first message replaces
    expect(mockChatService.createSession).toHaveBeenCalledWith(
      'New Chat',
      2,
      'studio',
    );
    expect(result.current.selectedSession).toMatchObject({
      title: 'New Chat',
      projectId: 2,
    });
    expect(result.current.sessions).toHaveLength(1);
  });

  it('waits for the selected project before starting the first conversation', async () => {
    mockDb = [];
    mockIsLoadingSelectedProject = true;
    mockSelectedProject = undefined;
    const { result, rerender } = renderWorkspace();
    await waitFor(() => expect(mockChatService.getSessions).toHaveBeenCalled());
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 20);
      });
    });
    expect(mockChatService.createSession).not.toHaveBeenCalled();

    mockIsLoadingSelectedProject = false;
    mockSelectedProject = shop;
    rerender({ isActive: true });

    await waitFor(() => expect(result.current.selectedSession).toBeDefined());
    expect(mockChatService.createSession).toHaveBeenCalledWith(
      'New Chat',
      1,
      'studio',
    );
  });

  it('starts the first conversation without a project when Studio has none selected', async () => {
    mockDb = [];
    mockSelectedProject = undefined;
    const { result } = renderWorkspace();

    await waitFor(() => expect(result.current.selectedSession).toBeDefined());

    expect(mockChatService.createSession).toHaveBeenCalledWith(
      'New Chat',
      undefined,
      'studio',
    );
    expect(result.current.project).toBeUndefined();
  });

  it('says so when the first conversation cannot be started, and does not try in a loop', async () => {
    mockDb = [];
    mockCreateError = new Error('disk full');
    const { result } = renderWorkspace();

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Failed to start a conversation: disk full',
      ),
    );
    await act(async () => {
      await new Promise((resolve) => {
        setTimeout(resolve, 30);
      });
    });

    expect(mockChatService.createSession).toHaveBeenCalledTimes(1);
    expect(result.current.selectedSession).toBeUndefined();

    // Asking for one by hand still works once it can be started
    mockCreateError = undefined;
    act(() => result.current.startConversation());
    await waitFor(() => expect(result.current.selectedSession).toBeDefined());
  });
});

describe('starting a conversation', () => {
  it('starts one in the project selected in Studio and shows it', async () => {
    mockSelectedProject = lake;
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.selectedSession?.id).toBe(2));

    act(() => result.current.startConversation());

    await waitFor(() => expect(result.current.selectedSession?.id).toBe(101));
    expect(mockChatService.createSession).toHaveBeenCalledWith(
      'New Chat',
      2,
      'studio',
    );
    expect(result.current.sessions).toHaveLength(4);
    expect(localStorage.getItem(SELECTED_KEY)).toBe('101');
    expect(result.current.project).toMatchObject({ id: 2, name: 'Lake' });
  });

  it('starts one in the project that is asked for', async () => {
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.selectedSession?.id).toBe(2));

    act(() => result.current.startConversation(2));

    await waitFor(() => expect(result.current.selectedSession?.id).toBe(101));
    expect(mockChatService.createSession).toHaveBeenCalledWith(
      'New Chat',
      2,
      'studio',
    );
  });

  it('starts a global one, of no project, for null, even with a project selected', async () => {
    mockSelectedProject = lake;
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.selectedSession?.id).toBe(2));

    act(() => result.current.startConversation(null));

    await waitFor(() => expect(result.current.selectedSession?.id).toBe(101));
    expect(mockChatService.createSession).toHaveBeenCalledWith(
      'New Chat',
      undefined,
      'studio',
    );
  });

  it('shows a conversation of that project nothing was done with yet, and starts no other', async () => {
    mockDb.push(untouched(4, 1, 2), untouched(5, 2, 2));
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.selectedSession?.id).toBe(2));

    act(() => result.current.startConversation());
    expect(result.current.selectedSession?.id).toBe(4);

    act(() => result.current.startConversation(2));
    expect(result.current.selectedSession?.id).toBe(5);

    expect(mockChatService.createSession).not.toHaveBeenCalled();
  });

  it('starts another when the only one nothing was done with is of another project', async () => {
    mockDb.push(untouched(5, 2, 2));
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.selectedSession?.id).toBe(2));

    act(() => result.current.startConversation(1));

    await waitFor(() => expect(result.current.selectedSession?.id).toBe(101));
    expect(mockChatService.createSession).toHaveBeenCalledWith(
      'New Chat',
      1,
      'studio',
    );
  });
});

describe('renaming a conversation', () => {
  it('saves the new name, without the spaces around it', async () => {
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(3));

    act(() => result.current.renameSession(1, '  Orders per month  '));

    await waitFor(() =>
      expect(
        result.current.sessions.find((item) => item.id === 1)?.title,
      ).toBe('Orders per month'),
    );
    expect(mockChatService.updateSession).toHaveBeenCalledWith(1, {
      title: 'Orders per month',
    });
  });

  it('changes nothing for an empty name, the same name, or a conversation that is not there', async () => {
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(3));

    act(() => {
      result.current.renameSession(1, '   ');
      result.current.renameSession(1, 'Orders by month');
      result.current.renameSession(77, 'Somebody else');
    });

    expect(mockChatService.updateSession).not.toHaveBeenCalled();
  });

  it('says so when the name cannot be saved', async () => {
    mockChatService.updateSession.mockRejectedValueOnce(new Error('locked'));
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(3));

    act(() => result.current.renameSession(1, 'Another name'));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Failed to rename the conversation: locked',
      ),
    );
  });
});

describe('deleting a conversation', () => {
  it('deletes it, with the model that was picked for it', async () => {
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.selectedSession?.id).toBe(2));

    act(() => result.current.deleteSession(1));

    await waitFor(() => expect(ids(result.current.sessions)).toEqual([2, 3]));
    expect(mockChatService.deleteSession).toHaveBeenCalledWith(1);
    expect(mockSetSessionModel).toHaveBeenCalledWith(1, undefined);
    // The one that is shown stays
    expect(result.current.selectedSession?.id).toBe(2);
  });

  it('shows the one used last after the shown one was deleted', async () => {
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.selectedSession?.id).toBe(2));

    act(() => result.current.deleteSession(2));

    await waitFor(() => expect(result.current.selectedSession?.id).toBe(3));
    expect(localStorage.getItem(SELECTED_KEY)).toBe('3');
    expect(mockChatService.createSession).not.toHaveBeenCalled();
  });

  it('starts a new one each time the last one was deleted', async () => {
    mockDb = [conversation(1, 'The only one', 1, 3)];
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.selectedSession?.id).toBe(1));

    act(() => result.current.deleteSession(1));
    await waitFor(() => expect(result.current.selectedSession?.id).toBe(101));
    expect(ids(result.current.sessions)).toEqual([101]);

    // And again: a conversation is always shown
    act(() => result.current.deleteSession(101));
    await waitFor(() => expect(result.current.selectedSession?.id).toBe(102));
    expect(mockChatService.createSession).toHaveBeenCalledTimes(2);
  });

  it('does not delete a conversation the assistant is working on', async () => {
    mockRunningIds = [3];
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(3));
    expect(result.current.runningIds).toEqual([3]);

    act(() => result.current.deleteSession(3));

    expect(mockChatService.deleteSession).not.toHaveBeenCalled();
    expect(toast.info).toHaveBeenCalledWith(
      'The assistant is working on this conversation. Stop it first.',
    );
  });

  it('says so when it cannot be deleted, and keeps its model', async () => {
    mockChatService.deleteSession.mockRejectedValueOnce(new Error('locked'));
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(3));

    act(() => result.current.deleteSession(1));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        'Failed to delete the conversation: locked',
      ),
    );
    expect(mockSetSessionModel).not.toHaveBeenCalled();
    expect(result.current.sessions).toHaveLength(3);
  });
});

describe('the project of the conversation that is shown', () => {
  it('is its own project, whatever is selected in Studio', async () => {
    localStorage.setItem(SELECTED_KEY, '3');
    const { result } = renderWorkspace();

    await waitFor(() => expect(result.current.selectedSession?.id).toBe(3));

    expect(result.current.project).toEqual({
      id: 2,
      name: 'Lake',
      path: '/projects/lake',
      repo: undefined,
    });
  });

  it('is the project selected in Studio for a conversation without one, or whose project is gone', async () => {
    mockDb = [
      conversation(1, 'No project', null, 3),
      conversation(2, 'Of a deleted project', 42, 5),
    ];
    mockSelectedProject = lake;
    const { result } = renderWorkspace();

    await waitFor(() => expect(result.current.selectedSession?.id).toBe(2));
    expect(result.current.project).toMatchObject({ id: 2, name: 'Lake' });

    act(() => result.current.selectSession(1));
    expect(result.current.project).toMatchObject({ id: 2, name: 'Lake' });
  });

  it('lists the projects with their ids as the conversations keep them', async () => {
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(3));

    expect(result.current.projects).toEqual([
      { id: 1, name: 'Shop', path: '/projects/shop', repo: undefined },
      { id: 2, name: 'Lake', path: '/projects/lake', repo: undefined },
    ]);
  });
});

describe('grouping', () => {
  it('is by project until another is picked, and is remembered', async () => {
    const first = renderWorkspace();
    expect(first.result.current.groupBy).toBe('project');

    act(() => first.result.current.setGroupBy('none'));
    expect(first.result.current.groupBy).toBe('none');
    expect(localStorage.getItem(GROUP_BY_KEY)).toBe('"none"');
    first.unmount();

    expect(renderWorkspace().result.current.groupBy).toBe('none');
  });

  it('is by project when what was remembered is not a grouping', () => {
    localStorage.setItem(GROUP_BY_KEY, '"colour"');
    expect(renderWorkspace().result.current.groupBy).toBe('project');

    localStorage.setItem(GROUP_BY_KEY, 'not json');
    expect(renderWorkspace().result.current.groupBy).toBe('project');
  });

  it('asks git for the repository of each project only when grouping by repo', async () => {
    mockGetRemotes.mockImplementation(async (path: string) => {
      if (path === '/projects/shop') {
        return [
          {
            name: 'upstream',
            refs: { fetch: 'https://github.com/other/thing.git' },
          },
          {
            name: 'origin',
            refs: { fetch: 'git@github.com:acme/analytics.git' },
          },
        ];
      }
      // Not a git repository
      throw new Error('fatal: not a git repository');
    });
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(3));
    expect(mockGetRemotes).not.toHaveBeenCalled();

    act(() => result.current.setGroupBy('repo'));

    await waitFor(() =>
      expect(result.current.projects[0].repo).toBe('acme/analytics'),
    );
    expect(result.current.projects[1].repo).toBeUndefined();
    expect(mockGetRemotes).toHaveBeenCalledWith('/projects/shop');
    expect(mockGetRemotes).toHaveBeenCalledWith('/projects/lake');
    expect(mockGetRemotes).toHaveBeenCalledTimes(2);
  });
});

describe('keeping the list up to date', () => {
  it('reads it again when the projects changed (the assistant moved a conversation)', async () => {
    const { result } = renderWorkspace();
    await waitFor(() => expect(result.current.selectedSession?.id).toBe(2));
    expect(result.current.project).toMatchObject({ name: 'Shop' });

    // The assistant selected another project for the conversation
    mockDb = mockDb.map((item) =>
      item.id === 2 ? { ...item, projectId: 2 } : item,
    );
    act(() => mockProjectsChanged?.());

    await waitFor(() =>
      expect(result.current.project).toMatchObject({ name: 'Lake' }),
    );
  });

  it('reads it again when the assistant starts or ends working on a conversation', async () => {
    const { result, rerender } = renderWorkspace();
    await waitFor(() => expect(ids(result.current.sessions)).toEqual([2, 3, 1]));

    // A message was sent in conversation 1: it was used last now
    mockDb = mockDb.map((item) =>
      item.id === 1 ? { ...item, updatedAt: '2026-12-08T10:00:00.000Z' } : item,
    );
    mockRunningIds = [1];
    rerender({ isActive: true });

    await waitFor(() => expect(ids(result.current.sessions)).toEqual([1, 2, 3]));
    expect(result.current.runningIds).toEqual([1]);
  });

  it('stops listening when the workspace is left', async () => {
    const { result, rerender } = renderWorkspace();
    await waitFor(() => expect(result.current.sessions).toHaveLength(3));
    expect(mockProjectsChanged).toBeDefined();
    expect(mockStopListening).not.toHaveBeenCalled();

    rerender({ isActive: false });

    expect(mockStopListening).toHaveBeenCalledTimes(1);
  });
});

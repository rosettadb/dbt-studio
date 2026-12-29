import { act, renderHook } from '@testing-library/react';
import { useAgentWorkPlaces } from '../../../../../src/renderer/components/sidebar/useAgentWorkPlaces';

// The icons of the left sidebar with news from the assistant: when an
// answer ends, the screens its tools changed or ran something in, and the
// AI workspace for its own answers, until the screen is shown.

type Part = {
  type: 'tool-call';
  toolName: string;
  toolCallId: string;
  status: 'running' | 'done' | 'error';
  result?: unknown;
};

let mockRunning: number[] = [];
let mockParts: Record<number, Part[]> = {};
let mockScopes: Record<number, string> = {};
let mockRunningListener: (() => void) | undefined;
jest.mock('../../../../../src/renderer/services/agentRuns.store', () => ({
  getRunningConversationIds: () => mockRunning,
  getAgentRunState: (id: number) => ({ contentParts: mockParts[id] ?? [] }),
  getAgentRunScope: (id: number) => mockScopes[id],
  subscribeToRunningConversations: (listener: () => void) => {
    mockRunningListener = listener;
    return () => {
      mockRunningListener = undefined;
    };
  },
}));

const mockRenderers = [
  { id: 'sql', tools: ['sql_query'], kind: 'run', navigationItemId: 'sql' },
  {
    id: 'write',
    tools: ['write_file'],
    kind: 'write',
    navigationItemId: 'project',
  },
  {
    id: 'read',
    tools: ['read_file'],
    kind: 'read',
    navigationItemId: 'project',
  },
  { id: 'web', tools: ['web_search'], kind: 'read' },
];
jest.mock(
  '../../../../../src/renderer/components/chat/contributions/registry',
  () => ({
    useChatToolCallRenderers: () => mockRenderers,
    findToolCallRenderer: (renderers: typeof mockRenderers, name: string) =>
      renderers.find((renderer) => renderer.tools.includes(name)),
  }),
);

const tool = (
  toolName: string,
  toolCallId: string,
  status: Part['status'],
): Part => ({ type: 'tool-call', toolName, toolCallId, status });

/** A run starts or ends: the store tells who runs now. */
const setRunning = (ids: number[]) => {
  mockRunning = ids;
  act(() => mockRunningListener?.());
};

/** The items with news. */
const ids = (news: ReadonlyMap<string, number>) => [...news.keys()];

/** Conversation 1 runs with these tools, then its answer ends. */
const answer = (parts: Part[], conversationId = 1) => {
  mockParts = { ...mockParts, [conversationId]: parts };
  setRunning([conversationId]);
  setRunning([]);
};

beforeEach(() => {
  mockRunning = [];
  mockParts = {};
  mockScopes = {};
  mockRunningListener = undefined;
});

describe('useAgentWorkPlaces', () => {
  it('has no news while the assistant does nothing', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    expect(ids(result.current)).toEqual([]);
  });

  it('gives no news while the answer still goes', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    mockParts = { 1: [tool('sql_query', 'a', 'done')] };
    setRunning([1]);

    expect(ids(result.current)).toEqual([]);
  });

  it('gives news to the screen something was run in, once the answer ends', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    answer([tool('sql_query', 'a', 'done')]);

    expect(ids(result.current)).toEqual(['sql']);
  });

  it('gives news to the screen something was changed in', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    answer([tool('write_file', 'w', 'done')]);

    expect(ids(result.current)).toEqual(['project']);
  });

  it('gives news to every screen the answer worked in', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    answer([tool('sql_query', 'a', 'done'), tool('write_file', 'w', 'done')]);

    expect(ids(result.current).sort()).toEqual(['project', 'sql']);
  });

  it('gives no news for what was only read', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    answer([tool('read_file', 'r', 'done')]);

    expect(ids(result.current)).toEqual([]);
  });

  it('gives no news for a change that failed or was cut off', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    answer([
      tool('write_file', 'w', 'error'),
      tool('sql_query', 'a', 'running'),
    ]);

    expect(ids(result.current)).toEqual([]);
  });

  it('gives no news for a call that only switched its tool set on', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    answer([
      {
        ...tool('write_file', 'w', 'done'),
        result: { ok: false, switchedOnToolset: 'Project' },
      },
    ]);

    expect(ids(result.current)).toEqual([]);
  });

  it('ignores tools that have no screen of their own', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    answer([tool('web_search', 's', 'done')]);

    expect(ids(result.current)).toEqual([]);
  });

  it('counts each answer that brings news, so the icon blinks again', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));
    answer([tool('write_file', 'w', 'done'), tool('write_file', 'v', 'done')]);
    expect(result.current.get('project')).toBe(1);

    answer([tool('write_file', 'x', 'done')], 2);

    expect(result.current.get('project')).toBe(2);
  });

  it('keeps the same news when an answer brings nothing', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));
    answer([tool('write_file', 'w', 'done')]);
    const before = result.current;

    answer([tool('read_file', 'r', 'done')], 2);

    expect(result.current).toBe(before);
  });

  it('gives no news to the screen that is shown, and clears it once a screen is shown', () => {
    const { result, rerender } = renderHook(
      ({ shown }: { shown: string | undefined }) => useAgentWorkPlaces(shown),
      { initialProps: { shown: 'project' as string | undefined } },
    );
    answer([tool('write_file', 'w', 'done')]);
    expect(ids(result.current)).toEqual([]);

    rerender({ shown: 'sql' });
    answer([tool('write_file', 'x', 'done')], 2);
    expect(ids(result.current)).toEqual(['project']);

    rerender({ shown: 'project' });
    expect(ids(result.current)).toEqual([]);
  });

  it('gives the AI workspace news once one of its answers ended', () => {
    mockScopes = { 3: 'studio', 4: 'sql' };
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    setRunning([3, 4]);
    expect(ids(result.current)).toEqual([]);

    setRunning([3]);
    expect(ids(result.current)).toEqual([]);

    setRunning([]);
    expect(ids(result.current)).toEqual(['ai-workspace']);
  });

  it('looks only when an answer starts or ends, never on a timer', () => {
    jest.useFakeTimers();
    try {
      renderHook(() => useAgentWorkPlaces(undefined));
      setRunning([1]);

      expect(jest.getTimerCount()).toBe(0);
    } finally {
      jest.useRealTimers();
    }
  });
});

import { act, renderHook } from '@testing-library/react';
import { useAgentWorkPlaces } from '../../../../../src/renderer/components/sidebar/useAgentWorkPlaces';

// Where the assistant works, for the icons of the left sidebar: the screen
// a running tool works in pulses, and one a finished tool changed something
// in has news until it is shown.

type Part = {
  type: 'tool-call';
  toolName: string;
  toolCallId: string;
  status: 'running' | 'done' | 'error';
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

/** The next look while a run goes. */
const nextLook = () => {
  act(() => {
    jest.advanceTimersByTime(500);
  });
};

beforeEach(() => {
  jest.useFakeTimers();
  mockRunning = [];
  mockParts = {};
  mockScopes = {};
  mockRunningListener = undefined;
});

afterEach(() => {
  jest.useRealTimers();
});

describe('useAgentWorkPlaces', () => {
  it('has nothing while the assistant does nothing', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    expect([...result.current.working]).toEqual([]);
    expect([...result.current.withNews]).toEqual([]);
  });

  it('pulses the screen a running tool works in, and stops when it is done', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    mockParts = { 1: [tool('sql_query', 'a', 'running')] };
    setRunning([1]);
    expect([...result.current.working]).toEqual(['sql']);

    mockParts = { 1: [tool('sql_query', 'a', 'done')] };
    nextLook();
    expect([...result.current.working]).toEqual([]);
  });

  it('gives news to the screen something was run in', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));
    mockParts = { 1: [tool('sql_query', 'a', 'running')] };
    setRunning([1]);

    mockParts = { 1: [tool('sql_query', 'a', 'done')] };
    nextLook();

    expect([...result.current.withNews]).toEqual(['sql']);
  });

  it('gives no news for what was only read', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));
    mockParts = { 1: [tool('read_file', 'r', 'running')] };
    setRunning([1]);
    expect([...result.current.working]).toEqual(['project']);

    mockParts = { 1: [tool('read_file', 'r', 'done')] };
    setRunning([]);

    expect([...result.current.withNews]).toEqual([]);
  });

  it('sees a tool the run starts later, by looking while it goes', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));
    setRunning([1]);
    expect([...result.current.working]).toEqual([]);

    mockParts = { 1: [tool('write_file', 'w', 'running')] };
    nextLook();

    expect([...result.current.working]).toEqual(['project']);
  });

  it('gives news to the screen a finished change was made in, once', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    mockParts = { 1: [tool('write_file', 'w', 'running')] };
    setRunning([1]);
    mockParts = { 1: [tool('write_file', 'w', 'done')] };
    nextLook();
    expect([...result.current.withNews]).toEqual(['project']);

    const before = result.current.withNews;
    nextLook();
    expect(result.current.withNews).toBe(before);
  });

  it('counts the last change of a run that ended between two looks', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));
    mockParts = { 1: [tool('write_file', 'w', 'running')] };
    setRunning([1]);

    mockParts = { 1: [tool('write_file', 'w', 'done')] };
    setRunning([]);

    expect([...result.current.working]).toEqual([]);
    expect([...result.current.withNews]).toEqual(['project']);
  });

  it('gives no news for a change that failed', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));
    mockParts = { 1: [tool('write_file', 'w', 'running')] };
    setRunning([1]);

    mockParts = { 1: [tool('write_file', 'w', 'error')] };
    setRunning([]);

    expect([...result.current.withNews]).toEqual([]);
  });

  it('ignores tools that have no screen of their own', () => {
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    mockParts = { 1: [tool('web_search', 's', 'running')] };
    setRunning([1]);

    expect([...result.current.working]).toEqual([]);
  });

  it('gives no news to the screen that is shown, and clears it once a screen is shown', () => {
    const { result, rerender } = renderHook(
      ({ shown }: { shown: string | undefined }) => useAgentWorkPlaces(shown),
      { initialProps: { shown: 'project' as string | undefined } },
    );
    mockParts = { 1: [tool('write_file', 'w', 'running')] };
    setRunning([1]);
    mockParts = { 1: [tool('write_file', 'w', 'done')] };
    setRunning([]);
    expect([...result.current.withNews]).toEqual([]);

    rerender({ shown: 'sql' });
    mockParts = { 2: [tool('write_file', 'x', 'running')] };
    setRunning([2]);
    mockParts = { 2: [tool('write_file', 'x', 'done')] };
    setRunning([]);
    expect([...result.current.withNews]).toEqual(['project']);

    rerender({ shown: 'project' });
    expect([...result.current.withNews]).toEqual([]);
  });

  it('pulses the AI workspace while one of its conversations runs, with news once it ended', () => {
    mockScopes = { 3: 'studio', 4: 'sql' };
    const { result } = renderHook(() => useAgentWorkPlaces(undefined));

    setRunning([4]);
    expect(result.current.working.has('ai-workspace')).toBe(false);

    setRunning([3, 4]);
    expect(result.current.working.has('ai-workspace')).toBe(true);

    setRunning([4]);
    expect(result.current.working.has('ai-workspace')).toBe(false);
    expect([...result.current.withNews]).toEqual(['ai-workspace']);
  });

  it('stops looking once nothing runs', () => {
    renderHook(() => useAgentWorkPlaces(undefined));
    setRunning([1]);
    expect(jest.getTimerCount()).toBe(1);

    setRunning([]);
    expect(jest.getTimerCount()).toBe(0);
  });
});

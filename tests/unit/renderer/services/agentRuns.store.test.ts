import { QueryClient } from 'react-query';
import {
  EMPTY_AGENT_STREAM_STATE,
  answerAgentConfirm,
  cancelAgentRun,
  clearAgentConfirms,
  clearAgentRunError,
  getAgentRunScope,
  getAgentRunState,
  getRunningConversationIds,
  resetAgentRunStore,
  startAgentRun,
  subscribeToAgentRun,
  subscribeToRunningConversations,
  toolErrorText,
} from '../../../../src/renderer/services/agentRuns.store';
import { QUERY_KEYS } from '../../../../src/renderer/config/constants';

// The runs of the assistant are kept for the window, not for the chat that
// is on screen: leaving a screen while it works and coming back shows the
// run where it is, not an idle chat.

type Handler = (payload: any) => void;

let mockOnChunk: Handler | undefined;
let mockOnConfirm: Handler | undefined;
const mockUnsubscribeChunks = jest.fn();
const mockUnsubscribeConfirm = jest.fn();
jest.mock('../../../../src/renderer/services/agentEvents.service', () => ({
  subscribeToChatStreamChunks: (handler: Handler) => {
    mockOnChunk = handler;
    return mockUnsubscribeChunks;
  },
  subscribeToTerminalConfirm: (handler: Handler) => {
    mockOnConfirm = handler;
    return mockUnsubscribeConfirm;
  },
}));

const mockRunAgent = jest.fn();
const mockCancelAgent = jest.fn(async (..._args: unknown[]) => undefined);
const mockResolveConfirm = jest.fn(async (..._args: unknown[]) => undefined);
jest.mock('../../../../src/renderer/services/agent.service', () => ({
  runAgent: (...args: unknown[]) => mockRunAgent(...args),
  cancelAgent: (...args: unknown[]) => mockCancelAgent(...args),
  resolveTerminalConfirm: (...args: unknown[]) => mockResolveConfirm(...args),
}));

/** A run that ends when the test says so. */
const deferredRun = () => {
  let finish: () => void = () => undefined;
  let fail: (error: Error) => void = () => undefined;
  mockRunAgent.mockImplementationOnce(
    () =>
      new Promise<void>((resolve, reject) => {
        finish = resolve;
        fail = reject;
      }),
  );
  return { finish: () => finish(), fail: (error: Error) => fail(error) };
};

const chunk = (conversationId: number, value: unknown) =>
  mockOnChunk?.({ conversationId, chunk: value, done: false });
const done = (conversationId: number) =>
  mockOnChunk?.({ conversationId, done: true });
const confirmRequest = (
  conversationId: number,
  requestId: string,
  allowScope?: string,
) =>
  mockOnConfirm?.({
    conversationId,
    requestId,
    toolName: 'studio_sql_query',
    command: 'DELETE FROM orders',
    cwd: 'connection:c1',
    allowScope,
  });

const messagesKey = (conversationId: number) => [
  QUERY_KEYS.GET_CHAT_MESSAGES_WITH_CONTEXT,
  conversationId,
  undefined,
  undefined,
];

/** Lets the timers and promises of the store run. */
const settle = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 5);
  });

let queryClient: QueryClient;

beforeEach(() => {
  // The reset lets go of the listeners of the test before: it comes first,
  // so that this does not count as a call of this test.
  resetAgentRunStore();
  jest.clearAllMocks();
  mockOnChunk = undefined;
  mockOnConfirm = undefined;
  queryClient = new QueryClient();
});

afterEach(() => {
  queryClient.clear();
});

describe('the runs of the assistant, kept for the window', () => {
  it('has the empty state for a conversation without a run', () => {
    expect(getAgentRunState(1)).toBe(EMPTY_AGENT_STREAM_STATE);
    expect(getAgentRunState(undefined)).toBe(EMPTY_AGENT_STREAM_STATE);
    expect(getRunningConversationIds()).toEqual([]);
  });

  it('runs a message: the loader goes on at once, with the time it was sent', async () => {
    const run = deferredRun();
    const before = Date.now();

    const result = startAgentRun(
      7,
      {
        content: 'How many orders?',
        toolMode: 'agent',
        scope: 'sql',
        connectionId: 'c1',
        providerId: 3,
        requestedModel: 'gpt-5',
        effort: 'high',
      },
      queryClient,
    );

    const running = getAgentRunState(7);
    expect(running.isStreaming).toBe(true);
    expect(running.startedAt).toBeGreaterThanOrEqual(before);
    expect(getRunningConversationIds()).toEqual([7]);
    // The message shows before the main process has saved it
    expect(queryClient.getQueryData<any[]>(messagesKey(7))).toMatchObject([
      { role: 'user', content: 'How many orders?' },
    ]);
    expect(mockRunAgent).toHaveBeenCalledWith({
      conversationId: 7,
      content: 'How many orders?',
      contextItems: undefined,
      requestedModel: 'gpt-5',
      toolMode: 'agent',
      scope: 'sql',
      connectionId: 'c1',
      notebookId: undefined,
      pageId: undefined,
      includeProjectAiContext: undefined,
      imageAttachmentIds: undefined,
      providerId: 3,
      effort: 'high',
    });

    run.finish();
    await expect(result).resolves.toBe(true);
    const ended = getAgentRunState(7);
    expect(ended.isStreaming).toBe(false);
    // The time stays, for "Worked for"
    expect(ended.startedAt).toBe(running.startedAt);
    expect(getRunningConversationIds()).toEqual([]);
  });

  it('keeps a run that goes on while no chat shows it (another screen was opened)', async () => {
    const run = deferredRun();
    const listener = jest.fn();
    const unsubscribe = subscribeToAgentRun(7, listener);
    const result = startAgentRun(7, { content: 'Go' }, queryClient);
    chunk(7, { type: 'text-delta', text: 'Working' });
    expect(listener).toHaveBeenCalled();

    // The chat is closed: the SQL screen was left for another one
    unsubscribe();
    await settle();
    chunk(7, { type: 'text-delta', text: ' on it' });
    chunk(7, { type: 'tool-call', toolCallId: 't1', toolName: 'readFile' });
    confirmRequest(7, 'r1');

    // Coming back: still running, with everything that happened meanwhile
    const reopened = jest.fn();
    subscribeToAgentRun(7, reopened);
    expect(getAgentRunState(7)).toMatchObject({
      isStreaming: true,
      currentText: 'Working on it',
      pendingConfirm: { requestId: 'r1' },
      steps: [{ toolCalls: [{ id: 't1', status: 'running' }] }],
    });
    expect(getRunningConversationIds()).toEqual([7]);

    run.finish();
    await result;
    expect(reopened).toHaveBeenCalled();
    expect(getAgentRunState(7).isStreaming).toBe(false);
  });

  it('keeps a run that ended while nobody looked until the chat is shown and left again', async () => {
    const run = deferredRun();
    const result = startAgentRun(7, { content: 'Go' }, queryClient);
    chunk(7, { type: 'tool-call', toolCallId: 't1', toolName: 'writeFile' });
    chunk(7, { type: 'tool-result', toolCallId: 't1', output: { ok: true } });
    run.finish();
    await result;

    // Nobody looked: the tool calls are there for the next time (the
    // changed files of the run are read from them).
    expect(getAgentRunState(7).steps).toHaveLength(1);

    const unsubscribe = subscribeToAgentRun(7, jest.fn());
    unsubscribe();
    await settle();
    expect(getAgentRunState(7)).toBe(EMPTY_AGENT_STREAM_STATE);
  });

  it('keeps the state when the chat is shown again right away', async () => {
    const run = deferredRun();
    const result = startAgentRun(7, { content: 'Go' }, queryClient);
    run.finish();
    await result;

    const unsubscribe = subscribeToAgentRun(7, jest.fn());
    unsubscribe();
    subscribeToAgentRun(7, jest.fn());
    await settle();

    expect(getAgentRunState(7).startedAt).not.toBeNull();
  });

  it('does not start a second run in a conversation that has one going', async () => {
    const run = deferredRun();
    const first = startAgentRun(7, { content: 'One' }, queryClient);

    await expect(
      startAgentRun(7, { content: 'Two' }, queryClient),
    ).resolves.toBe(false);
    expect(mockRunAgent).toHaveBeenCalledTimes(1);
    expect(queryClient.getQueryData<any[]>(messagesKey(7))).toHaveLength(1);

    run.finish();
    await first;
  });

  it('runs conversations side by side and says which are running', async () => {
    const listener = jest.fn();
    const unsubscribe = subscribeToRunningConversations(listener);
    const runA = deferredRun();
    const a = startAgentRun(9, { content: 'A' }, queryClient);
    const runB = deferredRun();
    const b = startAgentRun(4, { content: 'B' }, queryClient);

    expect(getRunningConversationIds()).toEqual([4, 9]);
    expect(listener).toHaveBeenCalledTimes(2);
    chunk(9, { type: 'text-delta', text: 'for nine' });
    expect(getAgentRunState(4).currentText).toBe('');
    // A chunk of text does not change who is running
    expect(listener).toHaveBeenCalledTimes(2);

    runA.finish();
    await a;
    expect(getRunningConversationIds()).toEqual([4]);
    runB.finish();
    await b;
    expect(getRunningConversationIds()).toEqual([]);
    expect(listener).toHaveBeenCalledTimes(4);
    unsubscribe();
  });

  it('says where a run was started, also once it ended, until the store is reset', async () => {
    const run = deferredRun();
    const result = startAgentRun(
      12,
      { content: 'Explain my projects', scope: 'studio' },
      queryClient,
    );

    expect(getAgentRunScope(12)).toBe('studio');
    expect(getAgentRunScope(13)).toBeUndefined();

    run.finish();
    await result;
    expect(getAgentRunScope(12)).toBe('studio');

    resetAgentRunStore();
    expect(getAgentRunScope(12)).toBeUndefined();
  });

  it('follows the stream: text, tool calls with their results, and errors', async () => {
    const run = deferredRun();
    const result = startAgentRun(7, { content: 'Go' }, queryClient);

    chunk(7, { type: 'text-delta', text: 'Let me ' });
    chunk(7, { type: 'text-delta', text: 'look.' });
    chunk(7, {
      type: 'tool-call',
      toolCallId: 't1',
      toolName: 'readFile',
      input: { path: 'a.sql' },
    });
    chunk(7, { type: 'tool-result', toolCallId: 't1', output: { ok: true } });
    chunk(7, { type: 'tool-call', toolCallId: 't2', toolName: 'runDbt' });
    chunk(7, { type: 'tool-error', toolCallId: 't2', error: 'boom' });
    chunk(7, ' Done.');

    expect(getAgentRunState(7)).toMatchObject({
      currentText: 'Let me look. Done.',
      contentParts: [
        { type: 'text', text: 'Let me look.' },
        {
          type: 'tool-call',
          toolCallId: 't1',
          args: { path: 'a.sql' },
          status: 'done',
        },
        { type: 'tool-call', toolCallId: 't2', status: 'error', error: 'boom' },
        { type: 'text', text: ' Done.' },
      ],
    });

    chunk(7, { type: 'error', error: 'rate limit' });
    expect(getAgentRunState(7).error).not.toBeNull();
    clearAgentRunError(7);
    expect(getAgentRunState(7).error).toBeNull();

    run.finish();
    await result;
    // The text is in the saved messages now; the tool calls stay
    expect(getAgentRunState(7)).toMatchObject({
      currentText: '',
      contentParts: [{ toolCallId: 't1' }, { toolCallId: 't2' }],
    });
  });

  it('keeps the error of a failed tool as text, so the chat can show it', async () => {
    const run = deferredRun();
    const result = startAgentRun(7, { content: 'Go' }, queryClient);
    chunk(7, { type: 'tool-call', toolCallId: 't1', toolName: 'runDbt' });

    chunk(7, {
      type: 'tool-error',
      toolCallId: 't1',
      error: new Error('table not found'),
    });

    expect(getAgentRunState(7).contentParts).toMatchObject([
      { toolCallId: 't1', status: 'error', error: 'table not found' },
    ]);
    run.finish();
    await result;
  });

  it('never leaves a tool call spinning when the stream ends', async () => {
    const run = deferredRun();
    const result = startAgentRun(7, { content: 'Go' }, queryClient);
    chunk(7, { type: 'tool-call', toolCallId: 't1', toolName: 'runDbt' });

    done(7);

    expect(getAgentRunState(7)).toMatchObject({
      isStreaming: false,
      steps: [
        {
          toolCalls: [
            {
              status: 'error',
              error: expect.stringContaining('ended without a result'),
            },
          ],
        },
      ],
    });
    run.finish();
    await result;
  });

  it('reports a run that failed and takes its prompts away', async () => {
    const run = deferredRun();
    const result = startAgentRun(7, { content: 'Go' }, queryClient);
    confirmRequest(7, 'r1');

    run.fail(new Error('No AI provider'));

    await expect(result).resolves.toBe(false);
    expect(getAgentRunState(7)).toMatchObject({
      isStreaming: false,
      pendingConfirm: null,
      confirmQueue: [],
    });
    expect(getAgentRunState(7).error).not.toBeNull();
  });

  it('stops a run', async () => {
    const run = deferredRun();
    const result = startAgentRun(7, { content: 'Go' }, queryClient);
    confirmRequest(7, 'r1');

    await cancelAgentRun(7);

    expect(mockCancelAgent).toHaveBeenCalledWith(7);
    expect(getAgentRunState(7)).toMatchObject({
      isStreaming: false,
      pendingConfirm: null,
      confirmQueue: [],
    });
    run.finish();
    await result;
  });
});

describe('the permission prompts of a run', () => {
  const start = async () => {
    const run = deferredRun();
    const result = startAgentRun(7, { content: 'Go' }, queryClient);
    return { run, result };
  };

  it('shows them one at a time, in the order they came', async () => {
    const { run, result } = await start();
    confirmRequest(7, 'r1', 'studio_sql_query:connection:c1');
    confirmRequest(7, 'r2', 'runDbt:/projects/shop');

    expect(getAgentRunState(7)).toMatchObject({
      pendingConfirm: {
        requestId: 'r1',
        toolName: 'studio_sql_query',
        command: 'DELETE FROM orders',
        cwd: 'connection:c1',
        allowScope: 'studio_sql_query:connection:c1',
      },
      confirmQueue: [{ requestId: 'r1' }, { requestId: 'r2' }],
    });

    await answerAgentConfirm(7, true);
    expect(mockResolveConfirm).toHaveBeenLastCalledWith('r1', true, false);
    expect(getAgentRunState(7).pendingConfirm).toMatchObject({
      requestId: 'r2',
    });

    await answerAgentConfirm(7, false);
    expect(mockResolveConfirm).toHaveBeenLastCalledWith('r2', false, false);
    expect(getAgentRunState(7).pendingConfirm).toBeNull();

    run.finish();
    await result;
  });

  it('"Allow for this chat" also takes away the waiting prompts of the same kind', async () => {
    const { run, result } = await start();
    confirmRequest(7, 'r1', 'notebook-python');
    confirmRequest(7, 'r2', 'notebook-python');
    confirmRequest(7, 'r3', 'notebook-shell:Churn');

    await answerAgentConfirm(7, true, true);

    expect(mockResolveConfirm).toHaveBeenCalledWith('r1', true, true);
    expect(getAgentRunState(7)).toMatchObject({
      pendingConfirm: { requestId: 'r3' },
      confirmQueue: [{ requestId: 'r3' }],
    });

    run.finish();
    await result;
  });

  it('keeps the other prompts when "remember" comes with a denial', async () => {
    const { run, result } = await start();
    confirmRequest(7, 'r1', 'notebook-python');
    confirmRequest(7, 'r2', 'notebook-python');

    await answerAgentConfirm(7, false, true);

    expect(getAgentRunState(7).pendingConfirm).toMatchObject({
      requestId: 'r2',
    });
    run.finish();
    await result;
  });

  it('does nothing when there is no prompt to answer', async () => {
    await answerAgentConfirm(7, true);
    expect(mockResolveConfirm).not.toHaveBeenCalled();
  });

  it('takes every prompt off the screen when Autopilot is switched on', async () => {
    const { run, result } = await start();
    const listener = jest.fn();
    subscribeToAgentRun(7, listener);
    confirmRequest(7, 'r1');
    confirmRequest(7, 'r2');
    listener.mockClear();

    clearAgentConfirms(7);

    expect(getAgentRunState(7)).toMatchObject({
      isStreaming: true,
      pendingConfirm: null,
      confirmQueue: [],
    });
    expect(listener).toHaveBeenCalledTimes(1);
    // Nothing to take away: nobody is told
    clearAgentConfirms(7);
    expect(listener).toHaveBeenCalledTimes(1);

    run.finish();
    await result;
  });
});

describe('listening to the main process', () => {
  it('starts with the first chat and stays on for the window', () => {
    expect(mockOnChunk).toBeUndefined();

    const first = subscribeToAgentRun(1, jest.fn());
    expect(mockOnChunk).toBeDefined();
    const handler = mockOnChunk;
    first();
    subscribeToAgentRun(2, jest.fn());

    // Listened to once, and not let go when the first chat closed
    expect(mockOnChunk).toBe(handler);
    expect(mockUnsubscribeChunks).not.toHaveBeenCalled();
    expect(mockUnsubscribeConfirm).not.toHaveBeenCalled();
  });

  it('follows nothing for a chat without a conversation', () => {
    const unsubscribe = subscribeToAgentRun(undefined, jest.fn());
    expect(mockOnChunk).toBeUndefined();
    expect(() => unsubscribe()).not.toThrow();
  });
});

describe('tool errors in the AI workspace', () => {
  it('keeps the text of an Error object for a Studio agent run', async () => {
    const run = deferredRun();
    const result = startAgentRun(
      9,
      { content: 'Build a page', scope: 'studio' },
      queryClient,
    );
    chunk(9, { type: 'tool-call', toolCallId: 'e1', toolName: 'write' });
    chunk(9, {
      type: 'tool-error',
      toolCallId: 'e1',
      error: new Error('Invalid input: markdownContent is required'),
    });
    const part = getAgentRunState(9).contentParts.find(
      (p: any) => p.toolCallId === 'e1',
    ) as any;
    expect(part).toMatchObject({
      status: 'error',
      error: 'Invalid input: markdownContent is required',
    });
    expect(typeof part.error).toBe('string');
    run.finish();
    await result;
  });

  it('leaves the other chats as they are', async () => {
    const run = deferredRun();
    const result = startAgentRun(
      10,
      { content: 'Go', scope: 'project' },
      queryClient,
    );
    const error = new Error('boom');
    chunk(10, { type: 'tool-call', toolCallId: 'e2', toolName: 'write' });
    chunk(10, { type: 'tool-error', toolCallId: 'e2', error });
    const part = getAgentRunState(10).contentParts.find(
      (p: any) => p.toolCallId === 'e2',
    ) as any;
    expect(part.error).toBe('boom');
    run.finish();
    await result;
  });

  it.each([
    ['text', 'boom', 'boom'],
    ['an Error', new Error('bad args'), 'bad args'],
    ['an object with a message', { message: 'nope' }, 'nope'],
    ['another value', { code: 7 }, '{"code":7}'],
  ])('turns %s into text', (_, value, text) => {
    expect(toolErrorText(value)).toBe(text);
  });
});

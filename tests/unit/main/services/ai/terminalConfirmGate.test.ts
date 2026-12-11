import {
  TerminalConfirmGate,
  defaultAllowScope,
} from '../../../../../src/main/services/ai/tools/terminalConfirmGate';

// What the assistant has to ask about, and what makes it stop asking:
// "Allow for this chat" for one kind of request, Autopilot for all of them.

type Sent = { requestId: string; allowScope: string; conversationId: number };

const makeWindow = () => {
  const send = jest.fn();
  const sent = (): Sent[] => send.mock.calls.map(([, payload]) => payload);
  return { event: { send } as any, send, sent };
};

const ask = (
  window: ReturnType<typeof makeWindow>,
  overrides: Partial<{
    conversationId: number;
    toolName: string;
    cwd: string;
    allowScope: string;
  }> = {},
) =>
  TerminalConfirmGate.request({
    event: window.event,
    conversationId: 1,
    toolName: 'studio_sql_query',
    command: 'DELETE FROM orders',
    cwd: 'connection:c1',
    ...overrides,
  });

/** Lets the promise chains of the gate run. */
const settle = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

afterEach(() => {
  TerminalConfirmGate.abortAll();
});

describe('TerminalConfirmGate', () => {
  it('asks the window and waits for the answer', async () => {
    const window = makeWindow();

    const allowed = ask(window);
    expect(window.send).toHaveBeenCalledWith('agent:terminal-confirm', {
      conversationId: 1,
      requestId: expect.any(String),
      toolName: 'studio_sql_query',
      command: 'DELETE FROM orders',
      cwd: 'connection:c1',
      allowScope: 'studio_sql_query:connection:c1',
    });
    TerminalConfirmGate.resolve(window.sent()[0].requestId, true);
    await expect(allowed).resolves.toBe(true);

    const denied = ask(window);
    TerminalConfirmGate.resolve(window.sent()[1].requestId, false);
    await expect(denied).resolves.toBe(false);
  });

  it('every request can be allowed for the chat: the same tool on the same target', async () => {
    expect(defaultAllowScope('runDbt', '/projects/shop')).toBe(
      'runDbt:/projects/shop',
    );
    const window = makeWindow();

    const first = ask(window);
    TerminalConfirmGate.resolve(window.sent()[0].requestId, true, true);
    await expect(first).resolves.toBe(true);

    // The same tool on the same connection is not asked about again
    await expect(ask(window)).resolves.toBe(true);
    expect(window.send).toHaveBeenCalledTimes(1);

    // Another target, another tool and another chat still ask
    ask(window, { cwd: 'connection:c2' });
    ask(window, { toolName: 'studio_ducklake_query' });
    ask(window, { conversationId: 2 });
    expect(window.send).toHaveBeenCalledTimes(4);
  });

  it('"Allow once" does not carry over to the next request', async () => {
    const window = makeWindow();

    const first = ask(window);
    TerminalConfirmGate.resolve(window.sent()[0].requestId, true);
    await first;

    ask(window);
    expect(window.send).toHaveBeenCalledTimes(2);
  });

  it('a scope a tool names is what the grant covers, and answers what waits for it', async () => {
    const window = makeWindow();

    const first = ask(window, { allowScope: 'notebook-python' });
    const second = ask(window, {
      allowScope: 'notebook-python',
      cwd: 'notebook:Other',
    });
    const unrelated = ask(window, { allowScope: 'notebook-shell:Churn' });
    expect(window.sent().map((payload) => payload.allowScope)).toEqual([
      'notebook-python',
      'notebook-python',
      'notebook-shell:Churn',
    ]);

    TerminalConfirmGate.resolve(window.sent()[0].requestId, true, true);
    await expect(first).resolves.toBe(true);
    await expect(second).resolves.toBe(true);

    let unrelatedAnswer: boolean | undefined;
    unrelated
      .then((answer) => {
        unrelatedAnswer = answer;
        return undefined;
      })
      .catch(() => undefined);
    await settle();
    expect(unrelatedAnswer).toBeUndefined();
  });

  it('denying with "remember" grants nothing', async () => {
    const window = makeWindow();

    const first = ask(window);
    TerminalConfirmGate.resolve(window.sent()[0].requestId, false, true);
    await expect(first).resolves.toBe(false);

    ask(window);
    expect(window.send).toHaveBeenCalledTimes(2);
  });

  it('with Autopilot on nothing is asked in that conversation', async () => {
    const window = makeWindow();
    expect(TerminalConfirmGate.isAutopilot(1)).toBe(false);

    TerminalConfirmGate.setAutopilot(1, true);

    expect(TerminalConfirmGate.isAutopilot(1)).toBe(true);
    await expect(ask(window)).resolves.toBe(true);
    await expect(
      ask(window, { toolName: 'runDbt', cwd: '/projects/shop' }),
    ).resolves.toBe(true);
    expect(window.send).not.toHaveBeenCalled();

    // Another conversation is still asked
    ask(window, { conversationId: 2 });
    expect(window.send).toHaveBeenCalledTimes(1);
  });

  it('switching Autopilot on allows what is waiting in that conversation only', async () => {
    const window = makeWindow();
    const waiting = ask(window);
    const waitingToo = ask(window, { cwd: 'connection:c2' });
    const other = ask(window, { conversationId: 2 });
    let otherAnswer: boolean | undefined;
    other
      .then((answer) => {
        otherAnswer = answer;
        return undefined;
      })
      .catch(() => undefined);

    TerminalConfirmGate.setAutopilot(1, true);

    await expect(waiting).resolves.toBe(true);
    await expect(waitingToo).resolves.toBe(true);
    await settle();
    expect(otherAnswer).toBeUndefined();
  });

  it('asks again once Autopilot is switched off', async () => {
    const window = makeWindow();
    TerminalConfirmGate.setAutopilot(1, true);
    await ask(window);

    TerminalConfirmGate.setAutopilot(1, false);

    expect(TerminalConfirmGate.isAutopilot(1)).toBe(false);
    ask(window);
    expect(window.send).toHaveBeenCalledTimes(1);
  });

  it('stopping a run denies what waits in its conversation', async () => {
    const window = makeWindow();
    const waiting = ask(window);
    const other = ask(window, { conversationId: 2 });

    TerminalConfirmGate.abortForConversation(1);

    await expect(waiting).resolves.toBe(false);
    TerminalConfirmGate.resolve(window.sent()[1].requestId, true);
    await expect(other).resolves.toBe(true);
  });

  it('forgets the grants of a conversation when told to', async () => {
    const window = makeWindow();
    const first = ask(window);
    TerminalConfirmGate.resolve(window.sent()[0].requestId, true, true);
    await first;

    TerminalConfirmGate.clearGrants(1);

    ask(window);
    expect(window.send).toHaveBeenCalledTimes(2);
  });

  it('on shutdown denies everything and forgets grants and Autopilot', async () => {
    const window = makeWindow();
    TerminalConfirmGate.setAutopilot(3, true);
    const waiting = ask(window);

    TerminalConfirmGate.abortAll();

    await expect(waiting).resolves.toBe(false);
    expect(TerminalConfirmGate.isAutopilot(3)).toBe(false);
  });
});

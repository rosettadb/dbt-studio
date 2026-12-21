import {
  createToolDiscovery,
  deferAiToolsets,
  guidesOfActive,
  withToolDiscovery,
} from '../../../../../../src/main/services/ai/discovery/toolDiscovery';

const alwaysOn = { readFile: 'reads a file', loadSkill: 'loads a skill' };

const deferred = [
  {
    id: 'sql.editor',
    description: 'Read and replace the SQL in the open editor.',
    tools: { editor_read: 'reads', editor_update: 'updates' },
  },
  {
    id: 'notebooks.cells',
    description: 'Work on notebooks.',
    tools: { cell_run: 'runs' },
  },
];

const useTools = (discovery: { tools: Record<string, any> }, ids: string[]) =>
  discovery.tools.useTools.execute(
    { toolsets: ids },
    { toolCallId: 'call', messages: [] },
  );

describe('tool discovery', () => {
  it('offers only the tools that are always there, and lists the sets', () => {
    const discovery = createToolDiscovery({ alwaysOn, deferred });

    // The agent is given every tool; the model is offered a few.
    expect(Object.keys(discovery.tools).sort()).toEqual([
      'cell_run',
      'editor_read',
      'editor_update',
      'loadSkill',
      'readFile',
      'useTools',
    ]);
    expect(discovery.activeTools()).toEqual([
      'readFile',
      'loadSkill',
      'useTools',
    ]);
    expect(discovery.activeToolsets()).toEqual([]);
    expect(discovery.instructions).toContain('## Toolsets');
    expect(discovery.instructions).toContain(
      '- sql.editor: Read and replace the SQL in the open editor. Tools: editor_read, editor_update',
    );
    expect(discovery.instructions).toContain(
      '- notebooks.cells: Work on notebooks. Tools: cell_run',
    );
  });

  it('offers the tools of a set from the step after it was switched on', async () => {
    const discovery = createToolDiscovery({ alwaysOn, deferred });

    await expect(useTools(discovery, ['sql.editor'])).resolves.toEqual({
      switchedOn: [
        { id: 'sql.editor', tools: ['editor_read', 'editor_update'] },
      ],
    });

    expect(discovery.activeTools()).toEqual([
      'readFile',
      'loadSkill',
      'useTools',
      'editor_read',
      'editor_update',
    ]);
    expect(discovery.activeToolsets()).toEqual(['sql.editor']);
  });

  it('says how the user knows a set it switched on, when the set has a title', async () => {
    const discovery = createToolDiscovery({
      alwaysOn,
      deferred: [{ ...deferred[0], title: 'SQL Editor' }, deferred[1]],
    });

    await expect(
      useTools(discovery, ['sql.editor', 'notebooks.cells']),
    ).resolves.toEqual({
      switchedOn: [
        {
          id: 'sql.editor',
          title: 'SQL Editor',
          tools: ['editor_read', 'editor_update'],
        },
        // Without a title: the chat makes a name from the id
        { id: 'notebooks.cells', tools: ['cell_run'] },
      ],
    });

    // The title of an extension's toolset comes with it
    await expect(
      deferAiToolsets(
        [
          {
            id: 'acme.things',
            title: 'Acme',
            description: 'Work on Acme things.',
            tools: [{ name: 'acme_read', description: 'Read', readOnly: true }],
            createTools: () => ({ acme_read: 'reads' }),
          },
        ],
        { conversationId: 3 },
      ),
    ).resolves.toEqual([
      {
        id: 'acme.things',
        title: 'Acme',
        description: 'Work on Acme things.',
        tools: { acme_read: 'reads' },
      },
    ]);
  });

  it('names the sets there are when asked for one that is not', async () => {
    const discovery = createToolDiscovery({ alwaysOn, deferred });

    await expect(
      useTools(discovery, ['notebooks.cells', 'charts']),
    ).resolves.toEqual({
      switchedOn: [{ id: 'notebooks.cells', tools: ['cell_run'] }],
      unknown: ['charts'],
      available: ['sql.editor', 'notebooks.cells'],
    });
    expect(discovery.activeToolsets()).toEqual(['notebooks.cells']);
  });

  it('starts with the sets an earlier turn of the conversation switched on', () => {
    const discovery = createToolDiscovery({
      alwaysOn,
      deferred,
      initiallyActive: ['notebooks.cells', 'gone.since'],
    });

    expect(discovery.activeTools()).toEqual([
      'readFile',
      'loadSkill',
      'useTools',
      'cell_run',
    ]);
    expect(discovery.instructions).toContain('- notebooks.cells (on): ');
    expect(discovery.instructions).toContain('- sql.editor: ');
  });

  it('is out of the way when there is nothing to switch on', () => {
    const discovery = createToolDiscovery({
      alwaysOn,
      deferred: [{ id: 'empty', description: 'x', tools: {} }],
    });

    expect(discovery.tools).toBe(alwaysOn);
    expect(discovery.instructions).toBe('');
    expect(discovery.activeTools()).toBeUndefined();
  });

  it('keeps a tool that is always there when a set has one of the same name', () => {
    const discovery = createToolDiscovery({
      alwaysOn,
      deferred: [
        { id: 'files', description: 'x', tools: { readFile: 'another' } },
      ],
    });

    expect(discovery.tools.readFile).toBe('reads a file');
  });

  it('adds the tools on offer to what prepareStep returns, anew for each step', async () => {
    const discovery = createToolDiscovery({ alwaysOn, deferred });
    const prepareStep = withToolDiscovery(
      discovery,
      async ({ messages }: { messages: string[] }) => ({ messages }),
    );

    await expect(prepareStep({ messages: ['m'] })).resolves.toEqual({
      messages: ['m'],
      activeTools: ['readFile', 'loadSkill', 'useTools'],
    });
    await useTools(discovery, ['notebooks.cells']);
    await expect(prepareStep({ messages: ['m'] })).resolves.toEqual({
      messages: ['m'],
      activeTools: ['readFile', 'loadSkill', 'useTools', 'cell_run'],
    });

    // Nothing to switch on: prepareStep is left as it is.
    const plain = withToolDiscovery(
      createToolDiscovery({ alwaysOn, deferred: [] }),
      async ({ messages }: { messages: string[] }) => ({ messages }),
    );
    await expect(plain({ messages: ['m'] })).resolves.toEqual({
      messages: ['m'],
    });
  });

  it('builds the toolsets of extensions for a run, and leaves out one that fails', async () => {
    const warn = jest.spyOn(console, 'warn').mockImplementation(() => {});
    const context = { conversationId: 3, connectionId: 'c1' };
    const createTools = jest.fn(async () => ({ acme_read: 'reads' }));

    const built = await deferAiToolsets(
      [
        {
          id: 'acme.things',
          description: 'Work on Acme things.',
          tools: [{ name: 'acme_read', description: 'Read', readOnly: true }],
          createTools,
        },
        {
          id: 'acme.plain',
          tools: [
            { name: 'plain_a', description: 'Does A', readOnly: true },
            { name: 'plain_b', description: 'Does B', readOnly: false },
          ],
          createTools: () => ({ plain_a: 'a', plain_b: 'b' }),
        },
        {
          id: 'acme.broken',
          tools: [],
          createTools: () => {
            throw new Error('no connection');
          },
        },
      ],
      context,
    );
    warn.mockRestore();

    expect(createTools).toHaveBeenCalledWith(context);
    expect(built).toEqual([
      {
        id: 'acme.things',
        description: 'Work on Acme things.',
        tools: { acme_read: 'reads' },
      },
      {
        id: 'acme.plain',
        // Without a description of its own: those of its tools.
        description: 'Does A; Does B',
        tools: { plain_a: 'a', plain_b: 'b' },
      },
    ]);
  });
});

describe('toolset guides', () => {
  const guided = [
    {
      id: 'pipeline',
      description: 'Pipeline tools.',
      tools: { studio_pipeline_generate: 'generates' },
      guide: async () => 'Use plugin: dbt@v1 for dbt steps.',
    },
    {
      id: 'broken',
      description: 'A set whose guide fails.',
      tools: { broken_tool: 'x' },
      guide: () => {
        throw new Error('no runner');
      },
    },
    ...deferred,
  ];

  it('returns the guide when a set is switched on', async () => {
    const discovery = createToolDiscovery({ alwaysOn, deferred: guided });
    const result = await useTools(discovery, ['pipeline', 'sql.editor']);
    expect(result.switchedOn).toEqual([
      {
        id: 'pipeline',
        tools: ['studio_pipeline_generate'],
        guide: 'Use plugin: dbt@v1 for dbt steps.',
      },
      { id: 'sql.editor', tools: ['editor_read', 'editor_update'] },
    ]);
  });

  it('switches a set on even when its guide cannot be built', async () => {
    const discovery = createToolDiscovery({ alwaysOn, deferred: guided });
    const result = await useTools(discovery, ['broken']);
    expect(result.switchedOn).toEqual([
      { id: 'broken', tools: ['broken_tool'] },
    ]);
    expect(discovery.activeToolsets()).toEqual(['broken']);
  });

  it('puts the guides of sets already on into the instructions', async () => {
    const discovery = createToolDiscovery({
      alwaysOn,
      deferred: guided,
      initiallyActive: ['pipeline'],
    });
    await expect(guidesOfActive(guided, discovery)).resolves.toBe(
      '## How to use pipeline\n\nUse plugin: dbt@v1 for dbt steps.',
    );
  });

  it('has no guides when no guided set is on', async () => {
    const discovery = createToolDiscovery({ alwaysOn, deferred: guided });
    await expect(guidesOfActive(guided, discovery)).resolves.toBe('');
  });
});

describe('tools of a set that is not switched on', () => {
  const run = jest.fn(async (input: any) => ({ ok: true, input }));
  const sets = [
    {
      id: 'notebooks.cells',
      title: 'Notebooks',
      description: 'Work on notebooks.',
      tools: { notebooks_cell_add: { description: 'adds', execute: run } },
      guide: () => 'Cells take cellType and source.',
    },
    {
      id: 'sql.editor',
      description: 'The editor.',
      tools: { editor_read: { description: 'reads', execute: run } },
    },
  ];
  const call = (discovery: any, name: string, input: unknown) =>
    discovery.tools[name].execute(input, { toolCallId: 'c', messages: [] });

  beforeEach(() => run.mockClear());

  it('does not run a call to a set that is off: switches it on and gives the guide, waiting for the next step', async () => {
    const discovery = createToolDiscovery({ alwaysOn, deferred: sets });
    const prepareStep = withToolDiscovery(discovery, () => ({}));
    const result = await call(discovery, 'notebooks_cell_add', { x: 1 });
    expect(run).not.toHaveBeenCalled();
    expect(result).toMatchObject({
      ok: false,
      error: expect.stringContaining('switched on now'),
      guide: 'Cells take cellType and source.',
    });
    expect(discovery.activeToolsets()).toEqual(['notebooks.cells']);

    // A second call in the same step (before prepareStep) is still blocked.
    const sameStep = await call(discovery, 'notebooks_cell_add', { x: 1.5 });
    expect(run).not.toHaveBeenCalled();
    expect(sameStep).toMatchObject({
      ok: false,
      guide: 'Cells take cellType and source.',
    });

    // After the next prepareStep, the tool runs.
    await prepareStep({});
    await expect(
      call(discovery, 'notebooks_cell_add', { x: 2 }),
    ).resolves.toEqual({ ok: true, input: { x: 2 } });
  });

  it('names the set it switched on, by its title or else its id, for the chat', async () => {
    const discovery = createToolDiscovery({ alwaysOn, deferred: sets });

    await expect(
      call(discovery, 'notebooks_cell_add', {}),
    ).resolves.toMatchObject({ ok: false, switchedOnToolset: 'Notebooks' });
    await expect(call(discovery, 'editor_read', {})).resolves.toMatchObject({
      ok: false,
      switchedOnToolset: 'sql.editor',
    });
  });

  it('runs the tools of a set switched on with useTools only after the next prepareStep', async () => {
    const discovery = createToolDiscovery({ alwaysOn, deferred: sets });
    const prepareStep = withToolDiscovery(discovery, () => ({}));
    await useTools(discovery, ['notebooks.cells']);

    // Same-step call after useTools is blocked until prepareStep runs.
    await expect(
      call(discovery, 'notebooks_cell_add', { x: 3 }),
    ).resolves.toMatchObject({ ok: false });
    expect(run).not.toHaveBeenCalled();

    await prepareStep({});
    await call(discovery, 'notebooks_cell_add', { x: 3 });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('runs the tools of a set that is on from the start', async () => {
    const discovery = createToolDiscovery({
      alwaysOn,
      deferred: sets,
      initiallyActive: ['notebooks.cells'],
    });
    await call(discovery, 'notebooks_cell_add', { x: 4 });
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('switches on the set of a call that failed validation, from the next step on', async () => {
    const discovery = createToolDiscovery({ alwaysOn, deferred: sets });
    const prepareStep = withToolDiscovery(discovery, () => ({}));
    const prepared = await prepareStep({
      steps: [
        {
          toolCalls: [],
          content: [
            { type: 'tool-error', toolName: 'editor_read', error: 'bad' },
          ],
        },
      ],
    } as any);
    expect((prepared as any).activeTools).toEqual(
      expect.arrayContaining(['editor_read']),
    );
    // A set without a guide runs from then on.
    await call(discovery, 'editor_read', {});
    expect(run).toHaveBeenCalledTimes(1);
  });

  it('gives the guide once to a set switched on by a failed call, then permits execution on the next step', async () => {
    const discovery = createToolDiscovery({ alwaysOn, deferred: sets });
    const prepareStep = withToolDiscovery(discovery, () => ({}));
    discovery.noteCalledTools!(['notebooks_cell_add']);
    await expect(
      call(discovery, 'notebooks_cell_add', {}),
    ).resolves.toMatchObject({ ok: false, guide: expect.any(String) });
    // Still blocked in the same step.
    await expect(
      call(discovery, 'notebooks_cell_add', {}),
    ).resolves.toMatchObject({ ok: false, guide: expect.any(String) });
    expect(run).not.toHaveBeenCalled();

    await prepareStep({});
    await call(discovery, 'notebooks_cell_add', {});
    expect(run).toHaveBeenCalledTimes(1);
  });
});

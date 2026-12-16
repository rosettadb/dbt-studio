import {
  createToolDiscovery,
  deferAiToolsets,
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

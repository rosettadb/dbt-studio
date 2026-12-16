import fs from 'fs-extra';
import os from 'os';
import path from 'path';
import { app, ipcMain, BrowserWindow } from 'electron';
import { ExtensionHostMain } from '../../../src/extensionHost/main/ExtensionHost.main';
import type {
  ExtensionMainApi,
  ExtensionMainModule,
} from '../../../src/extensionApi/main';
import { getScreenAgent } from '../../../src/main/services/ai/agents/screenAgents';
import { listAiToolsets } from '../../../src/main/services/ai/agents/aiToolsets';
import { listProjectToolsets } from '../../../src/main/services/ai/agents/projectToolsets';
import { getProjectAgentProfile } from '../../../src/main/services/ai/agents/projectAgentProfiles';
import { resolveMcpServerCommand } from '../../../src/main/services/ai/mcp/mcpServerCommands';
import { enhanceSelectedFile } from '../../../src/main/services/selectedFileEnhancers';
import { listRegisteredSkills } from '../../../src/main/services/ai/skills/skillsRegistry';
import { listRegisteredMcpServers } from '../../../src/main/services/ai/mcp/mcpServerRegistry';
import { resolveAiCommandPrompt } from '../../../src/main/services/ai/commands/aiCommands';
import { listAttachmentKinds } from '../../../src/main/services/ai/attachments/attachmentHandlers';

const manifest = (name: string, extra: Record<string, unknown> = {}) => ({
  name,
  publisher: 'acme',
  version: '1.0.0',
  engines: { rosettaStudio: '*' },
  main: 'main.js',
  ...extra,
});

const stateOf = (host: ExtensionHostMain, id: string) =>
  host.list().find((extension) => extension.id === id);

let userData: string;
let sent: Array<{ channel: string; payload: any }>;

beforeEach(() => {
  userData = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-ext-'));
  (app.getPath as jest.Mock).mockReturnValue(userData);
  (ipcMain.handle as jest.Mock).mockClear();
  (ipcMain.removeHandler as jest.Mock).mockClear();
  sent = [];
  (BrowserWindow as any).getAllWindows = () => [
    {
      isDestroyed: () => false,
      webContents: {
        send: (channel: string, payload: unknown) =>
          sent.push({ channel, payload }),
      },
    },
  ];
});

afterEach(() => {
  fs.removeSync(userData);
  delete (BrowserWindow as any).getAllWindows;
});

const newHost = () => new ExtensionHostMain({ studioVersion: '1.7.8' });

describe('main extension host', () => {
  it('activates internal extensions after the ones they depend on', async () => {
    const order: string[] = [];
    const host = newHost();
    host.registerBuiltin(
      manifest('dbt', { extensionDependencies: ['acme.sql'] }),
      {
        activate: (api) => {
          order.push('dbt');
          return { sqlSays: api.extensions.getExports('acme.sql') };
        },
      },
    );
    host.registerBuiltin(manifest('sql'), {
      activate: () => {
        order.push('sql');
        return 'hello from sql';
      },
    });

    await host.start();

    expect(order).toEqual(['sql', 'dbt']);
    expect(host.getExports('acme.dbt')).toEqual({ sqlSays: 'hello from sql' });
    expect(stateOf(host, 'acme.dbt')?.state).toBe('active');
  });

  it('gives the assistant what an extension adds under api.ai, and takes it all back', async () => {
    const host = newHost();
    const toolset = {
      id: 'acme.things',
      tools: [
        { name: 'acme_read', description: 'Read a thing', readOnly: true },
        { name: 'acme_write', description: 'Change a thing', readOnly: false },
      ],
      createTools: () => ({ acme_read: 'read', acme_write: 'write' }),
    };
    host.registerBuiltin(manifest('ai'), {
      activate: (api) => {
        api.ai.agents.add('acme', () => 'the acme agent');
        api.ai.agents.addFileContextEnhancer(async ({ filePath }) =>
          filePath.endsWith('.acme')
            ? { fileType: 'acme', context: { type: 'acme', metadata: {} } }
            : undefined,
        );
        api.ai.tools.add(toolset);
        api.ai.projectAgent.addTools({
          id: 'acme.project',
          tools: [
            { name: 'acme_list', description: 'List things', readOnly: true },
          ],
          createTools: () => ({ acme_list: 'list' }),
        });
        api.ai.projectAgent.setProfile('acme-project', {
          tools: [],
          createTools: () => ({}),
          readOnlyToolNames: [],
          buildInstructions: () => 'You work on an Acme project.',
        });
        api.ai.mcp.setServerCommand('acme-server', () => '/opt/acme/mcp');
        // The names these calls had before they moved under `api.ai`.
        return ['agents', 'projectAgent', 'mcp'].filter((name) => name in api);
      },
    });
    const file = { filePath: '/p/a.acme', content: '', projectPath: '/p' };

    await host.start();

    expect(host.getExports('acme.ai')).toEqual([]);
    expect(getScreenAgent('acme')?.({} as any, {} as any)).toBe(
      'the acme agent',
    );
    await expect(enhanceSelectedFile(file)).resolves.toMatchObject({
      fileType: 'acme',
    });
    expect(listAiToolsets()).toEqual([toolset]);
    expect(listProjectToolsets().map((entry) => entry.id)).toEqual([
      'acme.project',
    ]);
    expect(getProjectAgentProfile('acme-project')).toBeDefined();
    await expect(resolveMcpServerCommand('acme-server')).resolves.toBe(
      '/opt/acme/mcp',
    );

    await host.deactivateAll();

    expect(getScreenAgent('acme')).toBeUndefined();
    // A plain file again
    await expect(enhanceSelectedFile(file)).resolves.toMatchObject({
      fileType: 'other',
    });
    expect(listAiToolsets()).toEqual([]);
    expect(listProjectToolsets()).toEqual([]);
    expect(getProjectAgentProfile('acme-project')).toBeUndefined();
    await expect(
      resolveMcpServerCommand('acme-server'),
    ).resolves.toBeUndefined();
  });

  it('gives the chat the skills, commands, MCP servers and attachment readers of an extension, and takes them back', async () => {
    const host = newHost();
    const server = {
      name: 'Acme docs',
      description: 'Documentation search',
      disabled: false,
      transport: 'http' as const,
      url: 'https://example.test/mcp',
    };
    let refusedServer = '';
    host.registerBuiltin(manifest('chat'), {
      activate: (api) => {
        api.ai.skills.add({
          name: 'acme-review',
          description: 'Reviews an Acme thing',
          content: 'Review it carefully.',
        });
        api.ai.commands.add({
          name: 'acme-hello',
          description: 'Says hello',
          prompt: (args) => `Say hello to ${args}.`,
        });
        api.ai.mcp.addServer('acme.docs', server);
        try {
          // Studio's own server of that id stays Studio's.
          api.ai.mcp.addServer('rosetta', server);
        } catch (error) {
          refusedServer = (error as Error).message;
        }
        api.ai.attachments.add({
          id: 'acme.pdf',
          label: 'PDF documents',
          extensions: ['pdf'],
          read: async () => ({ text: 'the text' }),
        });
      },
    });

    await host.start();

    expect(stateOf(host, 'acme.chat')?.error).toBeUndefined();
    expect(refusedServer).toBe('There already is an MCP server "rosetta"');
    expect(listRegisteredSkills().map((skill) => skill.name)).toEqual([
      'acme-review',
    ]);
    expect(listRegisteredMcpServers()).toEqual({ 'acme.docs': server });
    expect(listAttachmentKinds('sql')).toEqual([
      { id: 'acme.pdf', label: 'PDF documents', extensions: ['pdf'] },
    ]);
    await expect(
      resolveAiCommandPrompt('acme-hello', 'the team', { scope: 'sql' }),
    ).resolves.toBe('Say hello to the team.');
    // The skill is a command too.
    await expect(
      resolveAiCommandPrompt('acme-review', '', { scope: 'sql' }),
    ).resolves.toContain('Load the skill "acme-review"');

    await host.deactivateAll();

    expect(listRegisteredSkills()).toEqual([]);
    expect(listRegisteredMcpServers()).toEqual({});
    expect(listAttachmentKinds('sql')).toEqual([]);
    await expect(
      resolveAiCommandPrompt('acme-hello', '', { scope: 'sql' }),
    ).resolves.toBeNull();
    await expect(
      resolveAiCommandPrompt('acme-review', '', { scope: 'sql' }),
    ).resolves.toBeNull();
  });

  it('refuses an AI tool or toolset that is already there', async () => {
    const host = newHost();
    const activate = jest.fn((api: any) => {
      api.ai.tools.add({
        id: 'acme.things',
        tools: [{ name: 'acme_read', description: 'Read', readOnly: true }],
        createTools: () => ({}),
      });
    });
    host.registerBuiltin(manifest('first'), { activate });
    host.registerBuiltin(manifest('same-tool'), {
      activate: (api) => {
        api.ai.tools.add({
          id: 'other.things',
          tools: [{ name: 'acme_read', description: 'Read', readOnly: true }],
          createTools: () => ({}),
        });
      },
    });
    host.registerBuiltin(manifest('same-id'), {
      activate: (api) => {
        api.ai.tools.add({
          id: 'acme.things',
          tools: [],
          createTools: () => ({}),
        });
      },
    });
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await host.start();

    expect(stateOf(host, 'acme.first')?.state).toBe('active');
    expect(stateOf(host, 'acme.same-tool')).toMatchObject({
      state: 'failed',
      error: 'There already is an AI tool named "acme_read"',
    });
    expect(stateOf(host, 'acme.same-id')).toMatchObject({
      state: 'failed',
      error: 'There already is an AI toolset "acme.things"',
    });
    expect(listAiToolsets().map((entry) => entry.id)).toEqual(['acme.things']);

    await host.deactivateAll();
    (console.error as jest.Mock).mockRestore();
  });

  it('keeps the rest running when one extension fails to start', async () => {
    const host = newHost();
    host.registerBuiltin(manifest('broken'), {
      activate: (api) => {
        api.ipc.handle('broken:ping', () => 'pong');
        throw new Error('boom');
      },
    });
    host.registerBuiltin(
      manifest('needs-broken', { extensionDependencies: ['acme.broken'] }),
      { activate: jest.fn() },
    );
    const fine: ExtensionMainModule = { activate: jest.fn() };
    host.registerBuiltin(manifest('fine'), fine);
    jest.spyOn(console, 'error').mockImplementation(() => undefined);

    await host.start();

    expect(stateOf(host, 'acme.broken')).toMatchObject({
      state: 'failed',
      error: 'boom',
    });
    // What it registered before failing is taken back.
    expect(ipcMain.removeHandler).toHaveBeenCalledWith('broken:ping');
    expect(stateOf(host, 'acme.needs-broken')?.state).toBe('blocked');
    expect(stateOf(host, 'acme.fine')?.state).toBe('active');
    expect(fine.activate).toHaveBeenCalledTimes(1);
  });

  it('does not start an extension made for another Studio version', async () => {
    const host = newHost();
    const module = { activate: jest.fn() };
    host.registerBuiltin(
      manifest('future', { engines: { rosettaStudio: '>=2.0.0' } }),
      module,
    );

    await host.start();

    expect(module.activate).not.toHaveBeenCalled();
    expect(stateOf(host, 'acme.future')).toMatchObject({ state: 'blocked' });
  });

  it('removes everything an extension registered when it is switched off, and its dependants', async () => {
    const deactivate = jest.fn();
    const disposed = jest.fn();
    const host = newHost();
    host.registerBuiltin(manifest('sql'), {
      activate: (api) => {
        api.ipc.handle('sql:run', () => 1);
        api.subscriptions.push({ dispose: disposed });
      },
      deactivate,
    });
    const dbt = { activate: jest.fn(), deactivate: jest.fn() };
    host.registerBuiltin(
      manifest('dbt', { extensionDependencies: ['acme.sql'] }),
      dbt,
    );
    await host.start();

    await host.setEnabled('acme.sql', false);

    expect(deactivate).toHaveBeenCalledTimes(1);
    expect(disposed).toHaveBeenCalledTimes(1);
    expect(ipcMain.removeHandler).toHaveBeenCalledWith('sql:run');
    expect(dbt.deactivate).toHaveBeenCalledTimes(1);
    expect(stateOf(host, 'acme.sql')?.state).toBe('disabled');
    expect(stateOf(host, 'acme.dbt')?.state).toBe('blocked');
    // Every window is told.
    expect(
      sent.some((message) => message.channel === 'extensions:changed'),
    ).toBe(true);

    await host.setEnabled('acme.sql', true);

    expect(stateOf(host, 'acme.sql')?.state).toBe('active');
    expect(stateOf(host, 'acme.dbt')?.state).toBe('active');
    expect(dbt.activate).toHaveBeenCalledTimes(2);
  });

  it('remembers what was switched off for the next start', async () => {
    const first = newHost();
    first.registerBuiltin(manifest('sql'), { activate: jest.fn() });
    await first.start();
    await first.setEnabled('acme.sql', false);

    const module = { activate: jest.fn() };
    const second = newHost();
    second.registerBuiltin(manifest('sql'), module);
    await second.start();

    expect(module.activate).not.toHaveBeenCalled();
    expect(stateOf(second, 'acme.sql')).toMatchObject({
      enabled: false,
      state: 'disabled',
    });
  });

  it('never switches off a locked extension, whatever was saved', async () => {
    // Switched off by an earlier Studio version, before it was locked.
    const earlier = newHost();
    earlier.registerBuiltin(manifest('dbt'), { activate: jest.fn() });
    await earlier.start();
    await earlier.setEnabled('acme.dbt', false);

    const module = { activate: jest.fn(), deactivate: jest.fn() };
    const host = newHost();
    host.registerBuiltin(manifest('dbt'), module, { locked: true });
    await host.start();

    expect(module.activate).toHaveBeenCalledTimes(1);
    expect(stateOf(host, 'acme.dbt')).toMatchObject({
      enabled: true,
      state: 'active',
      locked: true,
    });

    await expect(host.setEnabled('acme.dbt', false)).rejects.toThrow(
      'cannot be switched off',
    );
    expect(module.deactivate).not.toHaveBeenCalled();
    expect(stateOf(host, 'acme.dbt')).toMatchObject({
      enabled: true,
      state: 'active',
    });
  });

  it('waits for a restart when the extension says it cannot switch live', async () => {
    const module = { activate: jest.fn(), deactivate: jest.fn() };
    const host = newHost();
    host.registerBuiltin(manifest('heavy', { requiresRestart: true }), module);
    await host.start();

    await host.setEnabled('acme.heavy', false);

    expect(module.deactivate).not.toHaveBeenCalled();
    expect(stateOf(host, 'acme.heavy')).toMatchObject({
      enabled: false,
      state: 'active',
      restartPending: true,
    });
  });

  it('stops every extension on quit, last started first', async () => {
    const order: string[] = [];
    const host = newHost();
    host.registerBuiltin(manifest('sql'), {
      activate: jest.fn(),
      deactivate: () => {
        order.push('sql');
      },
    });
    host.registerBuiltin(
      manifest('dbt', { extensionDependencies: ['acme.sql'] }),
      {
        activate: jest.fn(),
        deactivate: () => {
          order.push('dbt');
        },
      },
    );
    await host.start();

    await host.deactivateAll();

    expect(order).toEqual(['dbt', 'sql']);
  });

  describe('installed extensions', () => {
    const writeExtension = (folder: string, name: string, body: string) => {
      fs.ensureDirSync(folder);
      fs.writeJsonSync(path.join(folder, 'package.json'), manifest(name));
      fs.writeFileSync(path.join(folder, 'main.js'), body);
    };

    it('installs from a folder, runs it, and uninstalls it', async () => {
      const source = path.join(userData, 'source', 'hello');
      writeExtension(
        source,
        'hello',
        "exports.activate = (api) => { api.ipc.handle('hello:ping', () => 'pong'); return { loaded: true }; };",
      );
      const host = newHost();
      await host.start();

      const id = await host.install(source);

      expect(id).toBe('acme.hello');
      const installedAt = path.join(userData, 'extensions', 'acme.hello');
      expect(fs.existsSync(path.join(installedAt, 'main.js'))).toBe(true);
      expect(stateOf(host, id)).toMatchObject({
        source: 'installed',
        state: 'active',
      });
      expect(host.getExports(id)).toEqual({ loaded: true });
      expect(ipcMain.handle).toHaveBeenCalledWith(
        'hello:ping',
        expect.any(Function),
      );

      await host.uninstall(id);

      expect(fs.existsSync(installedAt)).toBe(false);
      expect(stateOf(host, id)).toBeUndefined();
      expect(ipcMain.removeHandler).toHaveBeenCalledWith('hello:ping');
    });

    it("gives an installed extension Studio's own backend pieces as api.studio", async () => {
      // An extension that is not compiled into Studio: plain CommonJS that
      // builds the AI agent of its screen from what `api` hands it, with no
      // import from Studio.
      const source = path.join(userData, 'source', 'agent');
      writeExtension(
        source,
        'agent',
        `exports.activate = (api) => {
          const { ToolLoopAgent, tool, composeAgentRuntime } = api.studio;
          api.ai.agents.add('acme', (base, context) => {
            const tools = { acme_ping: tool({ description: 'ping' }) };
            const runtime = composeAgentRuntime(base, 'You are the Acme agent.', tools);
            return new ToolLoopAgent({ model: base.model, ...runtime, mode: context.toolMode });
          });
          return { pieces: Object.keys(api.studio).sort() };
        };`,
      );
      const host = newHost();
      // What the app gives the host at start-up (there: Studio's real pieces).
      class FakeToolLoopAgent {
        config: unknown;

        constructor(config: unknown) {
          this.config = config;
        }
      }
      host.setStudioApi(() => ({
        ToolLoopAgent: FakeToolLoopAgent,
        tool: (definition: unknown) => definition,
        composeAgentRuntime: (
          _base: unknown,
          instructions: string,
          tools: unknown,
        ) => ({ instructions, tools }),
      }));
      await host.start();

      const id = await host.install(source);

      expect(stateOf(host, id)).toMatchObject({ state: 'active' });
      expect(host.getExports(id)).toEqual({
        pieces: ['ToolLoopAgent', 'composeAgentRuntime', 'tool'],
      });
      const agent = await getScreenAgent('acme')?.(
        { model: 'the model' } as any,
        { toolMode: 'chat' } as any,
      );
      expect(agent).toBeInstanceOf(FakeToolLoopAgent);
      expect(agent.config).toEqual({
        model: 'the model',
        instructions: 'You are the Acme agent.',
        tools: { acme_ping: { description: 'ping' } },
        mode: 'chat',
      });

      await host.uninstall(id);
      expect(getScreenAgent('acme')).toBeUndefined();
    });

    it('finds extensions already in the folder at start', async () => {
      writeExtension(
        path.join(userData, 'extensions', 'acme.found'),
        'found',
        'exports.activate = () => 42;',
      );
      const host = newHost();

      await host.start();

      expect(host.getExports('acme.found')).toBe(42);
    });

    it('lists a folder without a usable manifest as failed and never runs it', async () => {
      const folder = path.join(userData, 'extensions', 'junk');
      fs.ensureDirSync(folder);
      fs.writeFileSync(path.join(folder, 'package.json'), '{ not json');
      const host = newHost();

      await host.start();

      expect(stateOf(host, 'junk')).toMatchObject({
        state: 'failed',
        enabled: false,
      });
    });

    it('ignores Chrome DevTools extensions installed in the extensions folder', async () => {
      const devtoolsFolder = path.join(
        userData,
        'extensions',
        'fmkadmapgofadopljbjfkapdkoienihi',
      );
      fs.ensureDirSync(devtoolsFolder);
      fs.writeJsonSync(path.join(devtoolsFolder, 'manifest.json'), {
        name: 'React Developer Tools',
        manifest_version: 3,
      });
      const host = newHost();

      await host.start();

      expect(stateOf(host, 'fmkadmapgofadopljbjfkapdkoienihi')).toBeUndefined();
    });

    it('refuses a package that is not an extension', async () => {
      const source = path.join(userData, 'source', 'plain');
      fs.ensureDirSync(source);
      fs.writeJsonSync(path.join(source, 'package.json'), { name: 'plain' });
      const host = newHost();
      await host.start();

      await expect(host.install(source)).rejects.toThrow(/publisher/);
      // Nothing is left behind in the extensions folder.
      expect(
        fs
          .readdirSync(path.join(userData, 'extensions'))
          .filter((name) => name.startsWith('.staging-')),
      ).toEqual([]);
    });

    it('serves only files inside the extension', async () => {
      const source = path.join(userData, 'source', 'hello');
      writeExtension(source, 'hello', 'exports.activate = () => undefined;');
      const host = newHost();
      await host.start();
      const id = await host.install(source);
      const root = path.join(userData, 'extensions', id);

      expect(host.resolveResource(id, 'main.js')).toBe(
        path.join(root, 'main.js'),
      );
      expect(host.resolveResource(id, '../state.json')).toBeNull();
      expect(host.resolveResource('acme.unknown', 'main.js')).toBeNull();
    });
  });

  describe('bridge', () => {
    const hostWithBridge = async () => {
      let api: ExtensionMainApi | undefined;
      const host = newHost();
      host.registerBuiltin(manifest('sql'), {
        activate: (context) => {
          api = context;
        },
      });
      await host.start();
      return { host, api: api! };
    };

    it('resolves with what the window answered', async () => {
      const { host, api } = await hostWithBridge();

      const answer = api.bridge.request('editor:read', { tab: 1 });
      const request = sent.find(
        (message) => message.channel === 'extensions:bridge:request',
      )!.payload;
      expect(request).toMatchObject({
        extensionId: 'acme.sql',
        operation: 'editor:read',
        payload: { tab: 1 },
      });
      host.resolveBridgeResponse({
        requestId: request.requestId,
        success: true,
        data: 'select 1',
      });

      await expect(answer).resolves.toBe('select 1');
    });

    it('rejects when the window reports an error or nobody answers', async () => {
      const { host, api } = await hostWithBridge();

      const failing = api.bridge.request('editor:read');
      const request = sent.find(
        (message) => message.channel === 'extensions:bridge:request',
      )!.payload;
      host.resolveBridgeResponse({
        requestId: request.requestId,
        success: false,
        error: 'no editor open',
      });
      await expect(failing).rejects.toThrow('no editor open');

      await expect(
        api.bridge.request('editor:read', undefined, { timeoutMs: 10 }),
      ).rejects.toThrow(/No window answered/);
    });

    it('fails what still waits for a window when the extension is switched off', async () => {
      const { host, api } = await hostWithBridge();

      const waiting = api.bridge.request('editor:read');
      await host.deactivateAll();

      await expect(waiting).rejects.toThrow(
        'The extension acme.sql was switched off',
      );
    });

    it('fails what still waits for a window on request: of one extension, or of all', async () => {
      const { host, api } = await hostWithBridge();

      const first = api.bridge.request('editor:read');
      host.failPendingBridgeRequests(new Error('not this one'), 'acme.other');
      host.failPendingBridgeRequests(new Error('Factory reset is in progress'));
      await expect(first).rejects.toThrow('Factory reset is in progress');

      // Its answer, if it still comes, is dropped.
      const request = sent.find(
        (message) => message.channel === 'extensions:bridge:request',
      )!.payload;
      expect(() =>
        host.resolveBridgeResponse({
          requestId: request.requestId,
          success: true,
          data: 'late',
        }),
      ).not.toThrow();
    });
  });
});

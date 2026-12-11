import fs from 'fs';
import os from 'os';
import path from 'path';
import {
  isRegisteredMcpServer,
  listRegisteredMcpServers,
  registerMcpServer,
  setMcpServerRemovedListener,
} from '../../../../../../src/main/services/ai/mcp/mcpServerRegistry';
import { MCPConfigService } from '../../../../../../src/main/services/ai/mcp/mcpConfig.service';

const mockUserData = fs.mkdtempSync(path.join(os.tmpdir(), 'studio-mcp-'));

jest.mock('electron', () => ({
  app: { getPath: () => mockUserData },
}));

const configFile = path.join(mockUserData, 'mcp.config.json');
const readFile = () => JSON.parse(fs.readFileSync(configFile, 'utf-8'));

const docs = {
  name: 'Docs',
  description: 'Documentation search',
  disabled: false,
  transport: 'http' as const,
  url: 'https://example.test/mcp',
};

describe('the MCP servers extensions add', () => {
  const removers: Array<() => void> = [];
  const add = (...args: Parameters<typeof registerMcpServer>) => {
    removers.push(registerMcpServer(...args));
  };

  beforeEach(() => {
    fs.rmSync(configFile, { force: true });
  });

  afterEach(() => {
    removers.splice(0).forEach((remove) => remove());
    setMcpServerRemovedListener(() => undefined);
  });

  afterAll(() => {
    fs.rmSync(mockUserData, { recursive: true, force: true });
  });

  it('refuses a server without an id, a taken id, or nothing to start', () => {
    expect(() => registerMcpServer(' ', docs)).toThrow(
      'An MCP server needs an id',
    );
    expect(() =>
      registerMcpServer('local', {
        ...docs,
        transport: 'stdio',
        url: undefined,
      }),
    ).toThrow('The MCP server "local" needs a command');
    expect(() =>
      registerMcpServer('remote', { ...docs, url: undefined }),
    ).toThrow('The MCP server "remote" needs a url');
    add('acme.docs', docs);
    expect(() => registerMcpServer('acme.docs', docs)).toThrow(
      'There already is an MCP server "acme.docs"',
    );
  });

  it('tells when a server is taken back, once', () => {
    const removed = jest.fn();
    setMcpServerRemovedListener(removed);
    const remove = registerMcpServer('acme.docs', docs);
    expect(isRegisteredMcpServer('acme.docs')).toBe(true);

    remove();
    remove();

    expect(removed).toHaveBeenCalledTimes(1);
    expect(removed).toHaveBeenCalledWith('acme.docs');
    expect(listRegisteredMcpServers()).toEqual({});
  });

  it('is part of the list while it is there, and counts as built in', async () => {
    add('acme.docs', docs);

    const config = await MCPConfigService.load();

    expect(config.mcpServers['acme.docs']).toEqual(docs);
    expect(MCPConfigService.isBuiltIn('acme.docs')).toBe(true);
    expect(MCPConfigService.isBuiltIn('rosetta')).toBe(true);
    expect(MCPConfigService.isBuiltIn('mine')).toBe(false);
  });

  it("is never written into the user's file; only that it is switched off is", async () => {
    add('acme.docs', docs);
    const config = await MCPConfigService.load();
    const mine = { ...docs, name: 'Mine', url: 'https://mine.test/mcp' };

    await MCPConfigService.save({
      mcpServers: {
        ...config.mcpServers,
        'acme.docs': { ...docs, disabled: true },
        mine,
      },
    });

    const file = readFile();
    expect(file.mcpServers['acme.docs']).toBeUndefined();
    expect(file.mcpServers.mine).toEqual(mine);
    expect(file.extensionServers).toEqual({ 'acme.docs': { disabled: true } });
    // Loaded again: the extension's entry, switched off as the user chose.
    const loaded = await MCPConfigService.load();
    expect(loaded.mcpServers['acme.docs']).toEqual({ ...docs, disabled: true });
    expect(loaded.mcpServers.mine).toEqual(mine);
  });

  it('keeps what the user chose while the extension is off', async () => {
    add('acme.docs', docs);
    await MCPConfigService.save({
      mcpServers: { 'acme.docs': { ...docs, disabled: true } },
    });
    removers.splice(0).forEach((remove) => remove());

    // Extension off: the server is not listed, and a save leaves the choice.
    const without = await MCPConfigService.load();
    expect(without.mcpServers['acme.docs']).toBeUndefined();
    await MCPConfigService.save(without);
    expect(readFile().extensionServers).toEqual({
      'acme.docs': { disabled: true },
    });

    add('acme.docs', docs);
    const again = await MCPConfigService.load();
    expect(again.mcpServers['acme.docs'].disabled).toBe(true);
  });

  it('does not replace a server of Studio with the same id', async () => {
    add('rosetta', docs);

    const config = await MCPConfigService.load();

    expect(config.mcpServers.rosetta.name).toBe('Rosetta CLI');
  });
});

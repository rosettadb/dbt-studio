import { MCPClientManager } from '../../../../../../src/main/services/ai/mcp/mcpClientManager';
import { registerMcpServer } from '../../../../../../src/main/services/ai/mcp/mcpServerRegistry';

jest.mock('@ai-sdk/mcp', () => ({ createMCPClient: jest.fn() }));
jest.mock('@modelcontextprotocol/sdk/client/stdio.js', () => ({
  StdioClientTransport: jest.fn(),
}));
jest.mock(
  '../../../../../../src/main/services/ai/mcp/mcpConfig.service',
  () => ({ MCPConfigService: { load: jest.fn(), isBuiltIn: jest.fn() } }),
);

// The connections the manager keeps; a test puts a stand-in client there.
const { clients } = MCPClientManager as unknown as {
  clients: Map<string, any>;
};

const fakeClient = () => ({
  experimental_listPrompts: jest.fn(),
  experimental_getPrompt: jest.fn(),
  close: jest.fn().mockResolvedValue(undefined),
});

describe('the prompts of MCP servers', () => {
  afterEach(async () => {
    await MCPClientManager.disconnectAll();
  });

  it('lists what a connected server offers, asking it once', async () => {
    const client = fakeClient();
    client.experimental_listPrompts.mockResolvedValue({
      prompts: [
        {
          name: 'review',
          description: 'Reviews a model',
          arguments: [{ name: 'model', required: true }],
        },
        { name: 'bare' },
      ],
    });
    clients.set('docs', client);

    const first = await MCPClientManager.listPrompts('docs');
    const second = await MCPClientManager.listPrompts('docs');

    expect(first).toEqual([
      {
        name: 'review',
        description: 'Reviews a model',
        arguments: [{ name: 'model', required: true }],
      },
      { name: 'bare', description: undefined, arguments: [] },
    ]);
    expect(second).toBe(first);
    expect(client.experimental_listPrompts).toHaveBeenCalledTimes(1);
  });

  it('has none for a server that is not connected or does not know prompts', async () => {
    const client = fakeClient();
    client.experimental_listPrompts.mockRejectedValue(
      new Error('Method not found'),
    );
    clients.set('old', client);

    await expect(MCPClientManager.listPrompts('old')).resolves.toEqual([]);
    await expect(MCPClientManager.listPrompts('missing')).resolves.toEqual([]);
  });

  it('asks again after the server was disconnected and connected anew', async () => {
    const client = fakeClient();
    client.experimental_listPrompts.mockResolvedValue({ prompts: [] });
    clients.set('docs', client);
    await MCPClientManager.listPrompts('docs');

    await MCPClientManager.disconnectServer('docs');
    clients.set('docs', client);
    await MCPClientManager.listPrompts('docs');

    expect(client.experimental_listPrompts).toHaveBeenCalledTimes(2);
  });

  it('fills a prompt in and joins its text parts', async () => {
    const client = fakeClient();
    client.experimental_getPrompt.mockResolvedValue({
      messages: [
        { role: 'user', content: { type: 'text', text: 'Review orders.' } },
        { role: 'user', content: { type: 'image', data: '...' } },
        {
          role: 'user',
          content: { type: 'resource', resource: { text: 'The style guide' } },
        },
      ],
    });
    clients.set('docs', client);

    await expect(
      MCPClientManager.getPrompt('docs', 'review', { model: 'orders' }),
    ).resolves.toBe('Review orders.\n\nThe style guide');
    expect(client.experimental_getPrompt).toHaveBeenCalledWith({
      name: 'review',
      arguments: { model: 'orders' },
    });
    await expect(
      MCPClientManager.getPrompt('missing', 'review', {}),
    ).rejects.toThrow('MCP server not connected: missing');
  });

  it('closes the connection of a server its extension takes back', async () => {
    const client = fakeClient();
    const remove = registerMcpServer('acme.docs', {
      name: 'Docs',
      description: '',
      disabled: false,
      transport: 'http',
      url: 'https://example.test/mcp',
    });
    clients.set('acme.docs', client);

    remove();
    await Promise.resolve();
    await Promise.resolve();

    expect(client.close).toHaveBeenCalled();
    expect(MCPClientManager.isConnected('acme.docs')).toBe(false);
  });
});

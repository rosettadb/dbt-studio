import {
  registerMcpServerCommand,
  resolveMcpServerCommand,
} from '../../../../../../src/main/services/ai/mcp/mcpServerCommands';

describe('the command an extension gives for a local MCP server', () => {
  it('is used while it is set, and the saved one again afterwards', async () => {
    await expect(resolveMcpServerCommand('rosetta')).resolves.toBeUndefined();

    const remove = registerMcpServerCommand('rosetta', async () => '/bin/r');
    await expect(resolveMcpServerCommand('rosetta')).resolves.toBe('/bin/r');
    await expect(resolveMcpServerCommand('other')).resolves.toBeUndefined();

    remove();
    await expect(resolveMcpServerCommand('rosetta')).resolves.toBeUndefined();
  });

  it('is the saved one when the extension has none to give', async () => {
    const remove = registerMcpServerCommand('rosetta', () => '');
    await expect(resolveMcpServerCommand('rosetta')).resolves.toBeUndefined();
    remove();
  });

  it('is set by one extension per server', () => {
    const remove = registerMcpServerCommand('rosetta', () => '/bin/r');
    expect(() => registerMcpServerCommand('rosetta', () => '/bin/x')).toThrow(
      'The MCP server "rosetta" already has a command',
    );
    remove();
    // Removing twice does not take away a later one.
    const removeLater = registerMcpServerCommand('rosetta', () => '/bin/x');
    remove();
    expect(() => registerMcpServerCommand('rosetta', () => '/bin/y')).toThrow();
    removeLater();
  });
});

import type { MCPServerFileEntry } from '../../../../types/backend';

/**
 * The MCP servers extensions add, next to Studio's built-in ones and the
 * ones the user keeps in `mcp.config.json`. They are part of the list while
 * their extension is on and are never written into the user's file; only
 * whether the user switched one off is kept there.
 */
const servers = new Map<string, MCPServerFileEntry>();

/** Runs when a server is taken back, so its connection can be closed. */
let onRemoved: (serverId: string) => void = () => undefined;

export const setMcpServerRemovedListener = (
  listener: (serverId: string) => void,
): void => {
  onRemoved = listener;
};

/**
 * Adds a server under an id. Returns the function that removes it again.
 * An id that is taken (by a built-in server or another extension) is
 * refused by the caller that knows the built-in ones (`MCPConfigService`).
 */
export const registerMcpServer = (
  serverId: string,
  entry: MCPServerFileEntry,
): (() => void) => {
  if (!serverId.trim()) {
    throw new Error('An MCP server needs an id');
  }
  if (servers.has(serverId)) {
    throw new Error(`There already is an MCP server "${serverId}"`);
  }
  if (entry.transport === 'stdio' ? !entry.command : !entry.url) {
    throw new Error(
      `The MCP server "${serverId}" needs ${
        entry.transport === 'stdio' ? 'a command' : 'a url'
      }`,
    );
  }
  servers.set(serverId, entry);
  return () => {
    if (servers.get(serverId) !== entry) return;
    servers.delete(serverId);
    onRemoved(serverId);
  };
};

/** The servers extensions added, by id. */
export const listRegisteredMcpServers = (): Record<
  string,
  MCPServerFileEntry
> => Object.fromEntries(servers);

export const isRegisteredMcpServer = (serverId: string): boolean =>
  servers.has(serverId);

/**
 * The command a local (stdio) MCP server is started with, when an extension
 * knows better than the server's saved entry: the Rosetta CLI extension
 * says where the installed `rosetta` is.
 */
type CommandResolver = () => Promise<string | undefined> | string | undefined;

const resolvers = new Map<string, CommandResolver>();

/**
 * Sets the resolver of a server id. Returns the function that removes it
 * again. One resolver per server.
 */
export const registerMcpServerCommand = (
  serverId: string,
  resolve: CommandResolver,
): (() => void) => {
  if (resolvers.has(serverId)) {
    throw new Error(`The MCP server "${serverId}" already has a command`);
  }
  resolvers.set(serverId, resolve);
  return () => {
    if (resolvers.get(serverId) === resolve) resolvers.delete(serverId);
  };
};

/** The command an extension gave for a server, or undefined. */
export const resolveMcpServerCommand = async (
  serverId: string,
): Promise<string | undefined> => {
  const command = await resolvers.get(serverId)?.();
  return command || undefined;
};

import { MCPClientManager } from './mcpClientManager';

/**
 * The AI SDK tools of the connected MCP servers, by server. Skips servers
 * that are not currently connected, and those whose tools cannot be listed
 * (no error thrown).
 */
export async function buildMCPToolsetsByServer(
  serverIds?: string[],
): Promise<Record<string, Record<string, any>>> {
  const connectedIds = serverIds
    ? serverIds.filter((id) => MCPClientManager.isConnected(id))
    : MCPClientManager.listConnected();

  const toolsets = await Promise.allSettled(
    connectedIds.map((id) => MCPClientManager.getTools(id)),
  );

  const byServer: Record<string, Record<string, any>> = {};
  toolsets.forEach((result, i) => {
    if (result.status === 'fulfilled') {
      byServer[connectedIds[i]] = result.value;
    } else {
      // eslint-disable-next-line no-console
      console.warn(
        `[buildMCPToolset] Failed to get tools from ${connectedIds[i]}:`,
        result.reason,
      );
    }
  });

  return byServer;
}

/** The tools of several servers as one set; a later server's name wins. */
export const mergeMCPToolsets = (
  byServer: Record<string, Record<string, any>>,
): Record<string, any> => Object.assign({}, ...Object.values(byServer));

/**
 * Builds a merged AI SDK toolset from one or more connected MCP servers.
 * Skips servers that are not currently connected (no error thrown).
 */
export async function buildMCPToolset(
  serverIds?: string[],
): Promise<Record<string, any>> {
  return mergeMCPToolsets(await buildMCPToolsetsByServer(serverIds));
}

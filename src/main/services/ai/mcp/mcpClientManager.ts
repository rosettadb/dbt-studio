import { createMCPClient } from '@ai-sdk/mcp';
import { StdioClientTransport } from '@modelcontextprotocol/sdk/client/stdio.js';
import { resolveMcpServerCommand } from './mcpServerCommands';
import { MCPConfigService } from './mcpConfig.service';
import { setMcpServerRemovedListener } from './mcpServerRegistry';
import type { MCPServerWithStatus } from '../../../../types/backend';

type MCPClientInstance = Awaited<ReturnType<typeof createMCPClient>>;

/** A prompt an MCP server offers. */
export interface MCPPromptInfo {
  name: string;
  description?: string;
  arguments: Array<{ name: string; description?: string; required?: boolean }>;
}

export class MCPClientManager {
  // Long-lived clients — kept open across agent requests, closed on app quit
  private static clients: Map<string, MCPClientInstance> = new Map();

  // What each connected server said its prompts are; asked once per
  // connection.
  private static prompts: Map<string, Promise<MCPPromptInfo[]>> = new Map();

  static async connectServer(
    serverId: string,
  ): Promise<{ ok: boolean; error?: string }> {
    if (MCPClientManager.clients.has(serverId)) {
      return { ok: true };
    }

    const config = await MCPConfigService.load();
    const entry = config.mcpServers[serverId];
    if (!entry) return { ok: false, error: `Unknown MCP server: ${serverId}` };
    if (entry.disabled)
      return { ok: false, error: `Server ${serverId} is disabled` };

    try {
      let client: MCPClientInstance;

      if (entry.transport === 'stdio') {
        // An extension may know where the server's program is (the Rosetta
        // CLI extension, for the `rosetta` server).
        const command =
          (await resolveMcpServerCommand(serverId)) ?? entry.command ?? 'npx';

        // eslint-disable-next-line no-console
        console.log(
          `[MCPClientManager] Spawning ${serverId}: ${command} ${(entry.args ?? []).join(' ')}`,
        );

        const transport = new StdioClientTransport({
          command,
          args: entry.args ?? [],
          env: Object.fromEntries(
            Object.entries({ ...process.env, ...entry.env }).filter(
              (pair): pair is [string, string] => pair[1] !== undefined,
            ),
          ),
        });
        client = await createMCPClient({ transport });
      } else {
        client = await createMCPClient({
          transport: {
            type: entry.transport as any,
            url: entry.url!,
            ...(entry.headers ? { headers: entry.headers } : {}),
          },
        });
      }

      MCPClientManager.clients.set(serverId, client);
      return { ok: true };
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error(`[MCPClientManager] Failed to connect ${serverId}:`, error);
      return {
        ok: false,
        error: error instanceof Error ? error.message : 'Unknown error',
      };
    }
  }

  static async getTools(serverId: string): Promise<Record<string, any>> {
    const client = MCPClientManager.clients.get(serverId);
    if (!client) throw new Error(`MCP server not connected: ${serverId}`);
    return client.tools();
  }

  /**
   * The prompts a connected server offers. Empty for a server that is not
   * connected, has none, or does not know prompts at all.
   */
  static async listPrompts(serverId: string): Promise<MCPPromptInfo[]> {
    const client = MCPClientManager.clients.get(serverId);
    if (!client) return [];
    let listed = MCPClientManager.prompts.get(serverId);
    if (!listed) {
      listed = client
        .experimental_listPrompts()
        .then((result) =>
          (result.prompts ?? []).map((prompt: any) => ({
            name: String(prompt.name),
            description: prompt.description,
            arguments: Array.isArray(prompt.arguments) ? prompt.arguments : [],
          })),
        )
        .catch(() => []);
      MCPClientManager.prompts.set(serverId, listed);
    }
    return listed;
  }

  /** A prompt of a connected server, filled in, as one text. */
  static async getPrompt(
    serverId: string,
    name: string,
    args: Record<string, string>,
  ): Promise<string> {
    const client = MCPClientManager.clients.get(serverId);
    if (!client) throw new Error(`MCP server not connected: ${serverId}`);
    const result = await client.experimental_getPrompt({
      name,
      arguments: args,
    });
    return (result.messages ?? [])
      .map((message: any) => {
        const { content } = message;
        if (content?.type === 'text') return content.text as string;
        if (content?.type === 'resource' && content.resource?.text) {
          return content.resource.text as string;
        }
        return '';
      })
      .filter(Boolean)
      .join('\n\n');
  }

  static async listServersWithStatus(): Promise<MCPServerWithStatus[]> {
    const config = await MCPConfigService.load();
    return Object.entries(config.mcpServers).map(([id, entry]) => ({
      id,
      ...entry,
      connected: MCPClientManager.clients.has(id),
      isBuiltIn: MCPConfigService.isBuiltIn(id),
    }));
  }

  static listConnected(): string[] {
    return Array.from(MCPClientManager.clients.keys());
  }

  static isConnected(serverId: string): boolean {
    return MCPClientManager.clients.has(serverId);
  }

  static async disconnectServer(serverId: string): Promise<void> {
    const client = MCPClientManager.clients.get(serverId);
    if (client) {
      try {
        await client.close();
      } catch (_e) {
        // Ignored
      }
      MCPClientManager.clients.delete(serverId);
    }
    MCPClientManager.prompts.delete(serverId);
  }

  static async disconnectAll(): Promise<void> {
    await Promise.allSettled(
      Array.from(MCPClientManager.clients.keys()).map((id) =>
        MCPClientManager.disconnectServer(id),
      ),
    );
  }
}

// A server an extension takes back (the extension was switched off) is
// disconnected.
setMcpServerRemovedListener((serverId) => {
  MCPClientManager.disconnectServer(serverId).catch(() => undefined);
});

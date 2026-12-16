import fs from 'fs-extra';
import path from 'path';
import { app } from 'electron';
import type {
  MCPFileConfig,
  MCPServerFileEntry,
} from '../../../../types/backend';
import {
  isRegisteredMcpServer,
  listRegisteredMcpServers,
} from './mcpServerRegistry';

/**
 * `mcp.config.json` as it is on disk: the user's servers, and what the user
 * chose for the servers of extensions (which are not written into it).
 */
interface MCPConfigFile extends MCPFileConfig {
  extensionServers?: Record<string, { disabled?: boolean }>;
}

const BUILT_IN_SERVERS: Record<string, MCPServerFileEntry> = {
  rosetta: {
    name: 'Rosetta CLI',
    description: 'Rosetta CLI documentation and source code reference',
    disabled: false,
    transport: 'http',
    url: 'https://gitmcp.io/rosettadb/rosetta',
  },
  'dbt-core': {
    name: 'dbt Core',
    description: 'dbt-labs/dbt-core documentation and source code reference',
    disabled: false,
    transport: 'http',
    url: 'https://gitmcp.io/dbt-labs/dbt-core',
  },
  duckdb: {
    name: 'DuckDB',
    description: 'DuckDB documentation and source code reference',
    disabled: false,
    transport: 'http',
    url: 'https://gitmcp.io/duckdb/duckdb',
  },
  ducklake: {
    name: 'DuckLake',
    description: 'DuckLake data lakehouse format documentation and source code',
    disabled: false,
    transport: 'http',
    url: 'https://gitmcp.io/duckdb/ducklake',
  },
};

export class MCPConfigService {
  private static get filePath() {
    return path.join(app.getPath('userData'), 'mcp.config.json');
  }

  static async load(): Promise<MCPFileConfig> {
    try {
      if (!fs.existsSync(this.filePath)) {
        const defaults: MCPFileConfig = { mcpServers: { ...BUILT_IN_SERVERS } };
        await fs.writeJson(this.filePath, defaults, { spaces: 2 });
        return {
          mcpServers: { ...defaults.mcpServers, ...this.extensionServers() },
        };
      }
      const raw: MCPConfigFile = await fs.readJson(this.filePath);
      // Built-ins always win over stale user overrides — user can only customise non-built-in servers
      const merged: MCPFileConfig = {
        mcpServers: {
          ...raw.mcpServers,
          ...BUILT_IN_SERVERS, // built-ins always override stale file entries
          ...this.extensionServers(raw),
        },
      };
      return merged;
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[MCPConfigService] Failed to load config:', error);
      return {
        mcpServers: { ...BUILT_IN_SERVERS, ...this.extensionServers() },
      };
    }
  }

  /**
   * The servers of extensions, each switched off when the user chose so.
   * An id a built-in server has stays the built-in server's.
   */
  private static extensionServers(
    file?: MCPConfigFile,
  ): Record<string, MCPServerFileEntry> {
    return Object.fromEntries(
      Object.entries(listRegisteredMcpServers())
        .filter(([id]) => !(id in BUILT_IN_SERVERS))
        .map(([id, entry]) => [
          id,
          {
            ...entry,
            disabled: file?.extensionServers?.[id]?.disabled ?? entry.disabled,
          },
        ]),
    );
  }

  static async save(config: MCPFileConfig): Promise<void> {
    try {
      // The servers of extensions are not the user's to keep: only whether
      // each is switched off goes into the file, next to what is there for
      // extensions that are off right now.
      const existing: MCPConfigFile = fs.existsSync(this.filePath)
        ? await fs.readJson(this.filePath).catch(() => ({ mcpServers: {} }))
        : { mcpServers: {} };
      const registered = listRegisteredMcpServers();
      const extensionServers = { ...(existing.extensionServers ?? {}) };
      const mcpServers: Record<string, MCPServerFileEntry> = {};
      Object.entries(config.mcpServers ?? {}).forEach(([id, entry]) => {
        if (id in registered && !(id in BUILT_IN_SERVERS)) {
          extensionServers[id] = { disabled: !!entry.disabled };
        } else {
          mcpServers[id] = entry;
        }
      });
      const file: MCPConfigFile = {
        mcpServers,
        ...(Object.keys(extensionServers).length > 0
          ? { extensionServers }
          : {}),
      };
      await fs.writeJson(this.filePath, file, { spaces: 2 });
    } catch (error) {
      // eslint-disable-next-line no-console
      console.error('[MCPConfigService] Failed to save config:', error);
      throw error;
    }
  }

  static async addServer(
    id: string,
    entry: MCPServerFileEntry,
  ): Promise<MCPFileConfig> {
    const config = await this.load();
    config.mcpServers[id] = entry;
    await this.save(config);
    return config;
  }

  static async removeServer(id: string): Promise<MCPFileConfig> {
    const config = await this.load();
    delete config.mcpServers[id];
    await this.save(config);
    return config;
  }

  static async toggleServer(
    id: string,
    disabled: boolean,
  ): Promise<MCPFileConfig> {
    const config = await this.load();
    if (config.mcpServers[id]) {
      config.mcpServers[id].disabled = disabled;
    }
    await this.save(config);
    return config;
  }

  static async getFilePath(): Promise<string> {
    return this.filePath;
  }

  /** A server the user cannot edit or remove: Studio's, or an extension's. */
  static isBuiltIn(id: string): boolean {
    return id in BUILT_IN_SERVERS || isRegisteredMcpServer(id);
  }
}

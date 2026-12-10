import fs from 'fs';
import path from 'path';
import yaml from 'js-yaml';
import {
  getDbtConnector,
  requireDbtConnector,
} from '../../../../extensionApi/studioMain/dbtConnectors';
import SettingsService from '../../../../extensionApi/studioMain/settingsService';
import type {
  ConnectionInput,
  Project,
  RosettaConnection,
} from '../../../../extensionApi/studioMain/types';

// A project's `rosetta/main.conf`, which tells the Rosetta CLI how to reach
// the project's database: written from the project's connection, kept in
// step when the connection is edited, and read back. What goes into it for
// a kind of database is that database's own (its JDBC URL); a secret is
// always a `${db-<field>-<name>}` reference, never a value.

const dbtConnectorOrThrow = (connection: ConnectionInput) => {
  const connector = getDbtConnector(connection.type);
  if (!connector) {
    throw new Error(`Unsupported connection type: ${connection.type}`);
  }
  return connector;
};

/** Error thrown when partial update fails */
export class MainConfUpdateError extends Error {
  constructor(
    message: string,
    public readonly filePath: string,
    public readonly cause?: Error,
  ) {
    super(message);
    this.name = 'PartialUpdateError';
  }
}

/** Copies Studio's main.conf template into a project that has none. */
export async function copyRosettaMainConf(projectPath: string) {
  const templatePath = (await SettingsService.loadSettings())
    .sampleRosettaMainConf;
  fs.cpSync(templatePath, path.join(projectPath, 'rosetta', 'main.conf'));
}

/** The whole main.conf of a project named `projectName` on `connection`. */
export async function generateRosettaYml(
  connection: ConnectionInput,
  projectName: string,
): Promise<string> {
  const connector = requireDbtConnector(
    connection.type,
    'Unsupported connection type!',
  );
  const yamlData: {
    connections: RosettaConnection[];
    openai_api_key?: string;
  } = {
    openai_api_key: `\${openai-api-key}`,
    connections: [
      (await connector.toMainConfEntry(
        connection,
        projectName,
      )) as unknown as RosettaConnection,
    ],
  };
  return yaml.dump(yamlData);
}

export async function generateJdbcUrl(conn: ConnectionInput): Promise<string> {
  return requireDbtConnector(
    conn.type,
    'Unsupported connection type!',
  ).toJdbcUrl(conn);
}

/** The connection as a project's `rosettaConnection`. */
export function toRosettaConnection(
  connection: ConnectionInput,
  project: Project,
): RosettaConnection {
  return requireDbtConnector(
    connection.type,
    'Unsupported connection type!',
  ).toRosettaConnection(connection, project);
}

/**
 * Parse main.conf file and extract Rosetta connection information
 */
export async function parseMainConf(
  mainConfPath: string,
): Promise<RosettaConnection | null> {
  try {
    const mainConfContent = await fs.promises.readFile(mainConfPath, 'utf8');
    const mainConfData = yaml.load(mainConfContent) as any;

    const connections = mainConfData?.connections;
    if (
      !connections ||
      !Array.isArray(connections) ||
      connections.length === 0
    ) {
      return null;
    }

    // Return the first connection
    const connection = connections[0];
    return {
      name: connection.name,
      dbType: connection.dbType,
      databaseName: connection.databaseName,
      schemaName: connection.schemaName,
      url: connection.url,
      userName: connection.userName,
      password: connection.password,
    };
  } catch (error) {
    return null;
  }
}

/**
 * Partially updates main.conf by preserving custom fields
 *
 * @param projectPath - Path to the dbt project
 * @param projectName - Name of the project
 * @param connection - Connection details to update
 * @throws MainConfUpdateError if file doesn't exist or cannot be parsed
 */
export async function updateMainConf(
  projectPath: string,
  projectName: string,
  connection: ConnectionInput,
): Promise<void> {
  if (getDbtConnector(connection.type)?.supportsPartialUpdate === false) {
    return;
  }
  const mainConfPath = path.join(projectPath, 'rosetta', 'main.conf');

  // Check if file exists
  if (!fs.existsSync(mainConfPath)) {
    throw new MainConfUpdateError(
      `main.conf not found at ${mainConfPath}. The file may have been deleted. Please reconfigure the connection to regenerate it.`,
      mainConfPath,
    );
  }

  try {
    // Read and parse existing file
    const existingContent = await fs.promises.readFile(mainConfPath, 'utf8');
    const mainConf = yaml.load(existingContent) as any;

    if (!mainConf || typeof mainConf !== 'object') {
      throw new MainConfUpdateError(
        `main.conf has invalid structure. Expected object, got ${typeof mainConf}`,
        mainConfPath,
      );
    }

    // Ensure connections array exists
    if (!mainConf.connections || !Array.isArray(mainConf.connections)) {
      mainConf.connections = [];
    }

    // Find the connection entry for this project (by name)
    let connectionEntry = mainConf.connections.find(
      (conn: any) => conn.name === projectName,
    );

    if (!connectionEntry) {
      // Create new connection entry if it doesn't exist
      connectionEntry = { name: projectName };
      mainConf.connections.push(connectionEntry);
    }

    const connector = dbtConnectorOrThrow(connection);
    const entry = await connector.mainConfPatch(connection, projectName);

    // Update connection fields (preserve other custom fields in connectionEntry)
    connectionEntry.databaseName = entry.databaseName;
    connectionEntry.schemaName = entry.schemaName;
    connectionEntry.dbType = entry.dbType;
    connectionEntry.url = entry.url;

    // Credentials: set what the connection uses, remove what it doesn't.
    ['userName', 'password', 'authenticator'].forEach((key) => {
      if (key in entry) {
        connectionEntry[key] = entry[key];
      } else {
        delete connectionEntry[key];
      }
    });

    connector.mainConfKeysToRemove(connection).forEach((key) => {
      delete connectionEntry[key];
    });

    // Write back to file
    const updatedContent = yaml.dump(mainConf, {
      indent: 2,
      lineWidth: -1,
      noRefs: true,
    });

    await fs.promises.writeFile(mainConfPath, updatedContent, 'utf8');
  } catch (error) {
    if (error instanceof MainConfUpdateError) {
      throw error;
    }

    throw new MainConfUpdateError(
      `Failed to parse or update main.conf: ${error instanceof Error ? error.message : 'Unknown error'}`,
      mainConfPath,
      error instanceof Error ? error : undefined,
    );
  }
}

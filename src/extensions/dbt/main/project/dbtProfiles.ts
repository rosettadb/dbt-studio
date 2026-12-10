import fs from 'fs';
import path from 'path';
import yaml from 'js-yaml';
import {
  dbtConnectorForAdapter,
  getDbtConnector,
  requireDbtConnector,
  type DBTConnection,
} from '../../../../extensionApi/studioMain/dbtConnectors';
import type { ConnectionInput } from '../../../../extensionApi/studioMain/types';

// A dbt project's profiles.yml: written from the project's connection, kept
// in step when the connection is edited, and read back when a project comes
// from outside Studio. What goes into it for a kind of database is that
// database's own (its dbt connector); a secret is always a reference to an
// environment variable, never a value.

const dbtConnectorOrThrow = (connection: ConnectionInput) => {
  const connector = getDbtConnector(connection.type);
  if (!connector) {
    throw new Error(`Unsupported connection type: ${connection.type}`);
  }
  return connector;
};

/** The whole profiles.yml of a project named `name` on `connection`. */
export async function generateProfilesYml(
  name: string,
  connection: ConnectionInput,
): Promise<string> {
  const profileConfig = {
    [name]: {
      target: 'dev',
      outputs: {
        dev: await requireDbtConnector(
          connection.type,
          'Unsupported connection type!',
        ).toProfileOutput(connection),
      },
    },
  };

  return yaml.dump(profileConfig);
}

/** The connection as a project's `dbtConnection`. */
export function toDbtConnection(conn: ConnectionInput): DBTConnection {
  return requireDbtConnector(
    conn.type,
    `Unsupported connection type: ${(conn as ConnectionInput).type}`,
  ).toDbtConnection(conn);
}

/**
 * Resolves a profiles.yml value of the exact form `{{ env_var("NAME") }}`
 * (as written by generateProfilesYml) from process.env. Any other value,
 * or a placeholder whose variable is not set, is returned unchanged.
 */
function resolveExactEnvVar(value: unknown): unknown {
  if (typeof value !== 'string') return value;
  const match = value.match(
    /^\s*\{\{\s*env_var\(\s*["']([^"']+)["']\s*\)\s*\}\}\s*$/,
  );
  if (!match) return value;
  return process.env[match[1]] ?? value;
}

/**
 * Parse profiles.yml file and extract DBT connection information
 */
export async function parseProfilesYml(
  profilesPath: string,
): Promise<DBTConnection | null> {
  try {
    const profilesContent = await fs.promises.readFile(profilesPath, 'utf8');
    const profilesData = yaml.load(profilesContent) as any;

    // Find the first profile (excluding 'config')
    const profileNames = Object.keys(profilesData).filter(
      (key) => key !== 'config',
    );
    if (profileNames.length === 0) return null;

    const profile = profilesData[profileNames[0]];
    const devOutput = profile?.outputs?.dev;

    if (!devOutput || !devOutput.type) return null;

    const connector = dbtConnectorForAdapter(devOutput.type);
    return connector
      ? connector.fromProfileOutput(devOutput, {
          profilesPath,
          resolveEnvVar: (value) => resolveExactEnvVar(value),
        })
      : null;
  } catch (error) {
    return null;
  }
}

/**
 * Maps a DBTConnection to a ConnectionInput
 * @param dbtConnection - The DBT connection configuration
 * @param connectionName - Name for the connection (since DBT connections don't have names)
 * @returns ConnectionInput or null if mapping fails
 */
export function mapDBTConnectionToConnectionInput(
  dbtConnection: DBTConnection,
  connectionName: string = 'DBT Connection',
): ConnectionInput | null {
  try {
    return (
      dbtConnectorForAdapter(dbtConnection.type)?.toConnectionInput(
        dbtConnection,
        connectionName,
      ) ?? null
    );
  } catch (error) {
    return null;
  }
}

/**
 * Error thrown when partial update fails
 */
export class PartialUpdateError extends Error {
  constructor(
    message: string,
    public readonly filePath: string,
    public readonly cause?: Error,
  ) {
    super(message);
    this.name = 'PartialUpdateError';
  }
}

/**
 * Partially updates profiles.yml by preserving custom fields
 *
 * @param projectPath - Path to the dbt project
 * @param projectName - Name of the project
 * @param connection - Connection details to update
 * @throws PartialUpdateError if file doesn't exist or cannot be parsed
 */
export async function updateProfilesYml(
  projectPath: string,
  projectName: string,
  connection: ConnectionInput,
): Promise<void> {
  const profilesPath = path.join(projectPath, 'profiles.yml');

  // Check if file exists
  if (!fs.existsSync(profilesPath)) {
    throw new PartialUpdateError(
      `profiles.yml not found at ${profilesPath}. The file may have been deleted. Please reconfigure the connection to regenerate it.`,
      profilesPath,
    );
  }

  try {
    // Read and parse existing file
    const existingContent = await fs.promises.readFile(profilesPath, 'utf8');
    const profiles = yaml.load(existingContent) as any;

    if (!profiles || typeof profiles !== 'object') {
      throw new PartialUpdateError(
        `profiles.yml has invalid structure. Expected object, got ${typeof profiles}`,
        profilesPath,
      );
    }

    // Ensure project profile exists
    if (!profiles[projectName]) {
      profiles[projectName] = {
        target: 'dev',
        outputs: {},
      };
    }

    // Ensure outputs.dev exists
    if (!profiles[projectName].outputs) {
      profiles[projectName].outputs = {};
    }

    if (!profiles[projectName].outputs.dev) {
      profiles[projectName].outputs.dev = {};
    }

    const connector = dbtConnectorOrThrow(connection);
    const newFields = await connector.profilePatch(connection);

    // Merge new fields into existing dev output, preserving custom fields
    profiles[projectName].outputs.dev = {
      ...profiles[projectName].outputs.dev, // Keep existing custom fields
      ...newFields, // Override with new connection fields
    };

    // Keys the merge would keep but the connection no longer uses (Snowflake auth switch).
    connector.profileKeysToRemove(connection).forEach((key) => {
      delete profiles[projectName].outputs.dev[key];
    });

    // Write back to file
    const updatedContent = yaml.dump(profiles, {
      indent: 2,
      lineWidth: -1, // Don't wrap lines
      noRefs: true, // Don't use anchors/aliases
    });

    await fs.promises.writeFile(profilesPath, updatedContent, 'utf8');
  } catch (error) {
    if (error instanceof PartialUpdateError) {
      throw error;
    }

    throw new PartialUpdateError(
      `Failed to parse or update profiles.yml: ${error instanceof Error ? error.message : 'Unknown error'}`,
      profilesPath,
      error instanceof Error ? error : undefined,
    );
  }
}

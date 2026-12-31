import type { RosettaCliCapabilities } from '../../../extensionApi/rosettaCli';
import type {
  TransferAvailability,
  TransferEndpoint,
  TransferEndpointRole,
  TransferEndpoints,
  TransferPairSupport,
} from '../shared/transferTypes';

// What can be transferred: the answer of the installed Rosetta CLI
// (`rosetta capabilities`) put together with what Studio can tell the CLI
// about each saved connection. Nothing here is a list of databases kept in
// Studio: a CLI that learns a database offers it without a change here.

/** The CLI options the Transfer screen is built on. All came with 3.0.0. */
const NEEDED_FEATURES: Array<[feature: string, what: string]> = [
  ['transfer', 'the transfer command'],
  ['transferProgressJson', 'progress output (transfer --progress-json)'],
  ['applySafeMode', 'safe mode (apply --safe-mode)'],
  ['applyDryRun', 'a preview of the changes (apply --dry-run)'],
];

/**
 * DuckDB files Studio works with are made by the DuckDB 1.x that Studio
 * ships, and a file DuckDB 2.x creates cannot be opened by 1.x. A CLI that
 * has both drivers is told to use the 1.x one for Studio's connections.
 */
const DUCKDB_1_DRIVER = 'duckdb_jdbc-1';

export const availabilityOf = (
  capabilities: RosettaCliCapabilities | null,
  installed: boolean,
): TransferAvailability => {
  if (!installed) {
    return { available: false, reason: 'The Rosetta CLI is not installed.' };
  }
  if (!capabilities) {
    return {
      available: false,
      reason:
        'The installed Rosetta CLI cannot say what it supports. Transfer needs Rosetta CLI 3.0.0 or later.',
    };
  }
  const missing = NEEDED_FEATURES.filter(
    ([feature]) => capabilities.features?.[feature] !== true,
  );
  if (missing.length > 0) {
    return {
      available: false,
      cliVersion: capabilities.version,
      reason: `The installed Rosetta CLI (${capabilities.version}) has no ${missing
        .map(([, what]) => what)
        .join(', ')}.`,
    };
  }
  if ((capabilities.transfer?.pairs ?? []).length === 0) {
    return {
      available: false,
      cliVersion: capabilities.version,
      reason:
        'The installed Rosetta CLI lists no databases it can transfer between.',
    };
  }
  return { available: true, cliVersion: capabilities.version };
};

/** A saved connection, with what Studio can tell the CLI about it. */
export interface TransferConnection {
  connectionId: string;
  name: string;
  type: string;
  /** How its kind is called in messages (`PostgreSQL`). */
  label: string;
  /** Whether Studio can write a CLI config entry for it. */
  support: { supported: true } | { supported: false; reason: string };
}

const allowed: TransferEndpointRole = { allowed: true };
const refused = (reason: string): TransferEndpointRole => ({
  allowed: false,
  reason,
});

/**
 * Every saved connection with the sides it can be of a transfer, and which
 * kinds of database can be copied into which.
 */
export const endpointsOf = (
  connections: TransferConnection[],
  capabilities: RosettaCliCapabilities,
): TransferEndpoints => {
  const cliPairs = capabilities.transfer?.pairs ?? [];
  const sources = new Set(cliPairs.map((pair) => pair.source));
  const targets = new Set(cliPairs.map((pair) => pair.target));

  const endpoints = connections.map((connection): TransferEndpoint => {
    const { connectionId, name, type, label, support } = connection;
    if (!support.supported) {
      const role = refused(support.reason);
      return { connectionId, name, type, source: role, target: role };
    }
    const known = Boolean(capabilities.databases?.[type]);
    const unknown = refused(
      `The installed Rosetta CLI does not know ${label} databases.`,
    );
    return {
      connectionId,
      name,
      type,
      // eslint-disable-next-line no-nested-ternary
      source: !known
        ? unknown
        : sources.has(type)
          ? allowed
          : refused(
              `The Rosetta CLI cannot translate ${label} tables for another database yet, so ${label} cannot be a source.`,
            ),
      // eslint-disable-next-line no-nested-ternary
      target: !known
        ? unknown
        : targets.has(type)
          ? allowed
          : refused(
              `The Rosetta CLI cannot create tables in ${label} yet, so ${label} cannot be a target.`,
            ),
    };
  });

  const labelOf = new Map(connections.map((c) => [c.type, c.label]));
  const types = Array.from(new Set(endpoints.map((endpoint) => endpoint.type)));
  const pairs: Record<string, Record<string, TransferPairSupport>> = {};
  types.forEach((source) => {
    pairs[source] = {};
    types.forEach((target) => {
      const pair = cliPairs.find(
        (candidate) =>
          candidate.source === source && candidate.target === target,
      );
      pairs[source][target] = pair
        ? { allowed: true, verified: pair.verified === true }
        : {
            allowed: false,
            verified: false,
            reason: `The Rosetta CLI cannot translate ${labelOf.get(source) ?? source} tables into ${labelOf.get(target) ?? target} tables yet.`,
          };
    });
  });
  return { endpoints, pairs };
};

/**
 * The CLI driver a Studio connection asks for, when the CLI has to be told:
 * the 1.x DuckDB driver for a DuckDB file, when the CLI has it installed.
 */
export const driverFor = (
  type: string,
  capabilities: RosettaCliCapabilities,
): string | undefined => {
  if (type !== 'duckdb') return undefined;
  if (capabilities.features?.connectionDriver !== true) return undefined;
  const installed = capabilities.driversFolder?.installed ?? [];
  return installed.some((name) =>
    name.toLowerCase().startsWith(`${DUCKDB_1_DRIVER}.`),
  )
    ? DUCKDB_1_DRIVER
    : undefined;
};

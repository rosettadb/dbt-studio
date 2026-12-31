import { registerDescriptor } from '../registry.shared';
import {
  Connection,
  type MainConfEntry,
  type QueryContext,
  type RosettaConfContext,
  type RosettaSupport,
  type TestResult,
} from './Connection.main';
import type { ConnectionDescriptor } from './descriptor.shared';
import type { AgentHintContext } from './agentHints.main';
import type { QueryResponseType, Table } from '../../types/backend';
import { DefinedDbtConnector } from './DefinedDbtConnector.main';
import {
  DBT_INTEGRATION_ID,
  ROSETTA_INTEGRATION_ID,
  type DbtIntegration,
  type RosettaIntegration,
} from './integrations.shared';

/**
 * The databases that can be used in this run: Studio's own and the ones
 * extensions added. Every lookup below reads this.
 */
const registeredConnectors = new Map<string, Connection<any>>();

/**
 * Adds a database. Studio's own connectors and those of extensions come in
 * through this one call. Returns the function that takes it out again (and
 * disposes it). A type that is already taken is refused.
 */
export function registerConnector(connector: Connection<any>): () => void {
  const { type } = connector;
  if (registeredConnectors.has(type)) {
    throw new Error(`Connection type "${type}" is already registered`);
  }
  const removeDescriptor = registerDescriptor(connector.descriptor);
  registeredConnectors.set(type, connector);
  return () => {
    if (registeredConnectors.get(type) !== connector) return;
    registeredConnectors.delete(type);
    removeDescriptor();
    connector.dispose();
  };
}

/** Every database that can be used, Studio's own first. */
export const listConnectors = (): Connection<any>[] =>
  Array.from(registeredConnectors.values());

/**
 * A database written as a plain object, for code that cannot extend
 * `Connection` (an installed extension is loaded at run time and has no
 * access to Studio's classes). What is left out gets the default.
 */
export type ConnectionDefinition<Conn = any> = {
  descriptor: ConnectionDescriptor<string, Conn>;
  /** Throws with a message for the user when the settings are not usable. */
  validate: (conn: Conn) => Promise<void> | void;
  test: (conn: Conn) => Promise<TestResult> | TestResult;
  query: (
    conn: Conn,
    sql: string,
    ctx: QueryContext,
  ) => Promise<QueryResponseType>;
  extractSchema: (conn: Conn) => Promise<{ tables: Table[] }>;
  /** Whether two saved connections point at the same database. Default: every setting but the name is equal. */
  sameTarget?: (a: Conn, b: Conn) => boolean;
  /** Base for a generated connection name. Default: the connection's name. */
  nameHint?: (conn: Conn) => string;
  /** The "## Dialect Specifics" text for the AI agents. Default: the general one. */
  agentHint?: (ctx: AgentHintContext) => string;
  /** Run `validate` before a new connection is saved. Default: false. */
  validatesOnSave?: boolean;
  /** Clean-up when the database is taken out or Studio quits. */
  dispose?: () => void;
  /**
   * What the database declares for other extensions, keyed by extension
   * id. Under `rosetta.dbt`: how a dbt project uses it (its dbt adapter and
   * its profiles.yml), which makes it a connection dbt projects accept.
   * Under `rosetta.rosetta-cli`: its JDBC URL for the Rosetta CLI.
   */
  integrations?: Readonly<Record<string, unknown>>;
};

// A connection's settings, without its name, in a stable order.
const withoutName = (conn: Record<string, unknown>): string =>
  JSON.stringify(
    Object.keys(conn ?? {})
      .filter((key) => key !== 'name')
      .sort()
      .map((key) => [key, conn[key]]),
  );

class DefinedConnector extends Connection<any> {
  readonly descriptor: ConnectionDescriptor<any, any>;

  readonly validatesOnSave: boolean;

  readonly integrations: Readonly<Record<string, unknown>>;

  private readonly definition: ConnectionDefinition;

  /** Its Rosetta block; undefined when it declares none. */
  rosetta: RosettaIntegration | undefined;

  constructor(definition: ConnectionDefinition) {
    super();
    const type = definition?.descriptor?.type;
    (['validate', 'test', 'query', 'extractSchema'] as const).forEach(
      (name) => {
        if (typeof definition?.[name] !== 'function') {
          throw new Error(`Connection "${type}" needs a \`${name}\` function`);
        }
      },
    );
    this.definition = definition;
    this.descriptor = definition.descriptor;
    this.validatesOnSave = definition.validatesOnSave === true;
    this.integrations = definition.integrations ?? {};
  }

  async validate(conn: any): Promise<void> {
    await this.definition.validate(conn);
  }

  async test(conn: any): Promise<TestResult> {
    return this.definition.test(conn);
  }

  async query(
    conn: any,
    sql: string,
    ctx: QueryContext,
  ): Promise<QueryResponseType> {
    return this.definition.query(conn, sql, ctx);
  }

  async extractSchema(conn: any): Promise<{ tables: Table[] }> {
    return this.definition.extractSchema(conn);
  }

  sameTarget(a: any, b: any): boolean {
    return this.definition.sameTarget
      ? this.definition.sameTarget(a, b)
      : withoutName(a) === withoutName(b);
  }

  nameHint(conn: any): string {
    return this.definition.nameHint?.(conn) ?? conn.name;
  }

  /** Reachable by the Rosetta CLI when it declared its JDBC URL. */
  rosettaSupport(conn: any): RosettaSupport {
    return this.rosetta ? { supported: true } : super.rosettaSupport(conn);
  }

  /**
   * The entry of a database that declared only its JDBC URL: the usual
   * names and the user and password as references.
   */
  async rosettaConfEntry(
    conn: any,
    entryName: string,
    ctx: RosettaConfContext,
  ): Promise<MainConfEntry> {
    if (!this.rosetta) return super.rosettaConfEntry(conn, entryName, ctx);
    const ref = (field: string) => `\${db-${field}-${conn.name}}`;
    return {
      name: entryName,
      databaseName: conn.database ?? '',
      schemaName: conn.schema ?? '',
      dbType: this.type,
      url: this.rosetta.toJdbcUrl(conn, { ref }),
      userName: ref('user'),
      password: ref('password'),
    };
  }

  agentHint(ctx: AgentHintContext): string {
    return this.definition.agentHint?.(ctx) ?? super.agentHint(ctx);
  }

  dispose(): void {
    this.definition.dispose?.();
  }
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value);

/** The dbt block of a definition, checked; undefined when it has none. */
const dbtIntegrationOf = (
  definition: ConnectionDefinition,
): DbtIntegration | undefined => {
  const block = definition.integrations?.[DBT_INTEGRATION_ID];
  if (block === undefined) return undefined;
  const type = definition?.descriptor?.type;
  if (
    !isRecord(block) ||
    typeof block.adapterType !== 'string' ||
    !block.adapterType.trim() ||
    typeof block.toProfileOutput !== 'function'
  ) {
    throw new Error(
      `Connection "${type}": its dbt support needs an \`adapterType\` and a \`toProfileOutput\` function`,
    );
  }
  return block as unknown as DbtIntegration;
};

const rosettaIntegrationOf = (
  definition: ConnectionDefinition,
): RosettaIntegration | undefined => {
  const block = definition.integrations?.[ROSETTA_INTEGRATION_ID];
  if (block === undefined) return undefined;
  if (!isRecord(block) || typeof block.toJdbcUrl !== 'function') {
    throw new Error(
      `Connection "${definition?.descriptor?.type}": its Rosetta support needs a \`toJdbcUrl\` function`,
    );
  }
  return block as unknown as RosettaIntegration;
};

/**
 * The connector for a database written as a plain object. One that declares
 * dbt support is a dbt connector.
 */
export const connectorFromDefinition = (
  definition: ConnectionDefinition,
): Connection<any> => {
  const dbt = dbtIntegrationOf(definition);
  // Checked also without dbt support, so a wrong block is reported.
  const rosetta = rosettaIntegrationOf(definition);
  const plain = new DefinedConnector(definition);
  if (dbt) return new DefinedDbtConnector(plain, dbt, rosetta);
  // Without dbt the Rosetta CLI can still reach it (data transfer).
  plain.rosetta = rosetta;
  return plain;
};

/** Exact type. Unknown or removed types (a legacy 'db2' row) return undefined. */
export function getConnector(
  type: string | undefined,
): Connection<any> | undefined {
  return type ? registeredConnectors.get(type) : undefined;
}

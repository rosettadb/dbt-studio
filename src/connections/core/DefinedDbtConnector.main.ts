import {
  Connection,
  type QueryContext,
  type TestResult,
} from './Connection.main';
import { ConnectionDbt } from './ConnectionDbt.main';
import type { ConnectionDescriptor } from './descriptor.shared';
import type { AgentHintContext } from './agentHints.main';
import type { DbtIntegration, RosettaIntegration } from './integrations.shared';
import type { QueryResponseType, Table } from '../../types/backend';

/**
 * A database written as a plain object that declares dbt support: a dbt
 * connector whose profiles.yml and Rosetta files come from what it
 * declared, so dbt projects use it the way they use Studio's own.
 */
export class DefinedDbtConnector extends ConnectionDbt<any, any> {
  readonly descriptor: ConnectionDescriptor<any, any>;

  readonly validatesOnSave: boolean;

  readonly dbtAdapterType: string;

  readonly integrations: Readonly<Record<string, unknown>>;

  private readonly plain: Connection<any>;

  private readonly dbt: DbtIntegration;

  private readonly rosetta: RosettaIntegration | undefined;

  /** `plain` is the connector of the same definition without dbt. */
  constructor(
    plain: Connection<any>,
    dbt: DbtIntegration,
    rosetta: RosettaIntegration | undefined,
  ) {
    super();
    this.plain = plain;
    this.descriptor = plain.descriptor;
    this.validatesOnSave = plain.validatesOnSave;
    this.integrations = plain.integrations;
    this.dbt = dbt;
    this.dbtAdapterType = dbt.adapterType;
    this.rosetta = rosetta;
  }

  validate(conn: any): Promise<void> {
    return this.plain.validate(conn);
  }

  test(conn: any): Promise<TestResult> {
    return this.plain.test(conn);
  }

  query(conn: any, sql: string, ctx: QueryContext): Promise<QueryResponseType> {
    return this.plain.query(conn, sql, ctx);
  }

  extractSchema(conn: any): Promise<{ tables: Table[] }> {
    return this.plain.extractSchema(conn);
  }

  sameTarget(a: any, b: any): boolean {
    return this.plain.sameTarget(a, b);
  }

  nameHint(conn: any): string {
    return this.plain.nameHint(conn);
  }

  agentHint(ctx: AgentHintContext): string {
    return this.plain.agentHint(ctx);
  }

  dispose(): void {
    this.plain.dispose();
  }

  /** The dbt connection of a project: the saved settings, without the name. */
  toDbtConnection(conn: any): any {
    const settings = { ...conn, type: this.type };
    delete settings.name;
    return settings;
  }

  async toProfileOutput(conn: any): Promise<Record<string, unknown>> {
    return this.dbt.toProfileOutput(conn, {
      env: (field) => this.profileRef(conn, field),
      envInt: (field) => this.profileRefInt(conn, field),
    });
  }

  fromProfileOutput(output: Record<string, any>, ctx: any): any {
    const settings = this.dbt.fromProfileOutput?.(output, ctx);
    return settings ? { ...settings, type: this.type } : null;
  }

  toConnectionInput(dbt: any, name: string): any {
    return { ...dbt, type: this.type, name };
  }

  /** Empty when the database declares no Rosetta support. */
  toJdbcUrl(conn: any): string {
    return (
      this.rosetta?.toJdbcUrl(conn, {
        ref: (field) => this.rosettaRef(conn, field),
      }) ?? ''
    );
  }
}

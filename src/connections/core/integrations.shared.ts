/**
 * The integrations Studio's own connection layer understands when a
 * database written as a plain object declares them (see
 * `ConnectionDefinition.integrations`). The shapes are the public contracts
 * in `src/extensionApi/dbt.ts` and `src/extensionApi/rosettaCli.ts`; the
 * ids are those of the two extensions.
 */
export const DBT_INTEGRATION_ID = 'rosetta.dbt';
export const ROSETTA_INTEGRATION_ID = 'rosetta.rosetta-cli';

export interface DbtIntegration {
  adapterType: string;
  adapterPackage?: string;
  toProfileOutput: (
    conn: any,
    refs: { env: (field: string) => string; envInt: (field: string) => string },
  ) => Record<string, unknown> | Promise<Record<string, unknown>>;
  fromProfileOutput?: (
    output: Record<string, any>,
    context: {
      profilesPath: string;
      resolveEnvVar: (value: unknown) => unknown;
    },
  ) => Record<string, unknown> | null;
}

export interface RosettaIntegration {
  toJdbcUrl: (conn: any, refs: { ref: (field: string) => string }) => string;
}

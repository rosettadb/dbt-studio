/**
 * Manifest of the dbt extension: dbt projects, the dbt runtime (dbt Core v1
 * on Python, dbt Core v2 on Rust) and its adapters, running dbt commands,
 * lineage and run history. Ships inside Studio and is always on.
 */
export const dbtManifest = {
  name: 'dbt',
  publisher: 'rosetta',
  displayName: 'dbt™ Core',
  description: 'dbt projects: the dbt runtime, its adapters and dbt commands.',
  version: '1.0.0',
  engines: { rosettaStudio: '*' },
  main: 'main/index',
  renderer: 'renderer/index',
};

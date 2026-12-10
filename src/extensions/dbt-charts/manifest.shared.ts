/**
 * Manifest of the dbt Charts extension: chart boards on the models of a dbt
 * project. Ships inside Studio.
 */
export const dbtChartsManifest = {
  name: 'dbt-charts',
  publisher: 'rosetta',
  displayName: 'dbt Charts',
  description: 'Chart boards on the models of a dbt project.',
  version: '1.0.0',
  engines: { rosettaStudio: '*' },
  main: 'main/index',
  renderer: 'renderer/index',
  // It runs `dbt parse` with the dbt of the dbt extension.
  extensionDependencies: ['rosetta.dbt'],
};

/**
 * Manifest of the Rosetta Hub extension: new projects from the datasets,
 * pipelines and dbt projects listed on Rosetta Cloud. Ships inside Studio.
 */
export const hubManifest = {
  name: 'hub',
  publisher: 'rosetta',
  displayName: 'Rosetta Hub',
  description:
    'Start a new project from a dataset, pipeline or dbt project on the Rosetta Hub.',
  version: '1.0.0',
  engines: { rosettaStudio: '*' },
  main: 'main/index',
  renderer: 'renderer/index',
};

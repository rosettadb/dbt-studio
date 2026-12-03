/**
 * Manifest of the Rosetta CLI extension: installing the Rosetta CLI and
 * generating the raw, staging and incremental layers of a dbt project with
 * it. Ships inside Studio and is always on.
 */
export const rosettaCliManifest = {
  name: 'rosetta-cli',
  publisher: 'rosetta',
  displayName: 'Rosetta CLI',
  description:
    'The Rosetta CLI: schema extraction and generated dbt model layers.',
  version: '1.0.0',
  engines: { rosettaStudio: '*' },
  main: 'main/index',
  renderer: 'renderer/index',
  // It generates models into dbt projects.
  extensionDependencies: ['rosetta.dbt'],
};

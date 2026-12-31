/**
 * Manifest of the Transfer extension: copying table data from one
 * connection to another with the Rosetta CLI (`rosetta transfer`). Ships
 * inside Studio and can be switched off. It shows only while the installed
 * Rosetta CLI says it can transfer (3.0.0 and later).
 */
export const transferManifest = {
  name: 'transfer',
  publisher: 'rosetta',
  displayName: 'Transfer',
  description:
    'Copy tables and their data from one database connection to another with the Rosetta CLI.',
  version: '1.0.0',
  engines: { rosettaStudio: '*' },
  main: 'main/index',
  renderer: 'renderer/index',
  // It runs the CLI the Rosetta CLI extension installs.
  extensionDependencies: ['rosetta.rosetta-cli'],
};

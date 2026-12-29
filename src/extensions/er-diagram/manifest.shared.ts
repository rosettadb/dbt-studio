/**
 * Manifest of the ER Diagram extension: diagrams of the tables of a schema
 * and the links between them, in the SQL Editor and on the DataLake pages.
 * Ships inside Studio. UI half only.
 */
export const erDiagramManifest = {
  name: 'er-diagram',
  publisher: 'rosetta',
  displayName: 'ER Diagram',
  description:
    'See the tables of a schema and how they link, in the SQL Editor and on DataLake pages.',
  version: '1.0.0',
  engines: { rosettaStudio: '*' },
  renderer: 'renderer/index',
};

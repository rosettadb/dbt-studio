/** react-query keys of the lineage requests. */
export const LINEAGE_QUERY_KEYS = {
  GET_LINEAGE_UPSTREAM: 'GET_LINEAGE_UPSTREAM',
  GET_LINEAGE_DOWNSTREAM: 'GET_LINEAGE_DOWNSTREAM',
  GET_LINEAGE_FULL: 'GET_LINEAGE_FULL',
  GET_LINEAGE_METADATA: 'GET_LINEAGE_METADATA',
  GET_LINEAGE_CURRENT_MODEL: 'GET_LINEAGE_CURRENT_MODEL',
} as const;

export const DEFAULT_LINEAGE_SETTINGS = {
  enableLineagePanel: true,
  lineageDefaults: {
    depth: 1,
    orientation: 'LR',
  },
};

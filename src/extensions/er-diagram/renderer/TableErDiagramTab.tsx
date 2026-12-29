import React, { useMemo } from 'react';
import { Alert, Box, CircularProgress, Typography } from '@mui/material';
import {
  useDuckLakeInstance,
  useDuckLakeSchema,
} from '../../../extensionApi/studio/controllers';
import { ErDiagram } from './ErDiagram';
import { buildErGraph, erTableId, relatedTablesGraph } from './buildErGraph';
import { duckLakeErTables } from './duckLakeErTables';
import { erLayoutKey } from './erDiagramStorage';

interface TableErDiagramTabProps {
  instanceId: string;
  schemaName: string;
  tableName: string;
}

/**
 * This table and the tables linked to it. The schema is loaded when the tab
 * is opened: the page only renders the tab that is shown.
 */
export const TableErDiagramTab: React.FC<TableErDiagramTabProps> = ({
  instanceId,
  schemaName,
  tableName,
}) => {
  const schemaQuery = useDuckLakeSchema(instanceId);
  // Usually loaded already by the instance page; only for the file name.
  const { data: instance } = useDuckLakeInstance(instanceId);
  const focusTableId = erTableId(schemaName, tableName);

  const graph = useMemo(() => {
    const schemaTables = duckLakeErTables(schemaQuery.data).filter(
      (t) => t.schema === schemaName,
    );
    return relatedTablesGraph(buildErGraph(schemaTables), focusTableId);
  }, [schemaQuery.data, schemaName, focusTableId]);

  if (schemaQuery.isLoading) {
    return (
      <Box sx={{ p: 4, display: 'flex', justifyContent: 'center' }}>
        <CircularProgress />
      </Box>
    );
  }

  if (schemaQuery.isError) {
    return (
      <Alert severity="error">
        {(schemaQuery.error as Error | undefined)?.message ||
          'Failed to load the schema'}
      </Alert>
    );
  }

  const relatedCount = graph.tables.length - 1;
  const howLinksAreFound =
    "DuckLake doesn't store relationships, so links are matched by column name (customer_id → customers.id).";

  return (
    <Box>
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
        {relatedCount > 0
          ? `${tableName} and the ${relatedCount} ${
              relatedCount === 1 ? 'table' : 'tables'
            } linked to it. ${howLinksAreFound}`
          : `No related tables found. ${howLinksAreFound}`}
      </Typography>
      <Box
        sx={{
          height: 'calc(100vh - 320px)',
          minHeight: 400,
          border: 1,
          borderColor: 'divider',
          borderRadius: 1,
          overflow: 'hidden',
        }}
        data-testid="table-er-diagram"
      >
        <ErDiagram
          graph={graph}
          focusTableId={focusTableId}
          // e.g. solar_lake-main-inverters-er-diagram.png
          exportName={[instance?.name, schemaName, tableName]
            .filter(Boolean)
            .join('-')}
          // Kept apart from the instance diagram's layout of the schema. The
          // schema and table stay separate: "a.b" + "c" and "a" + "b.c" differ.
          layoutKey={erLayoutKey(
            `ducklake-table:${instanceId}`,
            JSON.stringify([schemaName, tableName]),
          )}
          // The same view choices as the instance's ER Diagram tab.
          viewOptionsKey={`ducklake-instance:${instanceId}`}
        />
      </Box>
    </Box>
  );
};

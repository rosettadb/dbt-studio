import React from 'react';
import { Box, Typography } from '@mui/material';
import { AccountTree } from '@mui/icons-material';
import type {
  SchemaView,
  SchemaViewProps,
} from '../../../extensionApi/renderer';
import { duckLakeInstanceIdOf } from '../../../extensionApi/studio/ducklakeShared';
import { ErDiagramPanel } from './ErDiagramPanel';

/**
 * The ER diagram as a schema view of the SQL Editor: opened from a schema in
 * the Data tree, shown in a tab of its own.
 */
export const ErDiagramSchemaView: React.FC<SchemaViewProps> = ({
  connectionId,
  connectionName,
  schema,
  tables,
  schemaNames,
  isLoading,
  error,
  onSchemaChange,
}) => {
  const duckLakeInstanceId = duckLakeInstanceIdOf(connectionId);
  return (
    <Box sx={{ height: '100%' }} data-testid="sql-er-diagram">
      <ErDiagramPanel
        tables={tables}
        schemaNames={schemaNames}
        initialSchema={schema}
        // Zoom and moved tables are remembered per connection and schema; a
        // DuckLake shares them with its instance page.
        storageKey={
          duckLakeInstanceId !== undefined
            ? `ducklake-instance:${duckLakeInstanceId}`
            : `connection:${connectionId}`
        }
        exportPrefix={connectionName}
        isLoading={isLoading}
        error={error}
        headerSx={{ px: 2, py: 1.5 }}
        headerStart={<Typography variant="subtitle1">ER Diagram</Typography>}
        // The tab is named after the schema shown.
        onSchemaChange={onSchemaChange}
      />
    </Box>
  );
};

export const erDiagramSchemaView: SchemaView = {
  id: 'er-diagram',
  order: 100,
  label: 'Show ER diagram',
  icon: AccountTree,
  Component: ErDiagramSchemaView,
};

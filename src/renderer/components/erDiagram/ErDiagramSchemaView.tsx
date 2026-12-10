import React from 'react';
import { Box, Button, Typography } from '@mui/material';
import { AccountTree, ArrowBack } from '@mui/icons-material';
import type {
  SchemaView,
  SchemaViewProps,
} from '../../../extensionApi/renderer';
import { STUDIO_WORKSPACES } from '../../../extensionApi/renderer';
import { schemaViewRegistry } from '../../../extensionHost/renderer/contributions.renderer';
import { duckLakeInstanceIdOf } from '../../../shared/duckLakeInstanceIds';
import { ErDiagramPanel } from './ErDiagramPanel';

/**
 * The ER diagram as a schema view of the SQL Editor: opened from the
 * right-click menu of a schema, shown in place of the editor.
 */
export const ErDiagramSchemaView: React.FC<SchemaViewProps> = ({
  connectionId,
  connectionName,
  schema,
  tables,
  schemaNames,
  isLoading,
  error,
  onClose,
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
        headerStart={
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <Button size="small" startIcon={<ArrowBack />} onClick={onClose}>
              Back to editor
            </Button>
            <Typography variant="subtitle1">ER Diagram</Typography>
          </Box>
        }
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

// Studio's own schema view, added the way an extension adds one.
schemaViewRegistry(STUDIO_WORKSPACES.sql).add(erDiagramSchemaView);

import React from 'react';
import { Box, IconButton, TextField, Tooltip } from '@mui/material';
import { Refresh } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import {
  PanelHeaderDropdown,
  buildConnectionDropdownItems,
} from '../panelHeaderDropdown';
import { SchemaTreeViewerWithSchema } from '../schemaTreeViewer/SchemaTreeViewerWithSchema';
import { useSchemaForConnection } from '../../hooks/useSchemaForConnection';
import { useProjectSqlConnection } from '../../hooks/useProjectSqlConnection';
import { useGetConnections } from '../../controllers';
import type { Project } from '../../../types/backend';
import { SidebarSection } from './SidebarSection';

type Props = {
  project: Project;
  open: boolean;
  onToggle: () => void;
};

// The "Data" sidebar section of a dbt project: the connection its .sql files
// run against, and that connection's tables.
export const ProjectDataSection: React.FC<Props> = ({
  project,
  open,
  onToggle,
}) => {
  const navigate = useNavigate();
  const { data: connections = [] } = useGetConnections();
  const [connectionId, setConnectionId] = useProjectSqlConnection(
    project.id,
    project.connectionId,
  );
  const connection = connections.find((c) => c.id === connectionId);
  // Cached per connection, so folding the section does not reload it.
  const {
    data: schema,
    isLoading: isLoadingSchema,
    refetch: refetchSchema,
  } = useSchemaForConnection(connectionId);
  const [schemaFilter, setSchemaFilter] = React.useState('');

  return (
    <SidebarSection
      data-testid="project-data-section"
      title="Data"
      open={open}
      onToggle={onToggle}
      actions={
        <Tooltip title="Refresh schema">
          <IconButton size="small" onClick={() => refetchSchema()}>
            <Refresh sx={{ fontSize: 16 }} />
          </IconButton>
        </Tooltip>
      }
    >
      <Box sx={{ display: 'flex', px: 1 }}>
        <PanelHeaderDropdown
          data-testid="project-sql-connection-select"
          items={buildConnectionDropdownItems(
            connections,
            [],
            [project],
            project.id,
          )}
          value={connectionId}
          onSelect={setConnectionId}
          placeholder="Select Connection"
          allLabel="All Connections"
          onAll={() => navigate('/app/connections')}
          addLabel="Add connection"
          onAdd={() => navigate('/app/add-connection')}
        />
      </Box>
      <Box sx={{ px: 1, py: 0.75 }}>
        <TextField
          fullWidth
          size="small"
          placeholder="Filter tables"
          value={schemaFilter}
          onChange={(event) => setSchemaFilter(event.target.value)}
          InputProps={{ sx: { height: 28, fontSize: '0.8rem' } }}
        />
      </Box>
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        {connection && (
          <SchemaTreeViewerWithSchema
            databaseName={connection.connection.name}
            type={connection.connection.type}
            schema={schema?.tables ?? []}
            isLoading={isLoadingSchema}
            filter={schemaFilter}
            connectionId={connectionId}
            // The dropdown above already shows the connection's icon and
            // name, so the tree starts at its schemas.
            hideDatabaseLevel
            expandSchemas
          />
        )}
      </Box>
    </SidebarSection>
  );
};

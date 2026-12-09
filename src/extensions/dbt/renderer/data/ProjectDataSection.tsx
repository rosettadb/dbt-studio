import React from 'react';
import {
  Box,
  ButtonBase,
  IconButton,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import { ChevronRight, ExpandMore, Refresh } from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import { treeItemClasses } from '@mui/x-tree-view';
import {
  PanelHeaderDropdown,
  buildConnectionDropdownItems,
} from '../../../../extensionApi/studio/components';
import { SchemaTreeViewerWithSchema } from '../../../../extensionApi/studio/schemaTreeViewer';
import {
  useLocalStorage,
  useSchemaForConnection,
} from '../../../../extensionApi/studio/hooks';
import { useGetConnections } from '../../../../extensionApi/studio/controllers';
import { isDuckLakeType } from '../../../../extensionApi/studio/ducklakeShared';
import { useTabs } from '../../../../extensionApi/studio/tabs';
import { projectTypeOf } from '../../../../extensionApi/studio/projectTypes';
import type { SlotContribution } from '../../../../extensionApi/renderer';
import type { Project } from '../../../../extensionApi/studio/types';
import { sqlFileKindOf } from '../run/sqlFileKind';
import { useProjectSqlConnection } from './useProjectSqlConnection';

const HEADER_HEIGHT = 28;
const MIN_DATA_HEIGHT = 120;
// Room the file tree keeps above the section when it is dragged up
const MIN_FILES_HEIGHT = 80;

// The "Data" section under a dbt project's file tree: the connection its
// plain .sql files run against, and that connection's tables. Starts folded
// and opens by itself when a plain .sql file is opened.
const ProjectDataSection: React.FC<{ project: Project }> = ({ project }) => {
  const navigate = useNavigate();
  const { activeFilePath } = useTabs();
  const sectionRef = React.useRef<HTMLDivElement>(null);
  const [open, setOpen] = useLocalStorage<boolean>(
    'dbt.dataSection.open',
    'false',
  );
  const [savedHeight, setSavedHeight] = useLocalStorage<number>(
    'dbt.dataSection.height',
    '280',
  );
  // The height while the divider is being dragged; saved once on release.
  const [dragHeight, setDragHeight] = React.useState<number>();
  const height = dragHeight ?? savedHeight;
  const stopDraggingRef = React.useRef<() => void>();
  React.useEffect(() => () => stopDraggingRef.current?.(), []);

  React.useEffect(() => {
    if (
      activeFilePath?.endsWith('.sql') &&
      sqlFileKindOf(project.path, activeFilePath) === 'plain'
    ) {
      setOpen(true);
    }
  }, [activeFilePath, project.path, setOpen]);

  // A DuckLake project's own "ducklake" connection is left out of the
  // default list, so the list includes DuckLake, keeping only this
  // project's own.
  const { data: allConnections = [] } = useGetConnections(true);
  const connections = allConnections.filter(
    (c) => !isDuckLakeType(c.connection.type) || c.id === project.connectionId,
  );
  const [connectionId, setConnectionId] = useProjectSqlConnection(
    project.id,
    project.connectionId,
  );
  const connection = connections.find((c) => c.id === connectionId);
  // A DuckLake connection's tables come from its instance; queries still
  // run on the saved connection.
  const schemaSourceId =
    connection && isDuckLakeType(connection.connection.type)
      ? `ducklake-${(connection.connection as { instanceId?: string }).instanceId}`
      : connectionId;
  // Cached per connection, so folding the section does not reload it.
  const {
    data: schema,
    isLoading: isLoadingSchema,
    refetch: refetchSchema,
  } = useSchemaForConnection(schemaSourceId);
  const [tableFilter, setTableFilter] = React.useState('');

  // Dragging the divider above the section changes its height; the file
  // tree above takes what is left.
  const handleDividerMouseDown = (event: React.MouseEvent) => {
    event.preventDefault();
    const startY = event.clientY;
    // As drawn, which can be less than saved in a smaller window
    const startHeight = sectionRef.current?.offsetHeight || height;
    const columnHeight =
      sectionRef.current?.parentElement?.clientHeight ?? Infinity;
    const maxHeight = Math.max(
      MIN_DATA_HEIGHT,
      columnHeight - MIN_FILES_HEIGHT,
    );
    let latestHeight = startHeight;
    const onMouseMove = (moveEvent: MouseEvent) => {
      const next = startHeight - (moveEvent.clientY - startY);
      latestHeight = Math.min(maxHeight, Math.max(MIN_DATA_HEIGHT, next));
      setDragHeight(latestHeight);
    };
    const onMouseUp = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
      stopDraggingRef.current = undefined;
      setSavedHeight(latestHeight);
      setDragHeight(undefined);
    };
    // Unmounted mid-drag: stop listening, nothing to save
    stopDraggingRef.current = () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
  };

  return (
    <Box
      ref={sectionRef}
      data-testid="project-data-section"
      sx={{
        height: open ? height : HEADER_HEIGHT,
        // A height saved in a taller window must not squash the file tree
        maxHeight: `calc(100% - ${MIN_FILES_HEIGHT}px)`,
        flexShrink: 0,
        display: 'flex',
        flexDirection: 'column',
        overflow: 'hidden',
        position: 'relative',
        borderTop: 1,
        borderColor: 'divider',
      }}
    >
      {open && (
        <Box
          data-testid="project-data-section-divider"
          onMouseDown={handleDividerMouseDown}
          sx={{
            position: 'absolute',
            top: 0,
            left: 0,
            right: 0,
            height: 5,
            cursor: 'row-resize',
            zIndex: 1,
            '&:hover': { bgcolor: 'primary.main' },
          }}
        />
      )}
      <Box
        sx={{
          height: HEADER_HEIGHT,
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          pr: 0.5,
        }}
      >
        <ButtonBase
          data-testid="project-data-section-toggle"
          onClick={() => setOpen(!open)}
          aria-expanded={open}
          sx={{
            flex: 1,
            minWidth: 0,
            height: '100%',
            justifyContent: 'flex-start',
            gap: 0.5,
            pl: 0.5,
          }}
        >
          {open ? (
            <ExpandMore sx={{ fontSize: 18 }} />
          ) : (
            <ChevronRight sx={{ fontSize: 18 }} />
          )}
          <Typography sx={{ fontSize: '0.8rem', fontWeight: 700 }}>
            Data
          </Typography>
        </ButtonBase>
        {open && (
          <Tooltip title="Refresh schema">
            <IconButton size="small" onClick={() => refetchSchema()}>
              <Refresh sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        )}
      </Box>
      {/* Hidden, not removed, while folded: the tree keeps its opened
          schemas and the filter its text */}
      <Box
        sx={{
          flex: 1,
          minHeight: 0,
          display: open ? 'flex' : 'none',
          flexDirection: 'column',
          overflow: 'hidden',
        }}
      >
        <Box sx={{ px: 1, py: 0.75 }}>
          <TextField
            fullWidth
            size="small"
            placeholder="Filter tables"
            value={tableFilter}
            onChange={(event) => setTableFilter(event.target.value)}
            InputProps={{ sx: { height: 28, fontSize: '0.8rem' } }}
          />
        </Box>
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
        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            overflow: 'auto',
            // The dropdown above names the connection, so the tree's own
            // connection row is hidden and its schemas sit at the left edge
            [`& [role="tree"] > li > .${treeItemClasses.content}`]: {
              display: 'none',
            },
            [`& [role="tree"] > li > .${treeItemClasses.groupTransition}`]: {
              marginLeft: 0,
            },
          }}
        >
          {connection && (
            <SchemaTreeViewerWithSchema
              databaseName={connection.connection.name}
              type={connection.connection.type}
              schema={schema?.tables ?? []}
              isLoading={isLoadingSchema}
              filter={tableFilter}
              connectionId={connectionId}
            />
          )}
        </Box>
      </Box>
    </Box>
  );
};

/** Under the file tree of dbt projects, before the Create Pipeline button. */
export const projectDataSection: SlotContribution<{ project: Project }> = {
  id: 'dbt.project-data-section',
  order: 100,
  when: ({ project }) => projectTypeOf(project).capabilities.dbt,
  Component: ProjectDataSection,
};

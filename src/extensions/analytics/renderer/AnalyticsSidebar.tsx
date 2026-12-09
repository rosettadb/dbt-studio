import React, { useEffect, useState } from 'react';
import {
  Box,
  IconButton,
  InputAdornment,
  Tab,
  Tabs,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material';
import {
  Close,
  Refresh,
  Search,
  InsertChart,
  TableChart,
} from '@mui/icons-material';
import { useSchemaForConnection } from '../../../extensionApi/studio/hooks';
import { SchemaTreeViewerWithSchema } from '../../../extensionApi/studio/schemaTreeViewer';
import { useSchemaTreeContextMenu } from '../../../extensionApi/studio/schemaTreeContextMenu';
import type { SupportedConnectionTypes } from '../../../extensionApi/studio/types';
import { AnalyticsPagesTreeView } from './AnalyticsPagesTreeView';
import { onOpenAnalyticsPageRequest } from './bi/examples';

// Named after the screen, like the Notebooks tab of the Notebooks screen.
const ANALYTICS_TAB = 0;
const DATA_TAB = 1;

interface AnalyticsSidebarProps {
  connectionId: string;
  connectionName?: string;
  connectionType?: SupportedConnectionTypes;
  activePageId: string | null;
  onOpenPage: (pageId: string) => void;
  onDeletePage?: (pageId: string) => void;
}

/**
 * The Analytics side panel: the connection's pages in the Analytics tab, and
 * its tables and columns in the Data tab.
 */
export const AnalyticsSidebar: React.FC<AnalyticsSidebarProps> = ({
  connectionId,
  connectionName,
  connectionType,
  activePageId,
  onOpenPage,
  onDeletePage,
}) => {
  const [activeTab, setActiveTab] = useState(ANALYTICS_TAB);
  const [search, setSearch] = useState('');

  // Opens the copy after "Duplicate to my pages" in the editor. Here rather
  // than in the Analytics tab, so it also works while the Data tab is open.
  useEffect(() => onOpenAnalyticsPageRequest(onOpenPage), [onOpenPage]);

  // The same query the Analytics editor uses for SQL autocomplete, so both
  // share one fetch.
  const {
    data: schemaData,
    isLoading: isLoadingSchema,
    isFetching: isFetchingSchema,
    isError: schemaFailed,
    refetch: refetchSchema,
  } = useSchemaForConnection(connectionId);
  const tables = schemaData?.tables ?? [];
  const refresh = () => {
    refetchSchema();
  };

  // Right-click on a Data row: copy names and columns, or refresh.
  const { onContextMenu, menu } = useSchemaTreeContextMenu({
    connectionType,
    onRefresh: refresh,
  });

  return (
    <Box
      sx={{
        display: 'flex',
        flexDirection: 'column',
        height: '100%',
        bgcolor: 'background.paper',
      }}
    >
      <Box sx={{ borderBottom: 1, borderColor: 'divider' }}>
        <Tabs
          value={activeTab}
          onChange={(_event, value: number) => setActiveTab(value)}
          variant="fullWidth"
          sx={{
            minHeight: 40,
            '& .MuiTab-root': {
              minHeight: 40,
              fontSize: '0.75rem',
              textTransform: 'none',
              py: 0.5,
            },
          }}
        >
          <Tab
            icon={<InsertChart sx={{ fontSize: 16 }} />}
            iconPosition="start"
            label="Analytics"
            id="analytics-tab-0"
            aria-controls="analytics-tabpanel-0"
          />
          <Tab
            icon={<TableChart sx={{ fontSize: 16 }} />}
            iconPosition="start"
            label="Data"
            id="analytics-tab-1"
            aria-controls="analytics-tabpanel-1"
          />
        </Tabs>
      </Box>

      {activeTab === ANALYTICS_TAB && (
        <Box
          role="tabpanel"
          id="analytics-tabpanel-0"
          aria-labelledby="analytics-tab-0"
          sx={{ flex: 1, overflow: 'hidden' }}
        >
          <AnalyticsPagesTreeView
            connectionId={connectionId}
            connectionName={connectionName}
            activePageId={activePageId}
            onOpenPage={onOpenPage}
            onDeletePage={onDeletePage}
          />
        </Box>
      )}

      {activeTab === DATA_TAB && (
        <Box
          role="tabpanel"
          id="analytics-tabpanel-1"
          aria-labelledby="analytics-tab-1"
          sx={{
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
          }}
        >
          <Box
            sx={{
              display: 'flex',
              gap: 0.5,
              p: 1,
              borderBottom: 1,
              borderColor: 'divider',
            }}
          >
            <TextField
              fullWidth
              size="small"
              placeholder="Search tables, columns..."
              value={search}
              onChange={(event) => setSearch(event.target.value)}
              InputProps={{
                startAdornment: (
                  <InputAdornment position="start">
                    <Search sx={{ fontSize: 16, color: 'text.secondary' }} />
                  </InputAdornment>
                ),
                endAdornment: search && (
                  <InputAdornment position="end">
                    <IconButton
                      size="small"
                      onClick={() => setSearch('')}
                      aria-label="Clear search"
                      sx={{ width: 20, height: 20 }}
                    >
                      <Close sx={{ fontSize: 14 }} />
                    </IconButton>
                  </InputAdornment>
                ),
              }}
              sx={{
                '& .MuiOutlinedInput-root': {
                  height: 32,
                  fontSize: '0.8rem',
                  bgcolor: 'background.default',
                },
              }}
            />
            <Tooltip title="Refresh">
              {/* span lets the tooltip show while the button is disabled */}
              <span>
                <IconButton
                  size="small"
                  aria-label="Refresh schema"
                  onClick={refresh}
                  disabled={isFetchingSchema}
                  sx={{ width: 28, height: 28 }}
                >
                  <Refresh sx={{ fontSize: 16 }} />
                </IconButton>
              </span>
            </Tooltip>
          </Box>

          <Box sx={{ flex: 1, overflow: 'auto', p: 1 }}>
            {isLoadingSchema && (
              <Typography
                variant="body2"
                color="text.secondary"
                sx={{ p: 2, textAlign: 'center' }}
              >
                Loading schema...
              </Typography>
            )}
            {!isLoadingSchema && schemaFailed && (
              <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                Could not load the schema
              </Typography>
            )}
            {!isLoadingSchema && !schemaFailed && tables.length === 0 && (
              <Typography variant="body2" color="text.secondary" sx={{ p: 2 }}>
                No schema available
              </Typography>
            )}
            {!isLoadingSchema &&
              !schemaFailed &&
              tables.length > 0 &&
              connectionType && (
                <SchemaTreeViewerWithSchema
                  databaseName={connectionName ?? connectionId}
                  type={connectionType}
                  schema={tables}
                  isLoading={false}
                  filter={search}
                  matchColumns
                  connectionId={connectionId}
                  draggable
                  onContextMenu={onContextMenu}
                />
              )}
          </Box>
          {menu}
        </Box>
      )}
    </Box>
  );
};

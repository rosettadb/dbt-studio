/**
 * DuckLake Table Details Component (Phase 8b)
 * Displays comprehensive table metadata from DuckLake catalog
 */

import React, { useEffect, useState } from 'react';
import {
  Box,
  Typography,
  Tabs,
  Tab,
  CircularProgress,
  Alert,
  IconButton,
  Tooltip,
  Chip,
} from '@mui/material';
import {
  AccountTree,
  ArrowBack,
  TableChart,
  Info,
  Schema,
  BarChart,
  InsertDriveFile,
  Splitscreen,
  History,
  Label,
} from '@mui/icons-material';
import { useNavigate, useParams } from 'react-router-dom';
import { useDuckLakeTableDetails } from '../../controllers/duckLake.controller';
import { safeToString } from '../../helpers/utils';
import { useDuckLakeConnection } from '../../hooks';
import {
  DataLakePageHeader,
  dataLakeContentSx,
  dataLakeTabsSx,
} from './DataLakeLayout';

// Import Tab Components
import { TableOverviewTab } from './tableDetails/TableOverviewTab';
import { TableSchemaTab } from './tableDetails/TableSchemaTab';
import { TableDataRowsTab } from './tableDetails/TableDataRowsTab';
import { TableStatisticsTab } from './tableDetails/TableStatisticsTab';
import { TableDataFilesTab } from './tableDetails/TableDataFilesTab';
import { TablePartitionsTab } from './tableDetails/TablePartitionsTab';
import { TableHistoryTab } from './tableDetails/TableHistoryTab';
import { TableTagsTab } from './tableDetails/TableTagsTab';
import { Slot, STUDIO_SLOTS, useSlot } from '../../../extensionApi/renderer';

interface TabPanelProps {
  children?: React.ReactNode;
  index: number;
  value: number;
}

function TabPanel(props: TabPanelProps) {
  const { children, value, index } = props;

  return (
    <div
      role="tabpanel"
      hidden={value !== index}
      id={`table-details-tabpanel-${index}`}
      aria-labelledby={`table-details-tab-${index}`}
    >
      {value === index && <Box sx={{ pt: 2 }}>{children}</Box>}
    </div>
  );
}

export const DataLakeTableDetails: React.FC = () => {
  const navigate = useNavigate();
  const { instanceId, tableName } = useParams<{
    instanceId: string;
    tableName: string;
  }>();
  const [currentTab, setCurrentTab] = useState(0);

  // Acquire connection for this DuckLake instance
  useDuckLakeConnection(instanceId);

  const {
    data: tableDetails,
    isLoading,
    error,
  } = useDuckLakeTableDetails(instanceId || '', tableName || '');

  // The ER Diagram tab comes from an extension; without one that shows for
  // this table it isn't shown.
  const erDiagramProps = {
    instanceId: instanceId || '',
    schemaName: tableDetails?.schemaName,
    tableName: tableDetails?.tableName,
  };
  const erDiagramContributions = useSlot<Record<string, unknown>>(
    STUDIO_SLOTS.dataLakeTableErDiagram,
  );
  // Their `when` is asked only once the table is loaded, so it never gets a
  // missing schema or table name.
  const hasErDiagram = tableDetails
    ? erDiagramContributions.some(
        (contribution) =>
          !contribution.when || contribution.when(erDiagramProps),
      )
    : erDiagramContributions.length > 0;
  // Its extension switched off while it is shown: back to the first tab.
  useEffect(() => {
    if (!hasErDiagram && currentTab === 8) setCurrentTab(0);
  }, [hasErDiagram, currentTab]);

  const handleTabChange = (_event: React.SyntheticEvent, newValue: number) => {
    setCurrentTab(newValue);
  };

  if (isLoading) {
    return (
      <Box
        sx={{
          display: 'flex',
          justifyContent: 'center',
          alignItems: 'center',
          minHeight: '400px',
        }}
      >
        <CircularProgress />
      </Box>
    );
  }

  if (error) {
    return (
      <Box sx={dataLakeContentSx}>
        <Alert severity="error" sx={{ mb: 2 }}>
          <Typography variant="body1" sx={{ fontWeight: 'bold', mb: 1 }}>
            Failed to load table details
          </Typography>
          <Typography variant="body2">
            {(error as Error).message || 'Unknown error'}
          </Typography>
        </Alert>
      </Box>
    );
  }

  if (!tableDetails) {
    return (
      <Box sx={dataLakeContentSx}>
        <Alert severity="warning">Table details not found</Alert>
      </Box>
    );
  }

  return (
    <Box sx={dataLakeContentSx}>
      <DataLakePageHeader
        icon={
          <>
            <Tooltip title="Back to Instance Details">
              <IconButton
                size="small"
                aria-label="Back to Instance Details"
                onClick={() =>
                  navigate(`/app/data-lake/duck-lake/instances/${instanceId}`)
                }
              >
                <ArrowBack fontSize="small" />
              </IconButton>
            </Tooltip>
            <TableChart sx={{ fontSize: 20, color: 'text.secondary' }} />
          </>
        }
        title={tableDetails.tableName}
        description={`Schema: ${tableDetails.schemaName} • UUID: ${tableDetails.tableUuid}`}
        actions={
          <Chip
            size="small"
            variant="outlined"
            label={`Snapshot ${safeToString(tableDetails.beginSnapshot)}${
              tableDetails.endSnapshot
                ? ` - ${safeToString(tableDetails.endSnapshot)}`
                : ' (current)'
            }`}
          />
        }
      />

      {/* Tabs */}
      <Tabs
        value={currentTab}
        onChange={handleTabChange}
        aria-label="table details tabs"
        variant="scrollable"
        scrollButtons="auto"
        sx={dataLakeTabsSx}
      >
        <Tab icon={<Info />} label="Overview" iconPosition="start" />
        <Tab icon={<Schema />} label="Schema" iconPosition="start" />
        <Tab icon={<TableChart />} label="Data" iconPosition="start" />
        <Tab icon={<BarChart />} label="Statistics" iconPosition="start" />
        <Tab
          icon={<InsertDriveFile />}
          label="Data Files"
          iconPosition="start"
        />
        <Tab icon={<Splitscreen />} label="Partitions" iconPosition="start" />
        <Tab icon={<History />} label="History" iconPosition="start" />
        <Tab icon={<Label />} label="Tags" iconPosition="start" />
        {hasErDiagram && (
          <Tab icon={<AccountTree />} label="ER Diagram" iconPosition="start" />
        )}
      </Tabs>

      {/* Tab Panels */}
      <TabPanel value={currentTab} index={0}>
        <TableOverviewTab tableDetails={tableDetails} />
      </TabPanel>

      <TabPanel value={currentTab} index={1}>
        <TableSchemaTab
          tableDetails={tableDetails}
          instanceId={instanceId || ''}
          tableName={tableName || ''}
        />
      </TabPanel>

      <TabPanel value={currentTab} index={2}>
        <TableDataRowsTab
          instanceId={instanceId || ''}
          tableName={tableName || ''}
        />
      </TabPanel>

      <TabPanel value={currentTab} index={3}>
        <TableStatisticsTab tableDetails={tableDetails} />
      </TabPanel>

      <TabPanel value={currentTab} index={4}>
        <TableDataFilesTab tableDetails={tableDetails} />
      </TabPanel>

      <TabPanel value={currentTab} index={5}>
        <TablePartitionsTab tableDetails={tableDetails} />
      </TabPanel>

      <TabPanel value={currentTab} index={6}>
        <TableHistoryTab tableDetails={tableDetails} />
      </TabPanel>

      <TabPanel value={currentTab} index={7}>
        <TableTagsTab tableDetails={tableDetails} />
      </TabPanel>

      <TabPanel value={currentTab} index={8}>
        <Slot id={STUDIO_SLOTS.dataLakeTableErDiagram} props={erDiagramProps} />
      </TabPanel>
    </Box>
  );
};

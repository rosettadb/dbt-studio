import React, { useEffect, useState } from 'react';
import { useQueryClient } from 'react-query';
import {
  Box,
  Typography,
  Grid,
  Chip,
  List,
  ListItem,
  ListItemText,
  ListItemIcon,
  Button,
  Tabs,
  Tab,
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  Paper,
  LinearProgress,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  InputAdornment,
  TablePagination,
} from '@mui/material';
import {
  Dataset as Database,
  Settings,
  Edit,
  Delete,
  Circle,
  Info,
  CheckCircle,
  Error as ErrorIcon,
  TableChart,
  Build,
  Folder,
  Security,
  Speed,
  Memory,
  Search,
  Close,
  Cable,
  History,
  Timeline,
  AccountTree,
} from '@mui/icons-material';
import { useNavigate } from 'react-router-dom';
import moment from 'moment';
import { DataLakeTablesView } from './DataLakeTablesView';
import { Slot, STUDIO_SLOTS, useSlot } from '../../../extensionApi/renderer';
import {
  DataLakePageHeader,
  DataLakeTableContainer,
  dataLakeContentSx,
  dataLakeTabsSx,
  dataLakeDialogSx,
} from './DataLakeLayout';
import { SettingsRefreshButton } from '../settings/SettingsLayout';
import {
  databaseIcons,
  cloudStorageImages,
} from '../../../../assets/connectionIcons';
import {
  useRefreshDuckLakeInstanceHealth,
  useDuckLakeInstanceHealth,
  duckLakeKeys,
  useDuckLakeInstanceSnapshots,
} from '../../controllers/duckLake.controller';
import {
  DuckLakeInstance,
  DuckLakeSnapshotDetail,
} from '../../../types/duckLake';

interface DuckLakeInstanceDetailsProps {
  instance: DuckLakeInstance;
  onEdit?: (instanceId: string) => void;
  onDelete?: (instanceId: string) => void;
  isLoading?: boolean;
}

export const DataLakeInstanceDetails: React.FC<
  DuckLakeInstanceDetailsProps
> = ({ instance, onEdit, onDelete, isLoading = false }) => {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const [currentTab, setCurrentTab] = useState(0);
  // The ER Diagram tab comes from an extension; without one that shows for
  // this instance it isn't shown.
  const erDiagramProps = {
    instanceId: instance.id,
    instanceName: instance.name,
  };
  const hasErDiagram = useSlot<Record<string, unknown>>(
    STUDIO_SLOTS.dataLakeInstanceErDiagram,
  ).some(
    (contribution) => !contribution.when || contribution.when(erDiagramProps),
  );
  // Its extension switched off while it is shown: back to the first tab.
  useEffect(() => {
    if (!hasErDiagram && currentTab === 4) setCurrentTab(0);
  }, [hasErDiagram, currentTab]);
  const [deleteDialogOpen, setDeleteDialogOpen] = useState(false);

  // Use the health check mutation for test connection
  const testConnectionMutation = useRefreshDuckLakeInstanceHealth();

  // Snapshot Pagination State
  const [snapshotPage, setSnapshotPage] = useState(0);
  const [snapshotRowsPerPage, setSnapshotRowsPerPage] = useState(10);
  const [snapshotFilter, setSnapshotFilter] = useState('');

  // Fetch health data for this instance
  const healthQuery = useDuckLakeInstanceHealth(instance.id);
  const snapshotsQuery = useDuckLakeInstanceSnapshots(instance.id, {
    page: snapshotPage + 1,
    pageSize: snapshotRowsPerPage,
    filter: snapshotFilter,
  });

  if (!instance) return null;

  const handleChangePage = (_event: unknown, newPage: number) => {
    setSnapshotPage(newPage);
  };

  const handleChangeRowsPerPage = (
    event: React.ChangeEvent<HTMLInputElement>,
  ) => {
    setSnapshotRowsPerPage(parseInt(event.target.value, 10));
    setSnapshotPage(0);
  };

  const getStatusIcon = (status: string) => {
    switch (status) {
      case 'active':
        return <CheckCircle sx={{ color: 'success.main' }} />;
      case 'error':
        return <ErrorIcon sx={{ color: 'error.main' }} />;
      default:
        return <Circle sx={{ color: 'grey.500' }} />;
    }
  };

  const getHealthIcon = (healthy: boolean) => {
    return healthy ? (
      <CheckCircle sx={{ color: 'success.main', fontSize: 16 }} />
    ) : (
      <ErrorIcon sx={{ color: 'error.main', fontSize: 16 }} />
    );
  };

  const getOptionalHealthIcon = (value?: boolean) => {
    if (typeof value !== 'boolean') {
      return <Info sx={{ color: 'warning.main', fontSize: 16 }} />;
    }
    return getHealthIcon(value);
  };

  const getStorageStatusLabel = (value?: boolean) => {
    if (typeof value !== 'boolean') {
      return 'Pending test';
    }
    return value ? 'Connected' : 'Connection failed';
  };

  const formatBytes = (bytes: number) => {
    if (bytes <= 0) return '0 Bytes';
    const sizes = ['Bytes', 'KB', 'MB', 'GB', 'TB'];
    const i = Math.floor(Math.log(bytes) / Math.log(1024));
    return `${Math.round((bytes / 1024 ** i) * 100) / 100} ${sizes[i]}`;
  };

  const handleTestConnection = () => {
    testConnectionMutation.mutate(instance.id);
  };

  const handleRefresh = () => {
    // Invalidate tables, health status, and snapshots for this instance
    queryClient.invalidateQueries(duckLakeKeys.tables(instance.id));
    queryClient.invalidateQueries(duckLakeKeys.instanceHealth(instance.id));
    queryClient.invalidateQueries(duckLakeKeys.instance(instance.id));
    // Use exact: false to match parameterized snapshot queries
    queryClient.invalidateQueries(duckLakeKeys.instanceSnapshots(instance.id), {
      exact: false,
    });
  };

  const isStorageHealthy = (value?: boolean) =>
    typeof value !== 'boolean' || value;

  const getTestIndicatorColor = () => {
    if (testConnectionMutation.isLoading) {
      return 'warning.main';
    }

    if (healthQuery.data) {
      const { catalogConnected, dataPathAccessible, storageConnected } =
        healthQuery.data;
      const healthy =
        catalogConnected &&
        dataPathAccessible &&
        isStorageHealthy(storageConnected);

      return healthy ? 'success.main' : 'error.main';
    }

    return 'grey.400';
  };

  const handleEdit = () => {
    if (onEdit) {
      onEdit(instance.id);
    } else {
      navigate(`/app/data-lake/duck-lake/instances/${instance.id}/edit`);
    }
  };

  const handleDelete = () => {
    if (onDelete) {
      onDelete(instance.id);
    }
    setDeleteDialogOpen(false);
  };

  const getStorageType = (dataPath: string) => {
    if (dataPath.startsWith('s3://')) {
      return 'Amazon S3';
    }
    if (dataPath.startsWith('gs://')) {
      return 'Google Cloud Storage';
    }
    if (dataPath.startsWith('abfss://')) {
      return 'Azure Blob Storage';
    }
    return 'Local Filesystem';
  };

  const getStorageIcon = (dataPath: string) => {
    if (dataPath.startsWith('s3://')) {
      return (
        <Box
          component="img"
          src={cloudStorageImages.aws}
          alt="AWS S3"
          sx={{ width: 24, height: 24 }}
        />
      );
    }
    if (dataPath.startsWith('gs://')) {
      return (
        <Box
          component="img"
          src={cloudStorageImages.gcs}
          alt="Google Cloud Storage"
          sx={{ width: 24, height: 24 }}
        />
      );
    }
    if (dataPath.startsWith('abfss://')) {
      return (
        <Box
          component="img"
          src={cloudStorageImages.azure}
          alt="Azure Blob Storage"
          sx={{ width: 24, height: 24 }}
        />
      );
    }
    return <Folder color="action" />;
  };

  const renderOverviewTab = () => (
    <Box>
      <Grid container spacing={3}>
        {/* Status Card */}
        <Grid item xs={12} md={6}>
          <Typography
            variant="h6"
            gutterBottom
            sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
          >
            {getStatusIcon(instance.status)}
            Instance Status
          </Typography>
          <List dense>
            <ListItem>
              <ListItemText
                primary="Created"
                secondary={moment(instance.createdAt).format(
                  'MMM DD, YYYY HH:mm',
                )}
              />
            </ListItem>
            <ListItem>
              <ListItemText
                primary="Last Updated"
                secondary={moment(instance.updatedAt).fromNow()}
              />
            </ListItem>
            {instance.description && (
              <ListItem>
                <ListItemText
                  primary="Description"
                  secondary={instance.description}
                />
              </ListItem>
            )}
          </List>
        </Grid>

        {/* Health Status */}
        <Grid item xs={12} md={6}>
          <Typography
            variant="h6"
            gutterBottom
            sx={{
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              justifyContent: 'space-between',
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Info color="primary" />
              Health Status
            </Box>
            <Button
              variant="outlined"
              size="small"
              onClick={handleTestConnection}
              disabled={isLoading || testConnectionMutation.isLoading}
              startIcon={<Cable />}
            >
              {testConnectionMutation.isLoading
                ? 'Testing...'
                : 'Test Connection'}
              {/* Last test result, after the label */}
              <Box
                component="span"
                aria-hidden
                sx={{
                  width: 8,
                  height: 8,
                  ml: 0.75,
                  flexShrink: 0,
                  borderRadius: '50%',
                  bgcolor: getTestIndicatorColor(),
                }}
              />
            </Button>
          </Typography>
          {(() => {
            if (healthQuery.isLoading) {
              return (
                <Typography variant="body2" color="text.secondary">
                  Loading health status...
                </Typography>
              );
            }

            if (!healthQuery.data) {
              return (
                <Typography variant="body2" color="text.secondary">
                  Health check not available
                </Typography>
              );
            }

            return (
              <List dense>
                <ListItem>
                  <ListItemIcon sx={{ minWidth: 32 }}>
                    {getHealthIcon(healthQuery.data.catalogConnected)}
                  </ListItemIcon>
                  <ListItemText
                    primary="Catalog Connection"
                    secondary={
                      healthQuery.data.catalogConnected
                        ? 'Connected'
                        : 'Disconnected'
                    }
                  />
                </ListItem>
                <ListItem>
                  <ListItemIcon sx={{ minWidth: 32 }}>
                    {getHealthIcon(healthQuery.data.dataPathAccessible)}
                  </ListItemIcon>
                  <ListItemText
                    primary="Data Path"
                    secondary={
                      healthQuery.data.dataPathAccessible
                        ? 'Accessible'
                        : 'Not accessible'
                    }
                  />
                </ListItem>
                <ListItem>
                  <ListItemIcon sx={{ minWidth: 32 }}>
                    {getHealthIcon(healthQuery.data.extensionLoaded)}
                  </ListItemIcon>
                  <ListItemText
                    primary="DuckLake Extension"
                    secondary={
                      healthQuery.data.extensionLoaded ? 'Loaded' : 'Not loaded'
                    }
                  />
                </ListItem>
                {instance.storage && (
                  <ListItem>
                    <ListItemIcon sx={{ minWidth: 32 }}>
                      {getOptionalHealthIcon(healthQuery.data.storageConnected)}
                    </ListItemIcon>
                    <ListItemText
                      primary="Storage Connection"
                      secondary={getStorageStatusLabel(
                        healthQuery.data.storageConnected,
                      )}
                    />
                  </ListItem>
                )}
                {healthQuery.data.storageLocation && (
                  <ListItem>
                    <ListItemIcon sx={{ minWidth: 32 }}>
                      <Folder color="action" fontSize="small" />
                    </ListItemIcon>
                    <ListItemText
                      primary="Storage Path"
                      secondary={healthQuery.data.storageLocation}
                      secondaryTypographyProps={{
                        sx: {
                          fontFamily: 'monospace',
                          wordBreak: 'break-all',
                          overflowWrap: 'anywhere',
                        },
                      }}
                    />
                  </ListItem>
                )}
                <ListItem>
                  <ListItemText
                    primary="Last Checked"
                    secondary={moment(healthQuery.data.lastChecked).fromNow()}
                  />
                </ListItem>
                {healthQuery.data.errors &&
                  healthQuery.data.errors.length > 0 && (
                    <ListItem>
                      <Alert severity="error" sx={{ width: '100%' }}>
                        {healthQuery.data.errors.join(', ')}
                      </Alert>
                    </ListItem>
                  )}
                {healthQuery.data.warnings &&
                  healthQuery.data.warnings.length > 0 && (
                    <ListItem>
                      <Alert severity="warning" sx={{ width: '100%' }}>
                        {healthQuery.data.warnings.join(', ')}
                      </Alert>
                    </ListItem>
                  )}
              </List>
            );
          })()}
        </Grid>

        {/* Statistics */}
        {instance.stats && (
          <Grid item xs={12}>
            <Paper variant="outlined" sx={{ borderRadius: 2, p: 2 }}>
              <Typography
                variant="h6"
                gutterBottom
                sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
              >
                <TableChart color="primary" />
                Statistics
              </Typography>
              <Grid container spacing={2}>
                <Grid item xs={6} sm={3}>
                  <Box sx={{ textAlign: 'center' }}>
                    <Typography
                      variant="h6"
                      color="primary"
                      sx={{ fontSize: 22, fontWeight: 600 }}
                    >
                      {instance.stats.tableCount}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Tables
                    </Typography>
                  </Box>
                </Grid>
                <Grid item xs={6} sm={3}>
                  <Box sx={{ textAlign: 'center' }}>
                    <Typography
                      variant="h6"
                      color="primary"
                      sx={{ fontSize: 22, fontWeight: 600 }}
                    >
                      {formatBytes(instance.stats.totalSize)}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Total Size
                    </Typography>
                  </Box>
                </Grid>
                <Grid item xs={6} sm={3}>
                  <Box sx={{ textAlign: 'center' }}>
                    <Typography
                      variant="h6"
                      color="primary"
                      sx={{ fontSize: 22, fontWeight: 600 }}
                    >
                      {instance.stats.queryCount}
                    </Typography>
                    <Typography variant="body2" color="text.secondary">
                      Queries
                    </Typography>
                  </Box>
                </Grid>
                <Grid item xs={6} sm={3}>
                  <Box sx={{ textAlign: 'center' }}>
                    <Typography
                      variant="body2"
                      color="text.secondary"
                      sx={{ mb: 1 }}
                    >
                      Last Query
                    </Typography>
                    <Typography
                      variant="caption"
                      sx={{ fontFamily: 'monospace' }}
                    >
                      {moment(instance.stats.lastQuery).fromNow()}
                    </Typography>
                  </Box>
                </Grid>
              </Grid>
            </Paper>
          </Grid>
        )}

        {/* Storage Configuration */}
        <Grid item xs={12} md={6}>
          <Typography
            variant="h6"
            gutterBottom
            sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
          >
            <Folder color="primary" />
            Storage Configuration
          </Typography>
          <List dense>
            <ListItem>
              <ListItemIcon sx={{ minWidth: 40 }}>
                {getStorageIcon(instance.dataPath)}
              </ListItemIcon>
              <ListItemText
                primary="Data Path"
                secondary={instance.dataPath}
                secondaryTypographyProps={{
                  sx: {
                    fontFamily: 'monospace',
                    fontSize: '0.875rem',
                    wordBreak: 'break-all',
                    overflowWrap: 'anywhere',
                  },
                }}
              />
            </ListItem>
            <ListItem>
              <ListItemText
                primary="Storage Type"
                secondary={getStorageType(instance.dataPath)}
              />
            </ListItem>
          </List>
        </Grid>

        {/* Catalog Configuration */}
        <Grid item xs={12} md={6}>
          <Typography
            variant="h6"
            gutterBottom
            sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
          >
            {databaseIcons[
              instance.catalog.type as keyof typeof databaseIcons
            ] ? (
              <Box
                component="img"
                src={
                  databaseIcons[
                    instance.catalog.type as keyof typeof databaseIcons
                  ]
                }
                alt={instance.catalog.type}
                sx={{ width: 24, height: 24 }}
              />
            ) : (
              <Database color="primary" />
            )}
            Catalog Configuration
          </Typography>
          <List dense>
            <ListItem>
              <ListItemText
                primary=""
                secondary={
                  <Chip
                    label={instance.catalog.type.toUpperCase()}
                    size="small"
                    color="primary"
                  />
                }
                secondaryTypographyProps={{ component: 'div' }}
              />
            </ListItem>
            {instance.catalog.type === 'duckdb' && instance.catalog.duckdb && (
              <ListItem>
                <ListItemText
                  primary="Metadata Path"
                  secondary={instance.catalog.duckdb.metadataPath}
                  secondaryTypographyProps={{
                    sx: {
                      fontFamily: 'monospace',
                      fontSize: '0.875rem',
                      wordBreak: 'break-all',
                      overflowWrap: 'anywhere',
                    },
                  }}
                />
              </ListItem>
            )}
            {instance.catalog.type === 'sqlite' && instance.catalog.sqlite && (
              <ListItem>
                <ListItemText
                  primary="Metadata Path"
                  secondary={instance.catalog.sqlite.metadataPath}
                  secondaryTypographyProps={{
                    sx: {
                      fontFamily: 'monospace',
                      fontSize: '0.875rem',
                      wordBreak: 'break-all',
                      overflowWrap: 'anywhere',
                    },
                  }}
                />
              </ListItem>
            )}
            {instance.catalog.type === 'postgresql' &&
              instance.catalog.postgresql && (
                <>
                  <ListItem>
                    <ListItemText
                      primary="Host"
                      secondary={`${instance.catalog.postgresql.host}:${instance.catalog.postgresql.port}`}
                      secondaryTypographyProps={{
                        sx: {
                          wordBreak: 'break-all',
                          overflowWrap: 'anywhere',
                        },
                      }}
                    />
                  </ListItem>
                  <ListItem>
                    <ListItemText
                      primary="Database"
                      secondary={instance.catalog.postgresql.database}
                    />
                  </ListItem>
                  <ListItem>
                    <ListItemText
                      primary="Username"
                      secondary={instance.catalog.postgresql.username}
                    />
                  </ListItem>
                  <ListItem>
                    <ListItemIcon sx={{ minWidth: 32 }}>
                      <Security fontSize="small" />
                    </ListItemIcon>
                    <ListItemText
                      primary="SSL"
                      secondary={
                        instance.catalog.postgresql.ssl ? 'Enabled' : 'Disabled'
                      }
                    />
                  </ListItem>
                </>
              )}
          </List>
        </Grid>

        {/* Runtime Configuration */}
        {(instance.runtime || instance.runtimeOptions) && (
          <Grid item xs={12}>
            <Paper variant="outlined" sx={{ borderRadius: 2, p: 2 }}>
              <Typography
                variant="h6"
                gutterBottom
                sx={{ display: 'flex', alignItems: 'center', gap: 1 }}
              >
                <Settings color="primary" />
                Runtime Configuration
              </Typography>
              <Grid container spacing={2}>
                <Grid item xs={12} sm={6} md={3}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Memory fontSize="small" color="action" />
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Max Memory
                      </Typography>
                      <Typography variant="body1">
                        {instance.runtime?.maxMemory ||
                          instance.runtimeOptions?.maxMemory ||
                          'Default'}
                      </Typography>
                    </Box>
                  </Box>
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Speed fontSize="small" color="action" />
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Threads
                      </Typography>
                      <Typography variant="body1">
                        {instance.runtime?.threads ||
                          instance.runtimeOptions?.threads ||
                          'Auto'}
                      </Typography>
                    </Box>
                  </Box>
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Build fontSize="small" color="action" />
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Optimizer
                      </Typography>
                      <Typography variant="body1">
                        {(instance.runtime?.enableOptimizer ??
                        instance.runtimeOptions?.enableOptimizer)
                          ? 'Enabled'
                          : 'Disabled'}
                      </Typography>
                    </Box>
                  </Box>
                </Grid>
                <Grid item xs={12} sm={6} md={3}>
                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
                    <Folder fontSize="small" color="action" />
                    <Box>
                      <Typography variant="body2" color="text.secondary">
                        Temp Directory
                      </Typography>
                      <Typography
                        variant="body1"
                        sx={{
                          fontFamily: 'monospace',
                          fontSize: '0.875rem',
                          wordBreak: 'break-all',
                          overflowWrap: 'anywhere',
                        }}
                      >
                        {instance.runtime?.tempDirectory ||
                          instance.runtimeOptions?.tempDirectory ||
                          'Default'}
                      </Typography>
                    </Box>
                  </Box>
                </Grid>
              </Grid>
            </Paper>
          </Grid>
        )}
      </Grid>
    </Box>
  );

  // Safely convert any value to string for React rendering (handles DuckDB hugeint, BigInt, circular objects)
  const safeToString = (value: any): string => {
    if (value === null || value === undefined) {
      return '-';
    }
    // Handle BigInt explicitly
    if (typeof value === 'bigint') {
      return String(value);
    }
    if (typeof value === 'object') {
      // Handle DuckDB hugeint objects
      if (value.hugeint !== undefined) {
        return String(value.hugeint);
      }
      // Handle other objects with try/catch for circular references
      try {
        return JSON.stringify(value);
      } catch {
        return '-';
      }
    }
    return String(value);
  };

  return (
    <Box sx={dataLakeContentSx}>
      <DataLakePageHeader
        icon={getStorageIcon(instance.dataPath)}
        title={instance.name}
        description={`DataLake Instance • ${instance.catalog.type.toUpperCase()} Catalog`}
        actions={
          <>
            <SettingsRefreshButton
              title="Refresh instance"
              onClick={handleRefresh}
              disabled={isLoading}
            />
            <Button
              size="small"
              variant="outlined"
              startIcon={<Edit />}
              onClick={handleEdit}
              sx={{ height: '32px' }}
              disabled={isLoading}
            >
              Edit
            </Button>
            <Button
              size="small"
              variant="outlined"
              color="error"
              startIcon={<Delete />}
              onClick={() => setDeleteDialogOpen(true)}
              sx={{ height: '32px' }}
              disabled={isLoading}
            >
              Delete
            </Button>
          </>
        }
      />

      {isLoading && <LinearProgress sx={{ mb: 2 }} />}

      {/* Tabs */}
      <Box>
        <Tabs
          value={currentTab}
          onChange={(_, newValue) => setCurrentTab(newValue)}
          sx={dataLakeTabsSx}
        >
          <Tab
            icon={<TableChart />}
            label="Tables & Views"
            iconPosition="start"
          />
          <Tab icon={<Info />} label="Overview" iconPosition="start" />
          <Tab icon={<History />} label="History" iconPosition="start" />
          <Tab icon={<Timeline />} label="Activity" iconPosition="start" />
          {hasErDiagram && (
            <Tab
              icon={<AccountTree />}
              label="ER Diagram"
              iconPosition="start"
            />
          )}
        </Tabs>
        <Box>
          {currentTab === 0 && <DataLakeTablesView instanceId={instance.id} />}
          {currentTab === 1 && renderOverviewTab()}
          {currentTab === 2 && (
            <Box>
              <Box
                sx={{ display: 'flex', justifyContent: 'flex-end', mb: 1.5 }}
              >
                <TextField
                  size="small"
                  placeholder="Search snapshots (ID or changes)..."
                  value={snapshotFilter}
                  onChange={(e) => {
                    setSnapshotFilter(e.target.value);
                    setSnapshotPage(0); // Reset pagination when filter changes
                  }}
                  slotProps={{
                    input: {
                      startAdornment: (
                        <InputAdornment position="start">
                          <Search fontSize="small" />
                        </InputAdornment>
                      ),
                      sx: { fontSize: '0.8125rem', height: '32px' },
                    },
                  }}
                  sx={{
                    width: 300,
                    '& .MuiInputBase-input': {
                      paddingTop: '2px', // Very small padding for minimal height
                      paddingBottom: '2px',
                    },
                    '& .MuiOutlinedInput-root': {
                      minHeight: '32px', // Force minimal height
                    },
                  }}
                />
              </Box>

              {snapshotsQuery.isLoading && <LinearProgress />}

              {snapshotsQuery.isError && (
                <Alert severity="error">
                  Failed to load snapshot history:{' '}
                  {(snapshotsQuery.error as Error)?.message || 'Unknown error'}
                </Alert>
              )}

              {!snapshotsQuery.isLoading &&
                !snapshotsQuery.isError &&
                snapshotsQuery.data &&
                snapshotsQuery.data.data.length > 0 && (
                  <>
                    <DataLakeTableContainer>
                      <Table size="small">
                        <TableHead>
                          <TableRow>
                            <TableCell>Snapshot ID</TableCell>
                            <TableCell>Time</TableCell>
                            <TableCell>Schema Version</TableCell>
                            <TableCell>Author</TableCell>
                            <TableCell>Message</TableCell>
                            <TableCell>Changes</TableCell>
                          </TableRow>
                        </TableHead>
                        <TableBody>
                          {snapshotsQuery.data.data.map(
                            (snapshot: DuckLakeSnapshotDetail) => (
                              <TableRow key={safeToString(snapshot.snapshotId)}>
                                <TableCell>
                                  <Chip
                                    label={safeToString(snapshot.snapshotId)}
                                    size="small"
                                    variant="outlined"
                                  />
                                </TableCell>
                                <TableCell>
                                  {moment(snapshot.snapshotTime).format(
                                    'YYYY-MM-DD HH:mm:ss',
                                  )}
                                  <Typography
                                    variant="caption"
                                    display="block"
                                    color="text.secondary"
                                  >
                                    {moment(snapshot.snapshotTime).fromNow()}
                                  </Typography>
                                </TableCell>
                                <TableCell>
                                  {safeToString(snapshot.schemaVersion)}
                                </TableCell>
                                <TableCell>{snapshot.author || '-'}</TableCell>
                                <TableCell>
                                  {snapshot.commitMessage || '-'}
                                </TableCell>
                                <TableCell>
                                  {snapshot.changesMade || '-'}
                                </TableCell>
                              </TableRow>
                            ),
                          )}
                        </TableBody>
                      </Table>
                    </DataLakeTableContainer>
                    <TablePagination
                      component="div"
                      count={snapshotsQuery.data.total}
                      page={snapshotPage}
                      onPageChange={handleChangePage}
                      rowsPerPage={snapshotRowsPerPage}
                      onRowsPerPageChange={handleChangeRowsPerPage}
                      rowsPerPageOptions={[10, 25, 50, 100]}
                    />
                  </>
                )}

              {!snapshotsQuery.isLoading &&
                !snapshotsQuery.isError &&
                (!snapshotsQuery.data ||
                  snapshotsQuery.data.data.length === 0) && (
                  <Alert severity="info">No snapshot history available</Alert>
                )}
            </Box>
          )}
          {currentTab === 3 && (
            <Typography variant="body2" color="text.secondary">
              Activity coming soon...
            </Typography>
          )}
          {currentTab === 4 && (
            // A fresh panel per instance, so none of another instance's
            // schema carries over or gets remembered for this one.
            <React.Fragment key={instance.id}>
              <Slot
                id={STUDIO_SLOTS.dataLakeInstanceErDiagram}
                props={erDiagramProps}
              />
            </React.Fragment>
          )}
        </Box>
      </Box>

      {/* Delete Confirmation Dialog */}
      <Dialog
        slotProps={{ paper: { sx: dataLakeDialogSx } }}
        open={deleteDialogOpen}
        onClose={() => setDeleteDialogOpen(false)}
      >
        <DialogTitle>Delete Instance</DialogTitle>
        <DialogContent>
          <Alert severity="warning" sx={{ mb: 2 }}>
            This action cannot be undone. The instance configuration will be
            permanently deleted.
          </Alert>
          <Typography>
            Are you sure you want to delete the instance{' '}
            <strong>{instance.name}</strong>?
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mt: 1 }}>
            Note: This will not delete the actual data files, only the instance
            configuration.
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button
            variant="outlined"
            onClick={() => setDeleteDialogOpen(false)}
            color="inherit"
            startIcon={<Close />}
          >
            Cancel
          </Button>
          <Button
            onClick={handleDelete}
            color="error"
            variant="contained"
            startIcon={<Delete />}
          >
            Delete Instance
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  );
};

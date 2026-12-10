import React from 'react';
import { toast } from 'react-toastify';
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  ToggleButton,
  ToggleButtonGroup,
  Tooltip,
  Typography,
} from '@mui/material';
import { BarChart, Image, TableChart } from '@mui/icons-material';
import type {
  TerminalPanelContext,
  TerminalPanelDefinition,
} from '../../../../../extensionApi/renderer';
import { CustomTable } from '../../../../../extensionApi/studio/customTable';
import { QueryResultVisualization } from '../../../../../extensionApi/studio/queryResultVisualization';
import { client } from '../../../../../extensionApi/studio/ipcClient';
import { useTabs } from '../../../../../extensionApi/studio/tabs';
import { projectTypeOf } from '../../../../../extensionApi/studio/projectTypes';
import type { QueryResponseType } from '../../../../../extensionApi/studio/types';
import { sqlFileKindOf } from '../sqlFileKind';
import { drawChartLegend } from './drawChartLegend';
import { usePlainSqlRun } from './plainSqlRunStore';

const formatDuration = (ms: number) =>
  ms > 1000 ? `${(ms / 1000).toFixed(2)}s` : `${ms}ms`;

const cellText = (value: unknown) => {
  if (value === null || value === undefined) return 'NULL';
  if (typeof value === 'object') {
    try {
      return JSON.stringify(value);
    } catch {
      return String(value);
    }
  }
  return String(value);
};

// Saves the chart as a PNG, with its legend (drawn by Recharts as HTML
// beside the SVG, so not in the SVG itself).
const exportChartPng = async (chartContainer: HTMLElement) => {
  const svgElement = Array.from(chartContainer.querySelectorAll('svg')).find(
    (svg) =>
      !svg.classList.contains('MuiSvgIcon-root') &&
      svg.getBoundingClientRect().width > 100,
  );
  if (!svgElement) {
    toast.error('No chart found to export');
    return;
  }
  const svgUrl = URL.createObjectURL(
    new Blob([new XMLSerializer().serializeToString(svgElement)], {
      type: 'image/svg+xml;charset=utf-8',
    }),
  );
  try {
    const img = new window.Image();
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Failed to load the chart image'));
      img.src = svgUrl;
    });
    // A new run while the image loaded takes the chart off the screen
    if (!svgElement.isConnected) {
      toast.error('The chart changed before it could be exported');
      return;
    }
    const rect = svgElement.getBoundingClientRect();
    const canvas = document.createElement('canvas');
    canvas.width = rect.width * 2;
    canvas.height = rect.height * 2;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('Failed to get canvas context');
    ctx.scale(2, 2);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, rect.width, rect.height);
    ctx.drawImage(img, 0, 0);
    drawChartLegend(ctx, svgElement);
    const { data } = await client.post<
      { data: string; options: Record<string, unknown> },
      { canceled?: boolean }
    >('utils:saveBase64File', {
      data: canvas.toDataURL('image/png').split(',')[1],
      options: {
        title: 'Export Chart as PNG',
        defaultPath: 'chart.png',
        filters: [{ name: 'PNG Images', extensions: ['png'] }],
      },
    });
    if (!data?.canceled) toast.success('Chart exported as PNG');
  } catch (error) {
    toast.error(
      `Failed to export the chart: ${error instanceof Error ? error.message : 'Unknown error'}`,
    );
  } finally {
    URL.revokeObjectURL(svgUrl);
  }
};

// The rows of a plain SQL run as a table or a chart, like the SQL editor.
const PlainSqlResult: React.FC<{ sql?: string; result: QueryResponseType }> = ({
  sql,
  result,
}) => {
  const [viewMode, setViewMode] = React.useState<'table' | 'chart'>('table');
  const chartContainerRef = React.useRef<HTMLDivElement>(null);
  const rows = result.data ?? [];
  const columns = React.useMemo(
    () =>
      result.fields?.map((field) => field.name) ?? Object.keys(rows[0] ?? {}),
    [result.fields, rows],
  );

  if (result.isCommand || columns.length === 0) {
    return (
      <Typography variant="body2" sx={{ p: 1 }}>
        Query ran
        {result.rowCount !== undefined
          ? `: ${result.rowCount} rows affected`
          : ''}
        {result.duration !== undefined
          ? ` in ${formatDuration(result.duration)}`
          : ''}
      </Typography>
    );
  }

  const header = (
    <Box
      sx={{
        display: 'flex',
        alignItems: 'center',
        gap: 1,
        minWidth: 0,
        flex: 1,
      }}
    >
      <Tooltip title={sql ?? ''}>
        <Typography
          variant="body2"
          sx={{
            fontFamily: 'monospace',
            flex: 1,
            minWidth: 0,
            overflow: 'hidden',
            textOverflow: 'ellipsis',
            whiteSpace: 'nowrap',
          }}
        >
          {sql?.replace(/\s+/g, ' ').trim()}
        </Typography>
      </Tooltip>
      {result.duration !== undefined && (
        <Typography
          variant="body2"
          color="text.secondary"
          sx={{ flexShrink: 0 }}
        >
          {formatDuration(result.duration)}
        </Typography>
      )}
      <ToggleButtonGroup
        size="small"
        exclusive
        value={viewMode}
        onChange={(_event, mode) => mode && setViewMode(mode)}
        sx={{ flexShrink: 0, '& .MuiToggleButton-root': { py: 0.25 } }}
      >
        <ToggleButton value="table" data-testid="plain-sql-view-table">
          <TableChart sx={{ fontSize: 16, mr: 0.5 }} />
          Table
        </ToggleButton>
        <ToggleButton value="chart" data-testid="plain-sql-view-chart">
          <BarChart sx={{ fontSize: 16, mr: 0.5 }} />
          Chart
        </ToggleButton>
      </ToggleButtonGroup>
      {viewMode === 'chart' && (
        <Button
          variant="outlined"
          size="small"
          startIcon={<Image />}
          onClick={() =>
            chartContainerRef.current &&
            exportChartPng(chartContainerRef.current)
          }
          sx={{ flexShrink: 0 }}
        >
          Export PNG
        </Button>
      )}
    </Box>
  );

  if (viewMode === 'chart') {
    return (
      <Box
        ref={chartContainerRef}
        sx={{
          height: '100%',
          overflow: 'auto',
          display: 'flex',
          flexDirection: 'column',
        }}
      >
        <Box
          sx={{ display: 'flex', px: 2, minHeight: 48, alignItems: 'center' }}
        >
          {header}
        </Box>
        <QueryResultVisualization data={rows} />
      </Box>
    );
  }

  return (
    <CustomTable<Record<string, any>>
      id="dbt-plain-sql-result"
      dataTestId="plain-sql-results-table"
      name={header}
      showSearch={false}
      rows={rows as Record<string, any>[]}
      columns={columns.map((column) => ({
        id: column,
        label: column,
        render: (row) => (
          <Box
            component="span"
            sx={{
              whiteSpace: 'nowrap',
              ...(row[column] === null || row[column] === undefined
                ? { color: 'text.disabled', fontStyle: 'italic' }
                : {}),
            }}
          >
            {cellText(row[column])}
          </Box>
        ),
      }))}
    />
  );
};

const PlainSqlResultsPanel: React.FC<TerminalPanelContext> = ({ project }) => {
  const run = usePlainSqlRun();
  const isThisProject = run.projectId === project.id;

  return (
    <Box
      data-testid="plain-sql-results-panel"
      sx={{
        height: '100%',
        overflow: 'auto',
        p: 1,
        bgcolor: 'background.paper',
      }}
    >
      {isThisProject && run.isRunning && (
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 2 }}>
          <CircularProgress size={18} />
          <Typography variant="body2">Running query...</Typography>
        </Box>
      )}
      {isThisProject && run.error && (
        <Alert severity="error" sx={{ mb: 1 }}>
          {run.error}
        </Alert>
      )}
      {isThisProject && run.result && (
        <PlainSqlResult sql={run.sql} result={run.result} />
      )}
      {(!isThisProject || (!run.isRunning && !run.error && !run.result)) && (
        <Typography color="text.secondary" variant="body2" sx={{ p: 1 }}>
          Run a statement of a plain .sql file to see its result here.
        </Typography>
      )}
    </Box>
  );
};

/**
 * The result of running a plain .sql file of a dbt project (one outside
 * models/, analyses/, macros/, tests/ and snapshots/). Shown while such a
 * file is open or once one has run.
 */
export const plainSqlResultsPanel: TerminalPanelDefinition = {
  id: 'dbt.plainSqlResults',
  label: 'SQL RESULTS',
  useState: ({ project }) => {
    const run = usePlainSqlRun();
    const { activeFilePath } = useTabs();
    // Other project types have no way to run a plain .sql file
    if (!projectTypeOf(project).capabilities.dbt) {
      return { visible: false, activity: undefined };
    }
    const isThisProject = run.projectId === project.id;
    const isPlainSqlFileOpen =
      !!activeFilePath?.endsWith('.sql') &&
      sqlFileKindOf(project.path, activeFilePath) === 'plain';
    return {
      visible: isPlainSqlFileOpen || (isThisProject && run.activity > 0),
      // 0, not undefined, before this project's first run: the panel bar
      // only brings a tab forward on a rise from a number
      activity: isThisProject ? run.activity : 0,
    };
  },
  Component: PlainSqlResultsPanel,
};

import React from 'react';
import { useQuery } from 'react-query';
import {
  Alert,
  Box,
  Button,
  Chip,
  CircularProgress,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Tooltip,
  Typography,
} from '@mui/material';
import ArrowForward from '@mui/icons-material/ArrowForward';
import SwapHoriz from '@mui/icons-material/SwapHoriz';
import { toast } from 'react-toastify';
import { useRunAction } from '../../../../extensionApi/studio/runActions';
import { connectionLabel } from '../../../../extensionApi/studio/connectionsRegistry';
import type { TransferEndpoint } from '../../shared/transferTypes';
import {
  getEndpoints,
  getTables,
  messageOf,
  prepareTransfer,
} from '../transfer.service';
import { transferStore, useTransferState } from '../transferStore';
import { EndpointPicker } from './EndpointPicker';
import { TablePicker } from './TablePicker';

/** Where the tables of the source will be created on the target, in words. */
const destinationHint = (
  source: TransferEndpoint | undefined,
  target: TransferEndpoint | undefined,
): string | null => {
  if (!source || !target) return null;
  if (target.type === 'sqlite') {
    return 'SQLite has no schemas: the tables are created by their name alone.';
  }
  if (source.type === 'sqlite') {
    return `SQLite has no schemas: the tables go into the schema the connection "${target.name}" is set to.`;
  }
  return `The tables are created in a schema of "${target.name}" with the same name as their schema in the source. The next step shows exactly what will be created.`;
};

/**
 * The form for a new transfer: the two connections and the tables. Its
 * button reads the source and works out what the target needs; nothing is
 * changed on either side before the user has seen that.
 */
export const NewTransfer: React.FC = () => {
  const draft = useTransferState((state) => state.draft);
  const cliVersion = useTransferState(
    (state) => state.availability?.cliVersion,
  );
  const hasActiveRun = useTransferState((state) =>
    state.runs.some(
      (run) => run.status === 'preparing' || run.status === 'running',
    ),
  );
  const [isPreparing, setIsPreparing] = React.useState(false);

  const endpointsQuery = useQuery(['transfer', 'endpoints'], getEndpoints, {
    // Connections are added and edited on another screen.
    refetchOnMount: 'always',
    retry: false,
  });
  const endpoints = endpointsQuery.data?.endpoints ?? [];
  const source = endpoints.find((e) => e.connectionId === draft.sourceId);
  const target = endpoints.find((e) => e.connectionId === draft.targetId);
  const pair =
    source && target
      ? endpointsQuery.data?.pairs[source.type]?.[target.type]
      : undefined;

  const tablesQuery = useQuery(
    ['transfer', 'tables', draft.sourceId],
    () => getTables(draft.sourceId as string),
    { enabled: Boolean(source?.source.allowed), retry: false },
  );

  // One schema of the source is read: the tables that are listed are the
  // tables of that schema, and it is the schema the CLI is told to read.
  const sourceTables = tablesQuery.data?.tables;
  const schemas = Array.from(
    new Set(
      (sourceTables ?? [])
        .map((table) => table.schema)
        .filter((name): name is string => Boolean(name)),
    ),
  ).sort((first, second) => first.localeCompare(second));
  const schema =
    draft.schema && schemas.includes(draft.schema)
      ? draft.schema
      : (tablesQuery.data?.defaultSchema ?? null);
  const listedTables =
    sourceTables && schema
      ? sourceTables.filter((table) => table.schema === schema)
      : sourceTables;

  const noTablesPicked = draft.tables !== null && draft.tables.length === 0;
  let blocked: string | null = null;
  if (!source) blocked = 'Pick the connection to copy from.';
  else if (!target) blocked = 'Pick the connection to copy into.';
  else if (!pair?.allowed)
    blocked = pair?.reason ?? 'These two cannot be combined.';
  else if (noTablesPicked) blocked = 'Pick at least one table.';
  else if (hasActiveRun) blocked = 'Another transfer is running.';

  const prepare = async () => {
    if (blocked || !source || !target || isPreparing) return;
    setIsPreparing(true);
    try {
      const run = await prepareTransfer({
        sourceConnectionId: source.connectionId,
        targetConnectionId: target.connectionId,
        schema: schema ?? undefined,
        tables: draft.tables ?? [],
      });
      transferStore.applyRun(run);
      transferStore.select(run.id);
    } catch (error) {
      toast.error(messageOf(error));
    } finally {
      setIsPreparing(false);
    }
  };

  useRunAction({
    id: 'transfer.prepare',
    label: 'Prepare Transfer',
    run: prepare,
    isRunning: isPreparing,
    disabled: Boolean(blocked),
    tooltip: blocked ?? undefined,
  });

  if (endpointsQuery.isLoading) {
    return (
      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, p: 3 }}>
        <CircularProgress size={18} />
        <Typography variant="body2" color="text.secondary">
          Asking the Rosetta CLI what it can transfer…
        </Typography>
      </Box>
    );
  }
  if (endpointsQuery.isError) {
    return (
      <Alert severity="error" sx={{ m: 3 }}>
        {messageOf(endpointsQuery.error)}
      </Alert>
    );
  }

  const swap = () =>
    transferStore.setDraft({
      sourceId: draft.targetId,
      targetId: draft.sourceId,
      schema: null,
      tables: null,
    });
  const hint = destinationHint(source, target);

  return (
    <Box
      sx={{
        p: 3,
        maxWidth: 960,
        display: 'flex',
        flexDirection: 'column',
        gap: 3,
      }}
    >
      <Box>
        <Typography variant="h6">New transfer</Typography>
        <Typography variant="body2" color="text.secondary">
          Copies tables and their rows from one connection into another with the
          Rosetta CLI{cliVersion ? ` ${cliVersion}` : ''}. Column types are
          translated for the target on the way.
        </Typography>
      </Box>

      {endpoints.length < 2 && (
        <Alert severity="info">
          A transfer needs two saved connections. Add them under Database
          Connections.
        </Alert>
      )}

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <EndpointPicker
            side="source"
            label="Copy from"
            endpoints={endpoints}
            value={draft.sourceId}
            otherId={draft.targetId}
            onChange={(sourceId) =>
              transferStore.setDraft({ sourceId, schema: null, tables: null })
            }
          />
        </Box>
        <Tooltip title="Swap the two">
          <span>
            <IconButton
              size="small"
              onClick={swap}
              disabled={!draft.sourceId && !draft.targetId}
              aria-label="Swap source and target"
            >
              {draft.sourceId && draft.targetId ? (
                <SwapHoriz />
              ) : (
                <ArrowForward />
              )}
            </IconButton>
          </span>
        </Tooltip>
        <Box sx={{ flex: 1, minWidth: 0 }}>
          <EndpointPicker
            side="target"
            label="Copy into"
            endpoints={endpoints}
            value={draft.targetId}
            otherId={draft.sourceId}
            onChange={(targetId) => transferStore.setDraft({ targetId })}
          />
        </Box>
      </Box>

      {source && target && pair && (
        <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1 }}>
          {!pair.allowed && <Alert severity="warning">{pair.reason}</Alert>}
          {pair.allowed && (
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
              <Chip
                size="small"
                color={pair.verified ? 'success' : 'default'}
                variant="outlined"
                label={pair.verified ? 'Tested combination' : 'Not tested yet'}
                data-testid="transfer-pair-chip"
              />
              <Typography variant="caption" color="text.secondary">
                {pair.verified
                  ? `The Rosetta CLI's own tests copy data from ${connectionLabel(source.type) ?? source.type} into ${connectionLabel(target.type) ?? target.type}.`
                  : `The Rosetta CLI has what it needs for ${connectionLabel(source.type) ?? source.type} into ${connectionLabel(target.type) ?? target.type}, but its tests have not run this combination. Check the result.`}
              </Typography>
            </Box>
          )}
          {pair.allowed && hint && (
            <Typography variant="caption" color="text.secondary">
              {hint}
            </Typography>
          )}
        </Box>
      )}

      {source?.source.allowed && (
        <Box>
          <Typography variant="subtitle2" sx={{ mb: 1 }}>
            Tables to copy
          </Typography>
          {schema && (
            <FormControl size="small" sx={{ mb: 1.5, minWidth: 240 }}>
              <InputLabel id="transfer-schema-label">Schema</InputLabel>
              <Select
                labelId="transfer-schema-label"
                label="Schema"
                value={schema}
                onChange={(event) =>
                  transferStore.setDraft({
                    schema: String(event.target.value),
                    tables: null,
                  })
                }
                data-testid="transfer-schema-select"
              >
                {schemas.map((name) => (
                  <MenuItem
                    key={name}
                    value={name}
                    data-testid={`transfer-schema-option-${name}`}
                  >
                    {name}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          )}
          <TablePicker
            tables={listedTables}
            isLoading={tablesQuery.isLoading}
            error={tablesQuery.isError ? messageOf(tablesQuery.error) : null}
            value={draft.tables}
            onChange={(tables) => transferStore.setDraft({ tables })}
          />
        </Box>
      )}

      <Box sx={{ display: 'flex', alignItems: 'center', gap: 2 }}>
        <Tooltip title={blocked ?? ''}>
          <span>
            <Button
              variant="contained"
              onClick={prepare}
              disabled={Boolean(blocked) || isPreparing}
              startIcon={
                isPreparing ? <CircularProgress size={14} /> : undefined
              }
              sx={{ whiteSpace: 'nowrap' }}
              data-testid="transfer-prepare"
            >
              Prepare transfer
            </Button>
          </span>
        </Tooltip>
        <Typography variant="caption" color="text.secondary">
          Reads the source and shows what will be created on the target. Nothing
          is changed yet.
        </Typography>
      </Box>
    </Box>
  );
};
